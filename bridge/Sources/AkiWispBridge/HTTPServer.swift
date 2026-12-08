import Foundation
import Network

actor InferenceGate {
  func run<T: Sendable>(_ work: @Sendable () async throws -> T) async throws -> T {
    try await work()
  }
}

final class HTTPServer: @unchecked Sendable {
  private static let maxBodyBytes = 2 * 1024 * 1024

  private let port: NWEndpoint.Port
  private let lan: Bool
  private let token: String
  private let serviceName: String
  private var listener: NWListener?
  private let inferenceGate = InferenceGate()

  init(port: UInt16, lan: Bool, token: String, serviceName: String) {
    self.port = NWEndpoint.Port(rawValue: port)!
    self.lan = lan
    self.token = token
    self.serviceName = serviceName
  }

  func start() throws {
    let parameters = NWParameters.tcp
    parameters.allowLocalEndpointReuse = true

    let listener: NWListener
    if lan {
      listener = try NWListener(using: parameters, on: port)
    } else {
      let local = NWEndpoint.hostPort(host: .ipv4(.loopback), port: port)
      parameters.requiredLocalEndpoint = local
      listener = try NWListener(using: parameters)
    }
    self.listener = listener

    listener.service = NWListener.Service(
      name: serviceName,
      type: "_akiwisp-bridge._tcp",
      txtRecord: NWTXTRecord([
        "path": "/v1",
        "proto": "1",
        "auth": "1",
      ])
    )

    listener.stateUpdateHandler = { state in
      switch state {
      case .ready:
        let host = self.lan ? "0.0.0.0" : "127.0.0.1"
        print("AkiWisp bridge listening on http://\(host):\(self.port.rawValue)")
        print("Bonjour: \(self.serviceName)._akiwisp-bridge._tcp")
      case .failed(let error):
        fputs("Listener failed: \(error)\n", stderr)
      default:
        break
      }
    }

    listener.newConnectionHandler = { [weak self] connection in
      self?.handle(connection)
    }

    listener.start(queue: .global(qos: .userInitiated))
  }

  private func handle(_ connection: NWConnection) {
    connection.start(queue: .global(qos: .userInitiated))
    receive(on: connection, buffer: Data())
  }

