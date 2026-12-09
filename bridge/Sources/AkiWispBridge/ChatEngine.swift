import Foundation
import FoundationModels
import NaturalLanguage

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
    let reply: String
    do {
      reply = try await respondOnce(messages: messages, enableTools: enableTools)
    } catch LanguageModelSession.GenerationError.exceededContextWindowSize {
      // Tool output overflowed the small on-device window; retry with just the latest question.
      ToolRuntime.resetInvocations()
      let latest = [messages.first(where: { $0.role == "system" }), messages.last(where: { $0.role == "user" })]
        .compactMap { $0 }
      reply = try await respondOnce(messages: latest, enableTools: enableTools, pageBudget: 1)
    }
    let tools = ToolRuntime.invocations

    var content = stripFenceBlocks(reply, languages: Self.uiFenceLanguages)
      .trimmingCharacters(in: .whitespacesAndNewlines)
    if let fences = presentationFencesFromTools() {
      content = content.isEmpty ? fences : content + "\n\n" + fences
    }
    return ChatEngineResult(content: content, tools: tools)
  }

  private static let uiFenceLanguages: Set<String> = ["nav", "places", "place", "map"]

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

  private static func presentationFencesFromTools() -> String? {
    var blocks: [String] = []

    if let inv = ToolRuntime.invocations.last(where: { $0.name == "show_nav" }),
       let obj = jsonObject(inv.argumentsJSON),
       let navJson = jsonString(obj)
    {
      blocks.append("```nav\n\(navJson)\n```")
    }

    if let inv = ToolRuntime.invocations.last(where: { $0.name == "show_places" }),
       let obj = jsonObject(inv.argumentsJSON),
       let places = obj["places"] as? [[String: Any]],
       !places.isEmpty
    {
      var payload: [String: Any] = ["places": places]
      if let title = obj["title"] as? String { payload["title"] = title }
      if let json = jsonString(payload) {
        blocks.append("```places\n\(json)\n```")
      }
      let markers: [[String: Any]] = places.compactMap { place in
        guard let lat = place["lat"], let lng = place["lng"] else { return nil }
        var marker: [String: Any] = ["lat": lat, "lng": lng]
        if let name = place["name"] as? String { marker["label"] = name }
        if let address = place["address"] as? String { marker["query"] = address }
        return marker
      }
      if !markers.isEmpty, let json = jsonString(["markers": markers]) {
        blocks.append("```map\n\(json)\n```")
      }
    }

    return blocks.isEmpty ? nil : blocks.joined(separator: "\n\n")
  }

  private static func jsonObject(_ text: String) -> [String: Any]? {
    guard let data = text.data(using: .utf8) else { return nil }
    return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
  }

  private static func jsonString(_ object: [String: Any]) -> String? {
    guard let data = try? JSONSerialization.data(withJSONObject: object) else { return nil }
    return String(data: data, encoding: .utf8)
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

  /// Tool-call entries per reply, so the model doesn't reuse stale tool results.
  nonisolated(unsafe) private static var toolHistory:
    [(key: String, entries: [Transcript.Entry], stale: Bool)] = []

  private static func historyKey(_ text: String) -> String {
    stripFenceBlocks(text, languages: uiFenceLanguages)
      .trimmingCharacters(in: .whitespacesAndNewlines)
  }

  private static func respondOnce(
    messages: [ChatMessage],
    enableTools: Bool,
    pageBudget: Int = 2
  ) async throws -> String {
    ToolRuntime.pageBudget = pageBudget
    let tools: [any Tool] = enableTools ? AkiTools.all : []
    let (instructions, turns, language) = splitMessages(messages, enableTools: enableTools)

    let base = LanguageModelSession(tools: tools, instructions: instructions)
    var entries = Array(base.transcript)
    let history = Array(turns.dropLast())
    let staleKeys = toolHistory.filter(\.stale).map(\.key).filter { $0.count >= 12 }
    for (i, original) in history.enumerated() {
      var turn = original
      if !turn.isUser, staleKeys.contains(turn.text) {
        // Dropping the very last reply would leave the user's question unanswered.
        if i < history.count - 1 { continue }
      } else if !turn.isUser {
        let lines = turn.text.split(separator: "\n", omittingEmptySubsequences: false)
        let kept = lines.filter { line in !staleKeys.contains { line.contains($0) } }
        if kept.count < lines.count {
          let text = kept.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
          if text.isEmpty { continue }
          turn = Turn(isUser: false, text: text)
        }
      }
      let segment = Transcript.Segment.text(.init(content: turn.text))
      if turn.isUser {
        entries.append(.prompt(.init(segments: [segment])))
      } else {
        if enableTools, let past = toolHistory.last(where: { $0.key == turn.text }) {
          entries.append(contentsOf: past.entries)
        }
        entries.append(.response(.init(assetIDs: [], segments: [segment])))
      }
    }
    let session = LanguageModelSession(tools: tools, transcript: Transcript(entries: entries))
    let seen = entries.count

    var prompt = turns.last?.text ?? "Hello"
    if turns.last?.isUser == false { prompt = "Continue." }
    if let language { prompt += "\n\n(Your reply must be written in \(language), even if earlier turns used another language.)" }
    let response = try await session.respond(to: prompt)

    let turnEntries = Array(session.transcript).dropFirst(seen + 1).filter {
      switch $0 {
      case .toolCalls, .toolOutput: return true
      default: return false
      }
    }
    if !turnEntries.isEmpty {
      let stale = ToolRuntime.invocations.contains { AkiTools.staleTools.contains($0.name) }
      toolHistory.append((historyKey(response.content), Array(turnEntries), stale))
      if toolHistory.count > 40 { toolHistory.removeFirst(toolHistory.count - 40) }
    }
    return response.content
  }

  /// Returns nil when unsure (short greetings misdetect), so the model just mirrors the user.
  private static func userLanguageName(_ messages: [ChatMessage]) -> String? {
    let userTexts = messages.filter { $0.role == "user" }
      .compactMap { $0.content?.trimmingCharacters(in: .whitespacesAndNewlines) }
      .filter { !$0.isEmpty }
    guard let last = userTexts.last else { return nil }

    var hints: [NLLanguage: Double] = [:]
    for tag in Locale.preferredLanguages.prefix(3) {
      let code = Locale(identifier: tag).language.languageCode?.identifier ?? tag
      hints[NLLanguage(rawValue: code)] = 0.15
    }

    func best(_ text: String) -> (NLLanguage, Double)? {
      let recognizer = NLLanguageRecognizer()
      recognizer.languageHints = hints
      recognizer.processString(text)
      guard let top = recognizer.languageHypotheses(withMaximum: 1).first else { return nil }
      return (top.key, top.value)
    }

    let minConfidence = 0.8
    var pick = best(last)
    if pick == nil || pick!.1 < minConfidence, userTexts.count > 1 {
      pick = best(userTexts.suffix(3).joined(separator: ". ")) ?? pick
    }
    guard let (language, confidence) = pick,
          language != .undetermined,
          confidence >= minConfidence
    else { return nil }
    return Locale(identifier: "en").localizedString(forLanguageCode: language.rawValue)
  }

  private static func ensureAvailable() throws {
    guard SystemLanguageModel.default.isAvailable else {
      throw BridgeError.modelUnavailable(
        "Apple Intelligence model unavailable: \(availabilityMessage())"
      )
    }
  }

  private struct Turn {
    let isUser: Bool
    let text: String
  }

  private static func splitMessages(
    _ messages: [ChatMessage],
    enableTools: Bool
  ) -> (String?, [Turn], String?) {
    var instructions: [String] = []
    var turns: [Turn] = []
    for message in messages {
      var text = (message.content ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
      if message.role == "assistant" {
        // Models copy fences they see in history, so strip them.
        text = stripFenceBlocks(text, languages: uiFenceLanguages)
          .trimmingCharacters(in: .whitespacesAndNewlines)
      }
      guard !text.isEmpty else { continue }
      switch message.role {
      case "system":
        instructions.append(text)
      case "assistant":
        turns.append(Turn(isUser: false, text: text))
      default:
        turns.append(Turn(isUser: true, text: text))
      }
    }
    if enableTools {
      instructions.append(AkiTools.instructionBlurb)
    }
    let language = userLanguageName(messages)
    if let language {
      instructions.insert(AkiTools.languageLine(language), at: 0)
    }
    let joined = instructions.isEmpty ? nil : instructions.joined(separator: "\n\n")
    return (joined, turns, language)
  }
}
