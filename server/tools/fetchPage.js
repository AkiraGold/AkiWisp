import { Readability } from "@mozilla/readability";
import { JSDOM } from "jsdom";

const USER_AGENT =
  "Mozilla/5.0 (compatible; AkiWisp/0.1; +https://localhost) AppleWebKit/537.36";
const MAX_BYTES = 1_500_000;
const MAX_TEXT = 12_000;

const BLOCKED_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "metadata.google.internal",
]);

export function assertPublicHttpUrl(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl || ""));
  } catch {
    throw new Error("Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http/https URLs are allowed");
  }
  const host = url.hostname.toLowerCase();
  if (
    BLOCKED_HOSTS.has(host) ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.|169\.254\.)/.test(host)
  ) {
    throw new Error("That host is not allowed");
  }
  return url;
}

function extractReadable(html, url) {
  const dom = new JSDOM(html, { url: String(url) });
  const reader = new Readability(dom.window.document);
  const article = reader.parse();
  const title = article?.title || dom.window.document.title || "";
  const text = (article?.textContent || dom.window.document.body?.textContent || "")
    .replace(/\s+/g, " ")
    .trim();
  return {
    title,
    text: text.slice(0, MAX_TEXT),
    truncated: text.length > MAX_TEXT,
  };
}

export async function fetchUrl(rawUrl) {
  const url = assertPublicHttpUrl(rawUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      signal: controller.signal,
      redirect: "follow",
    });

    if (!response.ok) {
      return {
        ok: false,
        url: url.href,
        status: response.status,
        error: `Fetch failed (${response.status})`,
      };
    }

    const contentType = response.headers.get("content-type") || "";
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_BYTES) {
      return {
        ok: false,
        url: url.href,
        status: response.status,
        error: "Response too large",
      };
    }

    const html = buffer.toString("utf8");
    if (!/html|xml|text\//i.test(contentType) && !/<html/i.test(html)) {
      return {
        ok: true,
        url: url.href,
        status: response.status,
        contentType,
        title: "",
        text: html.slice(0, MAX_TEXT),
        truncated: html.length > MAX_TEXT,
      };
    }

    const extracted = extractReadable(html, response.url || url.href);
    return {
      ok: true,
      url: response.url || url.href,
      status: response.status,
      contentType,
      ...extracted,
    };
  } catch (error) {
    return {
      ok: false,
      url: url.href,
      error:
        error?.name === "AbortError"
          ? "Fetch timed out"
          : String(error?.message || error),
    };
  } finally {
    clearTimeout(timer);
  }
}

export { extractReadable, MAX_TEXT };
