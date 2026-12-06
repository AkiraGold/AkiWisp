import { getCurrentDateTime } from "../datetime.js";
import { geocodePlace, searchPlaces } from "../geocode.js";
import { browsePage } from "./browse.js";
import { fetchUrl } from "./fetchPage.js";
import { webSearch } from "./search.js";

export const TOOL_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: "get_current_datetime",
      description:
        "Get the authoritative current date and time from the server clock.",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_search",
      description:
        "Search the public web via SearXNG (DuckDuckGo fallback). For local businesses, search the brand + city + address/mall keywords (e.g. `\"Subway\" Brno Vaňkovka address`). Do not invent places not present in results.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query" },
          limit: {
            type: "integer",
            description: "Max results (1-10)",
            minimum: 1,
            maximum: 10,
          },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_places",
      description:
        "Find real mapped places (restaurants, shops, landmarks) via OpenStreetMap Nominatim. Prefer this over web_search for \"locations of X in region/city\". Returns name, address, lat/lng and OSM contact/amenity tags when present. Example query: `Subway Jihomoravský kraj` or `Subway Brno`.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Brand/place + city or region, e.g. Subway Jihomoravský kraj",
          },
          limit: {
            type: "integer",
            description: "Max places (1-10)",
            minimum: 1,
            maximum: 10,
          },
          countrycodes: {
            type: "string",
            description:
              "Optional ISO 3166-1 alpha-2 country codes (comma-separated). Omit to use the user's browser locale bias; pass \"\" for worldwide.",
          },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "geocode_place",
      description:
        "Resolve a single place name or street address to lat/lng via OpenStreetMap Nominatim.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Place name or full address to geocode",
          },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fetch_url",
      description:
        "Fetch a public URL over HTTP and extract readable page text. Prefer this before browse_page.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "http(s) URL to fetch" },
        },
        required: ["url"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "browse_page",
      description:
        "Open a public URL in a headless browser (Playwright) when fetch_url fails or the page needs JavaScript.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "http(s) URL to browse" },
        },
        required: ["url"],
        additionalProperties: false,
      },
    },
  },
];

function parseArgs(raw) {
  if (!raw) return {};
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export async function executeToolCall(
  toolCall,
  { defaultCountrycodes = null } = {}
) {
  const name = toolCall?.function?.name;
  const args = parseArgs(toolCall?.function?.arguments);

  switch (name) {
    case "get_current_datetime":
      return getCurrentDateTime();
    case "web_search":
      return webSearch(args.query, {
        limit: Math.min(10, Math.max(1, Number(args.limit) || 5)),
      });
    case "search_places": {
      // Omitted → locale bias; "" → worldwide; otherwise use the arg.
      const countrycodes = Object.prototype.hasOwnProperty.call(
        args,
        "countrycodes"
      )
        ? String(args.countrycodes ?? "").trim() || null
        : defaultCountrycodes;
      return searchPlaces(args.query, {
        limit: Math.min(10, Math.max(1, Number(args.limit) || 10)),
        countrycodes,
      });
    }
    case "geocode_place":
      return geocodePlace(args.query);
    case "fetch_url":
      return fetchUrl(args.url);
    case "browse_page":
      return browsePage(args.url);
    default:
      return { error: `Unknown tool: ${name}` };
  }
}
