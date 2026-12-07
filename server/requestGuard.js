import { timingSafeEqual } from "node:crypto";
import { isAllowedWebOrigin } from "./lanOrigin.js";

const LOCAL_HOSTS = new Set([
  "127.0.0.1",
  "localhost",
  "[::1]",
  "::1",
]);

const LOOPBACK_BINDS = new Set([
  "127.0.0.1",
  "localhost",
  "::1",
  "[::1]",
]);

function hostAllowed(hostHeader) {
  const raw = String(hostHeader || "").trim().toLowerCase();
  if (!raw) return false;
  const host = raw.split(":")[0];
  return LOCAL_HOSTS.has(host);
}

export function isLoopbackBind(host) {
  const h = String(host || "").trim().toLowerCase();
  return LOOPBACK_BINDS.has(h);
}

export function apiAccessToken() {
  return String(process.env.AKI_WISP_API_TOKEN || "").trim();
}

export function tokensMatch(provided, expected) {
  const a = Buffer.from(String(provided || ""), "utf8");
  const b = Buffer.from(String(expected || ""), "utf8");
  if (a.length !== b.length) {
    if (a.length > 0) timingSafeEqual(a, a);
    return false;
  }
  return timingSafeEqual(a, b);
}

function extractBearer(c) {
  const dedicated = c.req.header("x-akiwisp-api-token");
  if (dedicated) return String(dedicated).trim();
  const auth = String(c.req.header("authorization") || "");
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

function isExactJsonContentType(contentType) {
  const raw = String(contentType || "").toLowerCase().trim();
  if (!raw) return false;
  const [mime] = raw.split(";");
  return mime.trim() === "application/json";
}

export function assertLocalApiRequest(
  c,
  { requireJson = false, skipApiToken = false } = {}
) {
  const expectedToken = apiAccessToken();
  const providedToken = extractBearer(c);
  const tokenOk =
    Boolean(expectedToken) && tokensMatch(providedToken, expectedToken);

  // skipApiToken: bridge route uses AKI_WISP_BRIDGE_TOKEN instead.
  if (!skipApiToken) {
    if (expectedToken) {
      if (!tokenOk) {
        return c.json({ error: { message: "Unauthorized" } }, 401);
      }
    } else if (!hostAllowed(c.req.header("host"))) {
      // No API token → loopback Host allow-list only.
      return c.json({ error: { message: "Forbidden host" } }, 403);
    }
  }

  const origin = c.req.header("origin");
  if (origin && !isAllowedWebOrigin(origin)) {
    return c.json({ error: { message: "Forbidden origin" } }, 403);
  }

  if (requireJson && !isExactJsonContentType(c.req.header("content-type"))) {
    return c.json(
      { error: { message: "Content-Type must be application/json" } },
      415
    );
  }

  return null;
}

export function clampMaxTokens(value, { fallback = 8_192, max = 16_384 } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.floor(n), max);
}
