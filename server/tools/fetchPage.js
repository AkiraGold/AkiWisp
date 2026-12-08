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

const BLOCKED_HOST_SUFFIXES = [
  ".local",
  ".lan",
  ".home",
  ".corp",
  ".intranet",
  ".internal",
  ".localhost",
  ".localdomain",
];

/** Unwrap only a full [ipv6] pair; half-brackets stay and fail IP checks. */
function unwrapIpv6Brackets(host) {
  if (host.startsWith("[") && host.endsWith("]") && host.length > 2) {
    return host.slice(1, -1);
  }
  return host;
}

function normalizeHostname(hostname) {
  // Trailing dots are the same DNS name; strip so blocklists still match.
  return unwrapIpv6Brackets(String(hostname || "").toLowerCase()).replace(
    /\.+$/,
    ""
  );
}

function isPrivateIpv4Octets(a, b, c, d) {
  if (![a, b, c, d].every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    return true;
  }
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 168 && b === 63 && c === 129 && d === 16) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true; // multicast + reserved Class E
  return false;
}

/** Expand IPv6 (incl. :ffff:1.2.3.4 tails) to 16 bytes; null if malformed. */
function ipv6ToBytes(ip) {
  let s = String(ip || "")
    .toLowerCase()
    .split("%")[0];
  if (!s || !net.isIPv6(s)) return null;

  const dotted = s.match(/:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dotted) {
    const parts = dotted[1].split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => n > 255)) return null;
    const hi = ((parts[0] << 8) | parts[1]).toString(16);
    const lo = ((parts[2] << 8) | parts[3]).toString(16);
    s = `${s.slice(0, -dotted[1].length)}${hi}:${lo}`;
  }

  if (s.includes(":::")) return null;
  const sides = s.split("::");
  if (sides.length > 2) return null;

  const parseGroups = (part) =>
    part === "" ? [] : part.split(":").filter((g) => g !== "");

  const head = parseGroups(sides[0] || "");
  const tail = sides.length === 2 ? parseGroups(sides[1] || "") : [];
  const fill = sides.length === 2 ? 8 - head.length - tail.length : 0;
  if (sides.length === 1 && head.length !== 8) return null;
  if (sides.length === 2 && fill < 0) return null;

  const groups = [...head, ...Array(Math.max(fill, 0)).fill("0"), ...tail];
  if (groups.length !== 8) return null;

  const bytes = Buffer.alloc(16);
  for (let i = 0; i < 8; i += 1) {
    if (!/^[0-9a-f]{1,4}$/.test(groups[i])) return null;
    const n = Number.parseInt(groups[i], 16);
    bytes[i * 2] = (n >> 8) & 0xff;
    bytes[i * 2 + 1] = n & 0xff;
  }
  return bytes;
}

function mappedOrCompatibleIpv4(bytes) {
  const zeros = (end) => {
    for (let i = 0; i < end; i += 1) if (bytes[i] !== 0) return false;
    return true;
  };
  if (zeros(10) && bytes[10] === 0xff && bytes[11] === 0xff) {
    return [bytes[12], bytes[13], bytes[14], bytes[15]];
  }
  if (zeros(12)) {
    const a = bytes[12];
    const b = bytes[13];
    const c = bytes[14];
    const d = bytes[15];
    if (a === 0 && b === 0 && c === 0 && (d === 0 || d === 1)) return null;
    return [a, b, c, d];
  }
  return null;
}

/** IPv4 embedded in NAT64 / SIIT / 6to4, or null. */
function embeddedIpv4(bytes) {
  const at = (i) => [bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]];
  const zeros = (from, to) => bytes.slice(from, to).every((b) => b === 0);
  const prefix = (...p) => p.every((v, i) => bytes[i] === v);
  if (prefix(0x00, 0x64, 0xff, 0x9b) && zeros(4, 12)) return at(12);
  if (zeros(0, 8) && bytes[8] === 0xff && bytes[9] === 0xff && zeros(10, 12)) {
    return at(12);
  }
  if (prefix(0x20, 0x02)) return at(2);
  return null;
}

export function isPrivateIp(ip) {
  const value = unwrapIpv6Brackets(
    String(ip || "").toLowerCase().split("%")[0]
  );
  if (!value) return true;

  if (net.isIPv4(value)) {
    const parts = value.split(".").map(Number);
    return isPrivateIpv4Octets(parts[0], parts[1], parts[2], parts[3]);
  }

  const bytes = ipv6ToBytes(value);
  if (!bytes) return true;

  const mapped = mappedOrCompatibleIpv4(bytes);
  if (mapped) return isPrivateIpv4Octets(...mapped);

  if (bytes.every((b) => b === 0)) return true;
  if (bytes.slice(0, 15).every((b) => b === 0) && bytes[15] === 1) return true;
  if ((bytes[0] & 0xfe) === 0xfc) return true;
  if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) return true;
  if (bytes[0] === 0xff) return true;
  if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0xc0) return true;
  if (bytes[0] === 0x01 && bytes[1] === 0 && bytes.slice(2, 8).every((b) => b === 0)) {
    return true;
  }
  if (bytes[0] === 0x20 && bytes[1] === 0x01 && bytes[2] <= 0x01) return true;
  if (
    bytes[0] === 0x00 &&
    bytes[1] === 0x64 &&
    bytes[2] === 0xff &&
    bytes[3] === 0x9b &&
    bytes[4] === 0x00 &&
    bytes[5] === 0x01
  ) {
    return true;
  }

  const embedded = embeddedIpv4(bytes);
  if (embedded) return isPrivateIpv4Octets(...embedded);

  return false;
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
    BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    throw new Error("That host is not allowed");
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error("That host is not allowed");
    }
    return url;
  }
  // Dotless names can resolve via search domains to internal hosts.
  if (!host.includes(".")) {
    throw new Error("That host is not allowed");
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

  // shortcut: DNS checked here, then fetch/Playwright resolve again (rebinding).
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
