import Foundation

struct ToolInvocation {
  let name: String
  let result: String
  var resultPreview: String {
    result.count > 500 ? String(result.prefix(500)) + "…" : result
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

  static func execute(name: String, arguments: [String: Any]) async throws -> String {
    guard let url = URL(string: "\(apiBase)/api/bridge/tools") else {
      return #"{"error":"bad_api_url"}"#
    }
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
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
      invocations.append(ToolInvocation(name: name, result: err))
      return err
    }
    invocations.append(ToolInvocation(name: name, result: text))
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
