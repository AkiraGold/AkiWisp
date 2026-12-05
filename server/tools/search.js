const USER_AGENT =
  "Mozilla/5.0 (compatible; AkiWisp/0.1; +https://localhost) AppleWebKit/537.36";

const SEARX_URL =
  process.env.SEARXNG_URL || "http://localhost:8088";

function decodeHtml(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/<\/?b>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function unwrapDuckRedirect(href) {
  try {
    const url = new URL(href, "https://duckduckgo.com");
    if (url.pathname === "/l/" && url.searchParams.get("uddg")) {
      return decodeURIComponent(url.searchParams.get("uddg"));
    }
    return url.href;
  } catch {
    return href;
  }
}

async function searchViaSearx(query, limit, signal) {
  const url = new URL("/search", SEARX_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("format", "json");

  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    signal,
  });
  if (!response.ok) {
    throw new Error(`SearXNG failed (${response.status})`);
  }
  const data = await response.json();
  const results = (data.results || [])
    .slice(0, limit)
    .map((item) => ({
      title: decodeHtml(item.title || ""),
      url: item.url || item.href || "",
      snippet: decodeHtml(item.content || item.snippet || ""),
    }))
    .filter((item) => item.title && item.url);

  return results;
}

function parseDuckHtml(html, limit) {
  const results = [];
  const blockRe =
    /<div class="result[^"]*"[^>]*>[\s\S]*?<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>|<div class="result__snippet"[^>]*>([\s\S]*?)<\/div>)?/gi;

  let match;
  while ((match = blockRe.exec(html)) && results.length < limit) {
    const href = unwrapDuckRedirect(match[1]);
    const title = decodeHtml(match[2]);
    const snippet = decodeHtml(match[3] || match[4] || "");
    if (!href || !title) continue;
    results.push({ title, url: href, snippet });
  }
  return results;
}

async function searchViaDuckDuckGo(query, limit, signal) {
  const endpoints = [
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
    `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`,
  ];

  for (const endpoint of endpoints) {
    const response = await fetch(endpoint, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
      signal,
      redirect: "follow",
    });
    if (!response.ok) continue;
    const html = await response.text();
    const parsed = parseDuckHtml(html, limit);
    if (parsed.length) return parsed;

    if (/lite\.duckduckgo/.test(endpoint)) {
      const lite = [];
      const re =
        /<a[^>]*rel="nofollow"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = re.exec(html)) && lite.length < limit) {
        const href = unwrapDuckRedirect(m[1]);
        const title = decodeHtml(m[2]);
        if (!href || !title || href.includes("duckduckgo.com")) continue;
        lite.push({ title, url: href, snippet: "" });
      }
      if (lite.length) return lite;
    }
  }
  return [];
}

export async function webSearch(query, { limit = 5 } = {}) {
  const q = String(query || "").trim();
  if (!q) return { results: [], error: "Missing query" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  const errors = [];

  try {
    try {
      const results = await searchViaSearx(q, limit, controller.signal);
      if (results.length) {
        return { results, query: q, provider: "searxng" };
      }
    } catch (error) {
      errors.push(`searxng: ${error?.message || error}`);
    }

    try {
      const results = await searchViaDuckDuckGo(q, limit, controller.signal);
      if (results.length) {
        return { results, query: q, provider: "duckduckgo" };
      }
    } catch (error) {
      errors.push(`duckduckgo: ${error?.message || error}`);
    }

    return {
      results: [],
      query: q,
      error: errors[0] || "No search results",
    };
  } catch (error) {
    return {
      results: [],
      query: q,
      error:
        error?.name === "AbortError"
          ? "Search timed out"
          : String(error?.message || error),
    };
  } finally {
    clearTimeout(timer);
  }
}
