import Foundation

struct ToolInvocation: Sendable {
  let name: String
  let argumentsJSON: String
  let result: String

  var resultPreview: String {
    result.count > 500 ? String(result.prefix(500)) + "…" : result
  }

  func asTraceEntry() -> [String: Any] {
    var entry: [String: Any] = [
      "name": name,
      "arguments": argumentsJSON,
    ]
    if let data = result.data(using: .utf8),
       let obj = try? JSONSerialization.jsonObject(with: data)
    {
      entry["result"] = obj
    } else {
      entry["result"] = result
    }
    return entry
  }
}

enum ToolRuntime {
  nonisolated(unsafe) static var apiBase =
    ProcessInfo.processInfo.environment["AKI_WISP_API_URL"]?
    .trimmingCharacters(in: .whitespacesAndNewlines)
    .replacingOccurrences(of: "/$", with: "", options: .regularExpression)
    ?? "http://127.0.0.1:8787"

  nonisolated(unsafe) static var token = ""
  nonisolated(unsafe) static var invocations: [ToolInvocation] = []

  static func resetInvocations() {
    invocations = []
  }

  /// Presentation tools (show_nav / show_places): echo locally — no HTTP.
  static func presentLocal(name: String, arguments: [String: Any]) -> String {
    var payload = arguments
    payload["ok"] = true
    payload["present"] = name == "show_nav" ? "nav" : "places"
    let argumentsJSON: String = {
      guard
        let data = try? JSONSerialization.data(withJSONObject: arguments),
        let text = String(data: data, encoding: .utf8)
      else {
        return "{}"
      }
      return text
    }()
    guard
      let data = try? JSONSerialization.data(withJSONObject: payload),
      let text = String(data: data, encoding: .utf8)
    else {
      let err = #"{"ok":false,"error":"present_encode_failed"}"#
      invocations.append(
        ToolInvocation(name: name, argumentsJSON: argumentsJSON, result: err)
      )
      return err
    }
    invocations.append(
      ToolInvocation(name: name, argumentsJSON: argumentsJSON, result: text)
    )
    return text
  }

  static let maxCallsPerTurn = 6
  nonisolated(unsafe) static var pageBudget = 2

  static func execute(name: String, arguments: [String: Any]) async throws -> String {
    let argumentsJSON: String = {
      guard
        let data = try? JSONSerialization.data(withJSONObject: arguments),
        let text = String(data: data, encoding: .utf8)
      else {
        return "{}"
      }
      return text
    }()

    if let previous = invocations.first(where: {
      $0.name == name && $0.argumentsJSON == argumentsJSON
    }) {
      return previous.result
    }
    if invocations.count >= maxCallsPerTurn {
      return #"{"error":"tool_limit_reached","note":"Stop calling tools and answer from the results you already have."}"#
    }

    guard let url = URL(string: "\(apiBase)/api/bridge/tools") else {
      let err = #"{"error":"bad_api_url"}"#
      invocations.append(
        ToolInvocation(name: name, argumentsJSON: argumentsJSON, result: err)
      )
      return err
    }
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    let localeTag = Locale.current.identifier.replacingOccurrences(of: "_", with: "-")
    if !localeTag.isEmpty {
      request.setValue(localeTag, forHTTPHeaderField: "Accept-Language")
    }
    if !token.isEmpty {
      request.setValue(token, forHTTPHeaderField: "X-AkiWisp-Bridge-Token")
    }
    let body: [String: Any] = [
      "name": name,
      "arguments": arguments,
    ]
    request.httpBody = try JSONSerialization.data(withJSONObject: body)
    request.timeoutInterval = 60

    let (data, response) = try await URLSession.shared.data(for: request)
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard let text = String(data: data, encoding: .utf8) else {
      let err = #"{"error":"empty_tool_response","status":\#(status)}"#
      invocations.append(
        ToolInvocation(name: name, argumentsJSON: argumentsJSON, result: err)
      )
      return err
    }
    invocations.append(
      ToolInvocation(name: name, argumentsJSON: argumentsJSON, result: text)
    )
    if status >= 400 {
      return #"{"error":"tool_http_\#(status)","body":\#(jsonStringLiteral(text))}"#
    }
    return text
  }

  private static func jsonStringLiteral(_ value: String) -> String {
    let escaped = value
      .replacingOccurrences(of: "\\", with: "\\\\")
      .replacingOccurrences(of: "\"", with: "\\\"")
      .replacingOccurrences(of: "\n", with: "\\n")
    return "\"\(escaped)\""
  }
}
