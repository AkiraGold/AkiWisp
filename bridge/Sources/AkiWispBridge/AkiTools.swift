import Foundation
import FoundationModels

struct GetCurrentDatetimeTool: Tool {
  let name = "get_current_datetime"
  let description = "The current moment only: now/today's date, time, timezone and current unix timestamp. Not for converting other dates or timestamps."

  @Generable
  struct Arguments: Sendable {}

  func call(arguments: Arguments) async throws -> String {
    _ = arguments
    return try await ToolRuntime.execute(name: name, arguments: [:])
  }
}

struct CalculateTool: Tool {
  let name = "calculate"
  let description =
    "Exact calculator. Supports + - * / % ^, parentheses, floor ceil round trunc abs sqrt min max pow mod ln log10 exp sin cos tan, pi, e, " +
    "now() = current unix seconds, unix(\"2026-12-09T21:42:53Z\") = unix seconds of a date. " +
    "Use it for every calculation or conversion instead of doing the math yourself."

  @Generable
  struct Arguments: Sendable {
    @Guide(description: "Expression, e.g. floor((now() - 315964800 + 18) / 604800)")
    var expression: String
  }

  func call(arguments: Arguments) async throws -> String {
    try await ToolRuntime.execute(name: name, arguments: ["expression": arguments.expression])
  }
}

struct WebSearchTool: Tool {
  let name = "web_search"
  let description =
    "Search the public web for news, docs, or general facts; also returns relevant text from the top pages. Not for map locations of businesses — use search_places."

  @Generable
  struct Arguments: Sendable {
    @Guide(description: "Search query")
    var query: String
  }

  func call(arguments: Arguments) async throws -> String {
    try await ToolRuntime.execute(
      name: name,
      arguments: ["query": arguments.query, "limit": 4, "read": ToolRuntime.pageBudget]
    )
  }
}

struct SearchPlacesTool: Tool {
  let name = "search_places"
  let description =
    "List several businesses or points of interest (shops, restaurants, brands) in an area. " +
    "Not for a single city/address destination - use geocode_place for that."

  @Generable
  struct Arguments: Sendable {
    @Guide(
      description:
        "Keep the brand or place name the user asked for, plus geography (city/region)."
    )
    var query: String
  }

  func call(arguments: Arguments) async throws -> String {
    try await ToolRuntime.execute(
      name: name,
      arguments: ["query": arguments.query, "limit": 10]
    )
  }
}

struct GeocodePlaceTool: Tool {
  let name = "geocode_place"
  let description =
    "Look up one destination (city, address, landmark) to get its name, address and lat/lng. Use before show_nav. " +
    "Pass the place in its dictionary (nominative) form, not a grammatically inflected one."

  @Generable
  struct Arguments: Sendable {
    @Guide(description: "Place name or address in dictionary form")
    var query: String
  }

  func call(arguments: Arguments) async throws -> String {
    try await ToolRuntime.execute(
      name: name,
      arguments: ["query": arguments.query]
    )
  }
}

struct FetchUrlTool: Tool {
  let name = "fetch_url"
  let description = "Fetch a public URL and extract readable text."

  @Generable
  struct Arguments: Sendable {
    @Guide(description: "http(s) URL")
    var url: String
    @Guide(description: "Optional: exact values/terms you are looking for, e.g. a number or date; returns only matching passages")
    var focus: String?
  }

  func call(arguments: Arguments) async throws -> String {
    var args: [String: Any] = ["url": arguments.url]
    if let focus = arguments.focus, !focus.isEmpty { args["focus"] = focus }
    return try await ToolRuntime.execute(name: name, arguments: args)
  }
}

struct BrowsePageTool: Tool {
  let name = "browse_page"
  let description = "Headless-browser fetch when fetch_url is not enough."

  @Generable
  struct Arguments: Sendable {
    @Guide(description: "http(s) URL")
    var url: String
    @Guide(description: "Optional: exact values/terms you are looking for, e.g. a number or date; returns only matching passages")
    var focus: String?
  }

