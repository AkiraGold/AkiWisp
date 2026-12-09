import { getCurrentDateTime } from "../datetime.js";
import { geocodePlace, searchPlaces } from "../geocode.js";
import { browsePage } from "./browse.js";
import { calculate } from "./calculate.js";
import { runHelper } from "./helper.js";
import { fetchUrl } from "./fetchPage.js";
import { applyFocus, readTopResults } from "./focus.js";
import {
  executeShowNav,
  executeShowPlaces,
} from "./present.js";
import { webSearch } from "./search.js";

export const TOOL_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: "get_current_datetime",
      description:
        "Get the authoritative current date, time, timezone and unix timestamp from the server clock. Never answer \"now\"/\"today\" or the current unix time from memory.",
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
      name: "ask_helper",
      description:
        "Cheap, private on-device helper. Use it for light text work on text you already have: summarize (short bullets), rewrite, or extract (a plain list). Do not use it for research, math, or facts; use the other tools for those. It may be unavailable; then do the task yourself.",
      parameters: {
        type: "object",
        properties: {
          task: { type: "string", enum: ["summarize", "rewrite", "extract"] },
          text: { type: "string", description: "The text to work on (max 12k chars)" },
          instructions: { type: "string", description: "Optional short extra instruction" },
        },
        required: ["task", "text"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "calculate",
      description:
        "Evaluate an arithmetic expression exactly. Supports + - * / % ^, parentheses, floor/ceil/round/trunc/abs/sqrt/min/max/pow/mod/ln/log10/exp/sin/cos/tan, pi, e, now() (current unix seconds) and unix(\"2026-12-09T21:42:53Z\") (unix seconds of a date). Use it for every calculation or conversion instead of doing the math yourself; look up unknown formulas or constants on the web first.",
      parameters: {
        type: "object",
        properties: {
          expression: {
            type: "string",
            description:
              "e.g. floor((now() - 315964800 + 18) / 604800)",
          },
        },
        required: ["expression"],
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
          read: {
            type: "integer",
            description:
              "Also open the top N result pages (0-3) and return the passages that match the query as `pages`. Use it when snippets are not enough.",
            minimum: 0,
            maximum: 3,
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
        "Find real mapped places (restaurants, shops, landmarks) via OpenStreetMap Nominatim. Prefer this over web_search for \"locations of X in region/city\". Returns name, address, lat/lng and OSM contact/amenity tags when present. Example query: `Subway Jihomoravský kraj` or `Subway Brno`. After results, call show_places to render cards (or show_nav for directions).",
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
        "Resolve a single place name or street address to lat/lng via OpenStreetMap Nominatim. Use the base place name (nominative): Brno not Brna, Praha not Prahy. For directions, follow with show_nav.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description:
              "Place name or full address in base/nominative form (e.g. Brno, Praha)",
          },
          countrycodes: {
            type: "string",
            description:
              "Optional ISO country codes. Omit for browser-locale bias; \"\" for worldwide.",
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
      name: "show_nav",
      description:
        "Present Open-in-app navigation buttons in the UI. Call after geocode_place/search_places when the user wants directions. " +
        "After calling: one short destination confirmation in the user's language only — never write Google/Apple/Waze/HERE/Mapy links or map URLs (this tool is how navigation is shown).",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Optional short title" },
          mode: {
            type: "string",
            description: "driving | walking | transit",
          },
          providers: {
            type: "array",
            items: { type: "string" },
            description: "google, apple, waze, here, mapy — default [google]",
          },
          origin: {
            description:
              '"my_location" (default) or {name,address,lat,lng} for A→B',
          },
          stops: {
            type: "array",
            description: "Destinations only: [{name,address,lat,lng}]",
            items: { type: "object" },
          },
        },
        required: ["stops"],
        additionalProperties: true,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "show_places",
      description:
        "Present place cards + map pins in the UI. Call after search_places with the tool results (pass through non-null fields; never invent ratings/photos).",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Optional list title" },
          places: {
            type: "array",
            description: "Places from search_places results",
            items: { type: "object" },
          },
        },
        required: ["places"],
        additionalProperties: true,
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
          focus: {
            type: "string",
            description:
              "Optional: the exact values/terms you are looking for (e.g. a number or date). Returns only the passages mentioning them instead of the page start.",
          },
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
          focus: {
            type: "string",
            description:
              "Optional: the exact values/terms you are looking for (e.g. a number or date). Returns only the passages mentioning them instead of the page start.",
          },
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

export async function executeToolCall(toolCall) {
  const name = toolCall?.function?.name;
  const args = parseArgs(toolCall?.function?.arguments);

  switch (name) {
    case "get_current_datetime":
      return getCurrentDateTime();
    case "calculate":
      return calculate(args.expression);
    case "ask_helper":
      return runHelper(args);
    case "web_search": {
      const result = await webSearch(args.query, {
        limit: Math.min(10, Math.max(1, Number(args.limit) || 5)),
      });
      const read = Math.min(3, Math.max(0, Math.floor(Number(args.read)) || 0));
      if (read && result.results?.length) {
        result.pages = await readTopResults(result.results, args.query, read, fetchUrl, 350);
      }
      return result;
    }
    case "search_places": {
      const countrycodes = Object.prototype.hasOwnProperty.call(
        args,
        "countrycodes"
      )
        ? String(args.countrycodes ?? "").trim()
        : null;
      return searchPlaces(args.query, {
        limit: Math.min(10, Math.max(1, Number(args.limit) || 10)),
        countrycodes,
      });
    }
    case "geocode_place": {
      const countrycodes = Object.prototype.hasOwnProperty.call(
        args,
        "countrycodes"
      )
        ? String(args.countrycodes ?? "").trim()
        : null;
      return geocodePlace(args.query, { countrycodes });
    }
    case "show_nav":
      return executeShowNav(args);
    case "show_places":
      return executeShowPlaces(args);
    case "fetch_url":
      return applyFocus(await fetchUrl(args.url), args.focus);
    case "browse_page":
      return applyFocus(await browsePage(args.url), args.focus);
    default:
      return { error: `Unknown tool: ${name}` };
  }
}

export { appendPresentationFences, fencesFromPresentationTrace } from "./present.js";
