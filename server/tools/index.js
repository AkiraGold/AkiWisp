import { getCurrentDateTime } from "../datetime.js";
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
        "Search the public web via SearXNG (DuckDuckGo fallback). Use for current events, facts, or finding pages.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query" },
          limit: {
            type: "integer",
            description: "Max results (1-8)",
            minimum: 1,
            maximum: 8,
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

export async function executeToolCall(toolCall) {
  const name = toolCall?.function?.name;
  const args = parseArgs(toolCall?.function?.arguments);

  switch (name) {
    case "get_current_datetime":
      return getCurrentDateTime();
    case "web_search":
      return webSearch(args.query, {
        limit: Math.min(8, Math.max(1, Number(args.limit) || 5)),
      });
    case "fetch_url":
      return fetchUrl(args.url);
    case "browse_page":
      return browsePage(args.url);
    default:
      return { error: `Unknown tool: ${name}` };
  }
}
