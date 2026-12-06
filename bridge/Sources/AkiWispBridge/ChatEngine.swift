import Foundation
import FoundationModels

struct ChatMessage: Decodable {
  let role: String
  let content: String?
}

struct ChatEngineResult: Sendable {
  let content: String
  let tools: [ToolInvocation]

  var toolNames: [String] { tools.map(\.name) }
  var toolTraceJSON: String {
    let trace = tools.map { $0.asTraceEntry() }
    guard
      let data = try? JSONSerialization.data(withJSONObject: trace),
      let text = String(data: data, encoding: .utf8)
    else {
      return "[]"
    }
    return text
  }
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
    var tools = ToolRuntime.invocations

    if enableTools && tools.isEmpty && shouldNudgeForTools(messages) {
      ToolRuntime.resetInvocations()
      var nudged = messages
      nudged.append(
        ChatMessage(
          role: "user",
          content:
            "You answered without calling any tool. " +
            "If the latest user message needs real-world data and a registered tool applies " +
            "(explicit place/business listings → search_places; web facts → web_search; etc.), call it now and answer from the result. " +
            "If the message is chitchat, a refusal of place lookup, thanks, or otherwise needs no tool, keep a normal short reply — do not reuse an earlier place listing."
        )
      )
      content = try await respondOnce(messages: nudged, enableTools: true)
      tools = ToolRuntime.invocations
    }

    let placeQuery = looksLikePlaceQuery(lastUserText(messages))
    let names = tools.map(\.name)

    // On-device JSON for places/map is often invalid — prefer tool-built fences.
    if enableTools && placeQuery && names.contains("search_places"),
       let fences = placesFencesFromTools()
    {
      let prose = stripFenceBlocks(
        content,
        languages: ["places", "place", "map"]
      )
      .trimmingCharacters(in: .whitespacesAndNewlines)
      content = prose.isEmpty ? fences : prose + "\n\n" + fences
    } else if !placeQuery {
      content = stripFenceBlocks(
        content,
        languages: ["places", "place", "map", "nav"]
      )
      .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    return ChatEngineResult(content: content, tools: tools)
  }

  private static func lastUserText(_ messages: [ChatMessage]) -> String {
    messages.last(where: { $0.role == "user" })?.content?
      .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
  }

  private static func looksLikePlaceQuery(_ raw: String) -> Bool {
    let text = raw.lowercased()
    if text.isEmpty { return false }
    if text.range(
      of: #"\b(not|n't|never|don'?t)\b[\s\S]{0,48}\b(look(ing)?\s*up|search(ing)?)\b[\s\S]{0,24}\b(places?|locations?|map)\b"#,
      options: .regularExpression
    ) != nil {
      return false
    }
    let patterns = [
      #"\b(restaurants?|shops?|stores?|cafes?|nearby|nearest|map(?:\s*pin)?s?|search_places)\b"#,
      #"\b(?:places?|locations?)\s+(?:near|nearby|around|in|of|for)\b"#,
      #"\bwhere (?:is|are|can i find)\b"#,
      #"\bfind\b(?![\s\S]{0,48}\b(?:bug|error|errors|function|file|code|line)\b).{0,60}\bin\b"#,
      #"\b(subways?|mcdonald'?s?|starbucks|lidl|albert|tesco)\b"#,
    ]
    return patterns.contains { text.range(of: $0, options: .regularExpression) != nil }
  }

  private static func shouldNudgeForTools(_ messages: [ChatMessage]) -> Bool {
    let lastUser = lastUserText(messages)
    guard !lastUser.isEmpty else { return false }
    let text = lastUser.lowercased()
    if text.range(
      of: #"\b(not|n't|never|don'?t)\b[\s\S]{0,48}\b(look(ing)?\s*up|search(ing)?)\b[\s\S]{0,24}\b(places?|locations?|map)\b"#,
      options: .regularExpression
    ) != nil {
      return false
    }
    if text.count <= 80,
       text.range(
        of: #"\b(thanks|thank you|ok|okay|got it|cool|great|never ?mind|nm|m+r+o*w+|nya+|meow)\b"#,
        options: .regularExpression
       ) != nil
    {
      return false
    }
    return true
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
    let session = makeSession(
      instructions: instructions,
      enableTools: enableTools,
      messages: messages
    )
    let response = try await session.respond(to: prompt)
    return response.content
  }

  private static func makeSession(
    instructions: String?,
    enableTools: Bool,
    messages: [ChatMessage] = []
  ) -> LanguageModelSession {
    let tools: [any Tool]
    if !enableTools {
      tools = []
    } else if looksLikePlaceQuery(lastUserText(messages)) {
      tools = AkiTools.all
    } else {
      tools = AkiTools.withoutPlaces
    }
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
