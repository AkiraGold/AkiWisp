// shortcut: loopback + Origin/JSON only; no daily spend cap yet.
const ALLOWED_ORIGINS = new Set([
  "http://localhost:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174",
]);

const LOCAL_HOSTS = new Set([
  "127.0.0.1",
  "localhost",
  "[::1]",
  "::1",
]);

function hostAllowed(hostHeader) {
  const raw = String(hostHeader || "").trim().toLowerCase();
  if (!raw) return false;
  const host = raw.split(":")[0];
  return LOCAL_HOSTS.has(host);
}

export function assertLocalApiRequest(c, { requireJson = false } = {}) {
  if (!hostAllowed(c.req.header("host"))) {
    return c.json({ error: { message: "Forbidden host" } }, 403);
  }

  const origin = c.req.header("origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return c.json({ error: { message: "Forbidden origin" } }, 403);
  }

  if (requireJson) {
    const contentType = String(c.req.header("content-type") || "").toLowerCase();
    if (!contentType.includes("application/json")) {
      return c.json(
        { error: { message: "Content-Type must be application/json" } },
        415
      );
    }
  }

  return null;
}

export function clampMaxTokens(value, { fallback = 8_192, max = 16_384 } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.floor(n), max);
}
