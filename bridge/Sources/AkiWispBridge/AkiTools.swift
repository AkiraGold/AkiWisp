import Foundation
import FoundationModels

struct GetCurrentDatetimeTool: Tool {
  let name = "get_current_datetime"
  let description = "Current date/time from the server clock."

  @Generable
  struct Arguments: Sendable {
    @Guide(description: "Pass true to confirm.")
    var confirm: Bool
  }

  func call(arguments: Arguments) async throws -> String {
    _ = arguments
    return try await ToolRuntime.execute(name: name, arguments: [:])
  }
}

struct WebSearchTool: Tool {
  let name = "web_search"
  let description =
    "Search the public web for news, docs, or general facts. Do not use for restaurant/shop/brand map locations — use search_places."

  @Generable
  struct Arguments: Sendable {
    @Guide(description: "Search query")
    var query: String
  }

  func call(arguments: Arguments) async throws -> String {
    try await ToolRuntime.execute(
      name: name,
      arguments: ["query": arguments.query, "limit": 5]
    )
  }
}

struct SearchPlacesTool: Tool {
  let name = "search_places"
  let description =
    "Find mapped businesses/POIs via OpenStreetMap when the user explicitly asks for locations or nearby places. " +
    "Put brand + geography in the query (city/region/country as needed). Not for domains, usernames, or non-map questions."

  @Generable
  struct Arguments: Sendable {
    @Guide(
      description:
        "Must keep the brand or place name the user asked for, plus geography — e.g. Subway Trnava. Never drop the brand and search generic restaurants."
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
  let description = "Resolve a place or address to lat/lng."

  @Generable
  struct Arguments: Sendable {
    @Guide(description: "Place name or address")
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
  }

  func call(arguments: Arguments) async throws -> String {
    try await ToolRuntime.execute(
      name: name,
      arguments: ["url": arguments.url]
    )
  }
}

struct BrowsePageTool: Tool {
  let name = "browse_page"
  let description = "Headless-browser fetch when fetch_url is not enough."

  @Generable
  struct Arguments: Sendable {
    @Guide(description: "http(s) URL")
    var url: String
  }

  func call(arguments: Arguments) async throws -> String {
    try await ToolRuntime.execute(
      name: name,
      arguments: ["url": arguments.url]
    )
  }
}

enum AkiTools {
  static let all: [any Tool] = [
    GetCurrentDatetimeTool(),
    WebSearchTool(),
    SearchPlacesTool(),
    GeocodePlaceTool(),
    FetchUrlTool(),
    BrowsePageTool(),
  ]

  static let withoutPlaces: [any Tool] = [
    GetCurrentDatetimeTool(),
    WebSearchTool(),
    GeocodePlaceTool(),
    FetchUrlTool(),
    BrowsePageTool(),
  ]

  static let instructionBlurb = """
  You have tools. Use them only when the latest user message needs real-world data.
  search_places: only for explicit map/business/POI questions (nearby restaurants, brand locations in a city, "where is this store").
  Do NOT call search_places for domains, usernames, filenames, coding, chitchat, roleplay, or when the user says they are not looking up places.
  Do NOT re-list or re-emit earlier ```places / ```map blocks unless the latest message asks for places again.
  web_search: news, docs, general facts — not restaurant/shop map pins.
  Never invent places or claim none exist unless search_places returned empty. Then emit ```places with every result.
  """
}
