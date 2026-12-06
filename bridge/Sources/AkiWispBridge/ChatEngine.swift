import Foundation
import FoundationModels

struct ChatMessage: Decodable {
  let role: String
  let content: String?
}

struct ChatEngineResult: Sendable {
  let content: String
  let toolNames: [String]
}

enum ChatEngine {
  static var modelAvailable: Bool {
    SystemLanguageModel.default.isAvailable
  }

  static func availabilityMessage() -> String {
    switch SystemLanguageModel.default.availability {
    case .available:
      return "available"
    case .unavailable(let reason):
      return String(describing: reason)
    @unknown default:
      return "unknown"
    }
  }

  static func complete(
    messages: [ChatMessage],
    enableTools: Bool = true
  ) async throws -> ChatEngineResult {
    try ensureAvailable()
    ToolRuntime.resetInvocations()
    var content = try await respondOnce(messages: messages, enableTools: enableTools)
    var names = ToolRuntime.invocations.map(\.name)

    if enableTools && names.isEmpty {
      ToolRuntime.resetInvocations()
      var nudged = messages
      nudged.append(
        ChatMessage(
          role: "user",
          content:
            "You answered without calling any tool. " +
            "If the latest user message needs real-world data and a registered tool applies " +
            "(places/listings → search_places; web facts → web_search; etc.), call it now and answer from the result. " +
            "If the message is chitchat, thanks, or otherwise needs no tool, keep a normal short reply — do not reuse an earlier place listing."
        )
      )
      content = try await respondOnce(messages: nudged, enableTools: true)
      names = ToolRuntime.invocations.map(\.name)
    }

    // Model JSON for places/map is often invalid — always prefer tool-built fences.
    if enableTools && names.contains("search_places"),
       let fences = placesFencesFromTools()
    {
      let prose = stripFenceBlocks(
        content,
        languages: ["places", "place", "map"]
      )
      .trimmingCharacters(in: .whitespacesAndNewlines)
      content = prose.isEmpty ? fences : prose + "\n\n" + fences
    }

    return ChatEngineResult(content: content, toolNames: names)
  }

  private static func stripFenceBlocks(_ text: String, languages: Set<String>) -> String {
    let pattern = "```([\\w-]*)\\n?[\\s\\S]*?```"
    guard let regex = try? NSRegularExpression(pattern: pattern) else { return text }
    let ns = text as NSString
    var result = text
    let matches = regex.matches(in: text, range: NSRange(location: 0, length: ns.length))
    for match in matches.reversed() {
      guard match.numberOfRanges >= 2 else { continue }
      let lang = ns.substring(with: match.range(at: 1)).lowercased()
      if languages.contains(lang) {
        if let range = Range(match.range, in: result) {
          result.replaceSubrange(range, with: "")
        }
      }
    }
    return result.replacingOccurrences(
      of: "\\n{3,}",
      with: "\n\n",
      options: .regularExpression
    )
  }

  private static func placesFencesFromTools() -> String? {
    guard
      let raw = ToolRuntime.invocations.last(where: { $0.name == "search_places" })?.result,
      let data = raw.data(using: .utf8),
      let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let places = obj["places"] as? [[String: Any]],
      !places.isEmpty
    else {
      return nil
    }

    let placesPayload: [String: Any] = ["places": places]
    guard
      let placesData = try? JSONSerialization.data(withJSONObject: placesPayload),
      let placesJson = String(data: placesData, encoding: .utf8)
    else {
      return nil
    }

    var markers: [[String: Any]] = []
    for place in places {
      var marker: [String: Any] = [:]
      if let lat = place["lat"] { marker["lat"] = lat }
      if let lng = place["lng"] { marker["lng"] = lng }
      if let name = place["name"] { marker["label"] = name }
      if let address = place["address"] { marker["query"] = address }
      if marker["lat"] != nil, marker["lng"] != nil {
        markers.append(marker)
      }
    }
    var mapJson = "{\"markers\":[]}"
    if let mapData = try? JSONSerialization.data(withJSONObject: ["markers": markers]),
       let encoded = String(data: mapData, encoding: .utf8)
    {
      mapJson = encoded
    }

    return "```places\n\(placesJson)\n```\n\n```map\n\(mapJson)\n```"
  }

  static func stream(
    messages: [ChatMessage],
    enableTools: Bool = true,
    onDelta: @Sendable (String) -> Void
  ) async throws -> ChatEngineResult {
    let result = try await complete(messages: messages, enableTools: enableTools)
    let chunk = 48
    var i = result.content.startIndex
    while i < result.content.endIndex {
      let j = result.content.index(i, offsetBy: chunk, limitedBy: result.content.endIndex)
        ?? result.content.endIndex
      onDelta(String(result.content[i..<j]))
      i = j
    }
    return result
  }

  private static func respondOnce(
    messages: [ChatMessage],
    enableTools: Bool
  ) async throws -> String {
    let (instructions, prompt) = splitPrompt(messages, enableTools: enableTools)
    let session = makeSession(instructions: instructions, enableTools: enableTools)
    let response = try await session.respond(to: prompt)
    return response.content
  }

  private static func makeSession(
    instructions: String?,
    enableTools: Bool
  ) -> LanguageModelSession {
    let tools = enableTools ? AkiTools.all : []
    if let instructions, !instructions.isEmpty {
      return LanguageModelSession(tools: tools, instructions: instructions)
    }
    if enableTools {
      return LanguageModelSession(
        tools: tools,
        instructions: AkiTools.instructionBlurb
      )
    }
    return LanguageModelSession()
  }

  private static func ensureAvailable() throws {
    guard SystemLanguageModel.default.isAvailable else {
      throw BridgeError.modelUnavailable(
        "Apple Intelligence model unavailable: \(availabilityMessage())"
      )
    }
  }

  private static func splitPrompt(
    _ messages: [ChatMessage],
    enableTools: Bool
  ) -> (String?, String) {
    var instructions: [String] = []
    var turns: [String] = []
    for message in messages {
      let text = (message.content ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
      guard !text.isEmpty else { continue }
      switch message.role {
      case "system":
        instructions.append(text)
      case "assistant":
        turns.append("Assistant: \(text)")
      default:
        turns.append("User: \(text)")
      }
    }
    if enableTools {
      instructions.append(AkiTools.instructionBlurb)
    }
    let prompt: String
    if turns.isEmpty {
      prompt = "Hello"
    } else {
      prompt = turns.joined(separator: "\n\n") + "\n\nAssistant:"
    }
    let joinedInstructions = instructions.isEmpty ? nil : instructions.joined(separator: "\n\n")
    return (joinedInstructions, prompt)
  }
}