  func call(arguments: Arguments) async throws -> String {
    var args: [String: Any] = ["url": arguments.url]
    if let focus = arguments.focus, !focus.isEmpty { args["focus"] = focus }
    return try await ToolRuntime.execute(name: name, arguments: args)
  }
}

struct ShowNavTool: Tool {
  let name = "show_nav"
  let description =
    "Show navigation buttons for one destination. Call after geocode_place, " +
    "using that result's name/address/lat/lng. Never invent coordinates."

  @Generable
  struct Arguments: Sendable {
    @Guide(description: "Destination name from the geocode/search result")
    var name: String
    @Guide(description: "Destination address from the geocode/search result")
    var address: String
    @Guide(description: "Latitude from the geocode/search result")
    var lat: Double
    @Guide(description: "Longitude from the geocode/search result")
    var lng: Double
    @Guide(description: "Optional: driving, walking, or transit")
    var mode: String?
  }

  func call(arguments: Arguments) async throws -> String {
    let stop: [String: Any] = [
      "name": arguments.name,
      "address": arguments.address,
      "lat": arguments.lat,
      "lng": arguments.lng,
    ]
    let payload: [String: Any] = [
      "mode": (arguments.mode?.isEmpty == false ? arguments.mode! : "driving"),
      "providers": ["google"],
      "origin": "my_location",
      "stops": [stop],
    ]
    return ToolRuntime.presentLocal(name: name, arguments: payload)
  }
}

@Generable
struct PlaceArgument: Sendable {
  @Guide(description: "Place name from search_places")
  var name: String
  @Guide(description: "Address from search_places")
  var address: String
  @Guide(description: "Latitude from search_places")
  var lat: Double
  @Guide(description: "Longitude from search_places")
  var lng: Double
}

struct ShowPlacesTool: Tool {
  let name = "show_places"
  let description =
    "Show place cards and a map for places found with search_places. " +
    "Copy values from the results; never invent places."

  @Generable
  struct Arguments: Sendable {
    @Guide(description: "Places taken from search_places results", .maximumCount(10))
    var places: [PlaceArgument]
  }

  func call(arguments: Arguments) async throws -> String {
    let places: [[String: Any]] = arguments.places.map {
      ["name": $0.name, "address": $0.address, "lat": $0.lat, "lng": $0.lng]
    }
    return ToolRuntime.presentLocal(name: name, arguments: ["places": places])
  }
}

enum AkiTools {
  static let all: [any Tool] = [
    GetCurrentDatetimeTool(),
    CalculateTool(),
    WebSearchTool(),
    SearchPlacesTool(),
    GeocodePlaceTool(),
    ShowNavTool(),
    ShowPlacesTool(),
    FetchUrlTool(),
    BrowsePageTool(),
  ]

  /// Tools whose results go stale quickly; see ChatEngine.toolHistory.
  static let staleTools: Set<String> = ["get_current_datetime"]

  static let instructionBlurb = """
  You are a helpful assistant. Answer only the user's latest message; earlier turns are context, never text to repeat.
  Greetings, thanks and small talk need no tool. Never guess numbers, dates, prices or facts you cannot know for sure.
  Time-dependent answers go stale: always call the tool again instead of reusing an earlier answer.
  Never do arithmetic or conversions in your head: use calculate (it can read the clock with now()). Your memory of formulas, epochs and constants is unreliable: for any specialised time scale, unit or standard, web_search its definition first, take the constants from the results, then calculate.
  For live facts: web_search (it already returns text from the top pages); only if that is not enough, fetch_url a result page that contains the answer (converter pages that take the value in the URL work well), passing the exact value you need as focus, and answer from the returned text. If a page lacks the answer, try another result.
  Directions: geocode_place, then show_nav. Place listings: search_places, then show_places.
  Cards and maps are drawn by the app from show_nav/show_places - never write links, JSON or code blocks for them.
  After a tool returns, answer the question asked in one or two natural sentences using the tool's data. After show_nav just confirm the destination briefly (no steps, distances or times).
  """

  static func languageLine(_ language: String) -> String {
    "The user writes in \(language). Write your whole reply in \(language), regardless of the language of earlier turns."
  }
}
