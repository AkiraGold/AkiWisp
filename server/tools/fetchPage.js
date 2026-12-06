import dns from "node:dns/promises";
import net from "node:net";
import { Readability } from "@mozilla/readability";
import { JSDOM } from "jsdom";

const USER_AGENT =
  "Mozilla/5.0 (compatible; AkiWisp/0.1; +https://localhost) AppleWebKit/537.36";
const MAX_BYTES = 1_500_000;
const MAX_TEXT = 12_000;
const MAX_REDIRECTS = 5;

const BLOCKED_HOSTS = new Set([
  "localhost",
  "metadata.google.internal",
  "host.docker.internal",
  "kubernetes.docker.internal",
  "docker.for.mac.localhost",
  "docker.for.mac.host.internal",
]);

function normalizeHostname(hostname) {
  return String(hostname || "")
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
}

export function isPrivateIp(ip) {
  const value = String(ip || "").toLowerCase();
  if (!value) return true;

  if (value.startsWith("::ffff:")) {
    return isPrivateIp(value.slice(7));
  }

  if (net.isIPv4(value)) {
    const parts = value.split(".").map(Number);
    if (parts.length !== 4 || parts.some((part) => Number.isNaN(part))) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 192 && b === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(value)) {
    if (value === "::" || value === "::1") return true;
    if (value.startsWith("fc") || value.startsWith("fd")) return true;
    if (value.startsWith("fe80:") || value.startsWith("fe8") || value.startsWith("fe9")) {
      return true;
    }
    if (value.startsWith("fea") || value.startsWith("feb")) return true;
    return false;
  }

  return true;
}

export async function assertPublicHttpUrl(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl || ""));
  } catch {
    throw new Error("Invalid URL");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http/https URLs are allowed");
  }
  if (url.username || url.password) {
    throw new Error("URLs with credentials are not allowed");
  }

  const host = normalizeHostname(url.hostname);
  if (
    !host ||
    BLOCKED_HOSTS.has(host) ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    throw new Error("That host is not allowed");
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error("That host is not allowed");
    }
    return url;
  }

  let addresses;
  try {
    addresses = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error("Could not resolve host");
  }
  if (!addresses.length) {
    throw new Error("Could not resolve host");
  }
  for (const entry of addresses) {
    if (isPrivateIp(entry.address)) {
      throw new Error("That host is not allowed");
    }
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
  let currentUrl = null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    currentUrl = await assertPublicHttpUrl(rawUrl);
    let response = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      response = await fetch(currentUrl, {
        headers: {
          "User-Agent": USER_AGENT,
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        signal: controller.signal,
        redirect: "manual",
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          return {
            ok: false,
            url: currentUrl.href,
            status: response.status,
            error: `Redirect without Location (${response.status})`,
          };
        }
        if (hop === MAX_REDIRECTS) {
          return {
            ok: false,
            url: currentUrl.href,
            status: response.status,
            error: "Too many redirects",
          };
        }
        currentUrl = await assertPublicHttpUrl(
          new URL(location, currentUrl).href
        );
        continue;
      }
      break;
    }

    if (!response) {
      return { ok: false, url: currentUrl.href, error: "Empty response" };
    }

    if (!response.ok) {
      return {
        ok: false,
        url: currentUrl.href,
        status: response.status,
        error: `Fetch failed (${response.status})`,
      };
    }

    const contentType = response.headers.get("content-type") || "";
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_BYTES) {
      return {
        ok: false,
        url: currentUrl.href,
        status: response.status,
        error: "Response too large",
      };
    }

    const html = buffer.toString("utf8");
    if (!/html|xml|text\//i.test(contentType) && !/<html/i.test(html)) {
      return {
        ok: true,
        url: currentUrl.href,
        status: response.status,
        contentType,
        title: "",
        text: html.slice(0, MAX_TEXT),
        truncated: html.length > MAX_TEXT,
      };
    }

    const extracted = extractReadable(html, currentUrl.href);
    return {
      ok: true,
      url: currentUrl.href,
      status: response.status,
      contentType,
      ...extracted,
    };
  } catch (error) {
    return {
      ok: false,
      url: currentUrl?.href || String(rawUrl || ""),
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