  private func receive(on connection: NWConnection, buffer: Data) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) {
      data,
      _,
      isComplete,
      error in
      if let error {
        fputs("Connection error: \(error)\n", stderr)
        connection.cancel()
        return
      }
      var next = buffer
      if let data, !data.isEmpty {
        next.append(data)
      }
      if let range = next.range(of: Data("\r\n\r\n".utf8)) {
        let headerData = next.subdata(in: next.startIndex..<range.lowerBound)
        let rest = next.subdata(in: range.upperBound..<next.endIndex)
        self.dispatch(connection: connection, headerData: headerData, bodySoFar: rest)
        return
      }
      if isComplete {
        connection.cancel()
        return
      }
      self.receive(on: connection, buffer: next)
    }
  }

  private func dispatch(connection: NWConnection, headerData: Data, bodySoFar: Data) {
    guard let headerText = String(data: headerData, encoding: .utf8) else {
      respond(connection, status: 400, body: #"{"error":{"message":"Bad request"}}"#)
      return
    }
    let lines = headerText.split(whereSeparator: \.isNewline).map(String.init)
    guard let requestLine = lines.first else {
      respond(connection, status: 400, body: #"{"error":{"message":"Bad request"}}"#)
      return
    }
    let parts = requestLine.split(separator: " ")
    guard parts.count >= 2 else {
      respond(connection, status: 400, body: #"{"error":{"message":"Bad request"}}"#)
      return
    }
    let method = String(parts[0])
    let path = String(parts[1])

    var headers: [String: String] = [:]
    for line in lines.dropFirst() {
      guard let colon = line.firstIndex(of: ":") else { continue }
      let key = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()
      let value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
      headers[key] = value
    }

    let contentLength = Int(headers["content-length"] ?? "0") ?? 0
    if contentLength > Self.maxBodyBytes {
      respond(
        connection,
        status: 413,
        body: #"{"error":{"message":"Request body too large"}}"#
      )
      return
    }
    let headerCopy = headers
    let methodCopy = method
    let pathCopy = path
    finishBody(
      connection: connection,
      body: bodySoFar,
      remaining: max(0, contentLength - bodySoFar.count)
    ) { body in
      Task {
        await self.route(
          connection: connection,
          method: methodCopy,
          path: pathCopy,
          headers: headerCopy,
          body: body
        )
      }
    }
  }

  private func finishBody(
    connection: NWConnection,
    body: Data,
    remaining: Int,
    done: @escaping @Sendable (Data) -> Void
  ) {
    if remaining <= 0 {
      done(body)
      return
    }
    connection.receive(minimumIncompleteLength: 1, maximumLength: remaining) {
      data,
      _,
      isComplete,
      error in
      if error != nil {
        connection.cancel()
        return
      }
      var next = body
      if let data {
        next.append(data)
      }
      let left = remaining - (data?.count ?? 0)
      if left <= 0 || isComplete {
        done(next)
      } else {
        self.finishBody(connection: connection, body: next, remaining: left, done: done)
      }
    }
  }

  private func route(
    connection: NWConnection,
    method: String,
    path: String,
    headers: [String: String],
    body: Data
  ) async {
    do {
      if method == "GET" && (path == "/health" || path == "/v1/health") {
        let payload = """
        {"ok":true,"version":"\(BridgeVersion.current)","modelAvailable":\(ChatEngine.modelAvailable),"availability":"\(jsonEscape(ChatEngine.availabilityMessage()))"}
        """
        respond(connection, status: 200, body: payload)
        return
      }

      if method == "POST" && path == "/v1/chat/completions" {
        try authorize(headers)
        try await handleChatCompletions(connection: connection, body: body)
        return
      }

      respond(connection, status: 404, body: #"{"error":{"message":"Not found"}}"#)
    } catch let error as BridgeError {
      respond(
        connection,
        status: error.statusCode,
        body: #"{"error":{"message":"\#(jsonEscape(error.description))"}}"#
      )
    } catch {
      respond(
        connection,
        status: 500,
        body: #"{"error":{"message":"\#(jsonEscape(error.localizedDescription))"}}"#
      )
    }
  }

  private func authorize(_ headers: [String: String]) throws {
    let provided =
      headers["x-akiwisp-bridge-token"]
      ?? headers["authorization"]?.replacingOccurrences(of: "Bearer ", with: "")
    guard let provided, provided == token else {
      throw BridgeError.unauthorized
    }
  }

  private func handleChatCompletions(connection: NWConnection, body: Data) async throws {
    struct RequestBody: Decodable {
      let messages: [ChatMessage]
      let stream: Bool?
      let enable_tools: Bool?
    }
    let decoded: RequestBody
    do {
      decoded = try JSONDecoder().decode(RequestBody.self, from: body)
    } catch {
      throw BridgeError.badRequest("Invalid JSON body")
    }
    guard !decoded.messages.isEmpty else {
      throw BridgeError.badRequest("messages required")
    }

    let enableTools = decoded.enable_tools != false
    let wantStream = decoded.stream == true
    try await inferenceGate.run {
      if wantStream {
        try await self.streamChat(
          connection: connection,
          messages: decoded.messages,
          enableTools: enableTools
        )
      } else {
        let result = try await ChatEngine.complete(
          messages: decoded.messages,
          enableTools: enableTools
        )
        let toolsJson = result.toolNames.map { "\"\(self.jsonEscape($0))\"" }.joined(
          separator: ","
        )
        let payload = """
        {"id":"chatcmpl-bridge","object":"chat.completion","model":"local_siri","choices":[{"index":0,"message":{"role":"assistant","content":"\(self.jsonEscape(result.content))"},"finish_reason":"stop"}],"usage":{"prompt_tokens":0,"completion_tokens":0,"total_tokens":0},"tools_used":[\(toolsJson)],"tool_trace":\(result.toolTraceJSON)}
        """
        self.respond(connection, status: 200, body: payload)
      }
    }
  }

  private func streamChat(
    connection: NWConnection,
    messages: [ChatMessage],
    enableTools: Bool
  ) async throws {
    let header = """
    HTTP/1.1 200 OK\r
    Content-Type: text/event-stream; charset=utf-8\r
    Cache-Control: no-cache\r
    Connection: close\r
    \r

    """
    connection.send(
      content: Data(header.utf8),
      contentContext: .defaultMessage,
      isComplete: false,
      completion: .contentProcessed { _ in }
    )

    do {
      let result = try await ChatEngine.stream(
        messages: messages,
        enableTools: enableTools
      ) { delta in
        let event = """
        data: {"choices":[{"delta":{"content":"\(self.jsonEscape(delta))"}}]}\n\n
        """
        connection.send(
          content: Data(event.utf8),
          contentContext: .defaultMessage,
          isComplete: false,
          completion: .contentProcessed { _ in }
        )
      }
      if !result.tools.isEmpty {
        let toolsJson = result.toolNames.map { "\"\(self.jsonEscape($0))\"" }.joined(
          separator: ","
        )
        let events = """
        data: {"type":"tool_trace","trace":\(result.toolTraceJSON)}\n\n
        data: {"type":"tools_used","tools":[\(toolsJson)]}\n\n
        """
        connection.send(
          content: Data(events.utf8),
          contentContext: .defaultMessage,
          isComplete: false,
          completion: .contentProcessed { _ in }
        )
      }
      connection.send(
        content: Data("data: [DONE]\n\n".utf8),
        contentContext: .defaultMessage,
        isComplete: true,
        completion: .contentProcessed { _ in connection.cancel() }
      )
    } catch {
      let message = jsonEscape(error.localizedDescription)
      let event = "data: {\"error\":{\"message\":\"\(message)\"}}\n\n"
      connection.send(
        content: Data(event.utf8),
        contentContext: .defaultMessage,
        isComplete: true,
        completion: .contentProcessed { _ in connection.cancel() }
      )
    }
  }

  private func respond(_ connection: NWConnection, status: Int, body: String) {
    let reason: String
    switch status {
    case 200: reason = "OK"
    case 400: reason = "Bad Request"
    case 401: reason = "Unauthorized"
    case 404: reason = "Not Found"
    case 413: reason = "Payload Too Large"
    case 503: reason = "Service Unavailable"
    default: reason = "Error"
    }
    let data = Data(body.utf8)
    let header = """
    HTTP/1.1 \(status) \(reason)\r
    Content-Type: application/json; charset=utf-8\r
    Content-Length: \(data.count)\r
    Connection: close\r
    \r

    """
    var payload = Data(header.utf8)
    payload.append(data)
    connection.send(
      content: payload,
      contentContext: .defaultMessage,
      isComplete: true,
      completion: .contentProcessed { _ in connection.cancel() }
    )
  }

  private func jsonEscape(_ value: String) -> String {
    value
      .replacingOccurrences(of: "\\", with: "\\\\")
      .replacingOccurrences(of: "\"", with: "\\\"")
      .replacingOccurrences(of: "\n", with: "\\n")
      .replacingOccurrences(of: "\r", with: "\\r")
      .replacingOccurrences(of: "\t", with: "\\t")
  }
}
