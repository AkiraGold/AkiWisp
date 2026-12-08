import { isIP } from "node:net";

const DEV_ORIGINS = new Set([
  "http://localhost:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174",
]);

function ipv4ToInt(ip) {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

function isPrivateIpv4(ip) {
  const n = ipv4ToInt(ip);
  // 10.0.0.0/8
  if (n >= ipv4ToInt("10.0.0.0") && n <= ipv4ToInt("10.255.255.255")) return true;
  // 172.16.0.0/12
  if (n >= ipv4ToInt("172.16.0.0") && n <= ipv4ToInt("172.31.255.255")) return true;
  // 192.168.0.0/16
  if (n >= ipv4ToInt("192.168.0.0") && n <= ipv4ToInt("192.168.255.255")) return true;
  return false;
}

/** True for loopback / RFC1918 literal IPs (not hostname prefixes like 10.evil.com). */
export function isPrivateLanHostname(hostname) {
  const host = String(hostname || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (!host) return false;
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") return true;

  const kind = isIP(host);
  if (kind === 4) return isPrivateIpv4(host);
  if (kind === 6) {
    return (
      host === "::1" ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("fe80:")
    );
  }
  return false;
}

function configuredPublicOrigins() {
  const origins = new Set();
  const candidates = [
    process.env.BETTER_AUTH_URL,
    ...String(process.env.BETTER_AUTH_TRUSTED_ORIGINS || "").split(","),
  ];
  for (const raw of candidates) {
    const value = String(raw || "").trim();
    if (!value) continue;
    try {
      origins.add(new URL(value).origin);
    } catch {
      /* ignore bad env */
    }
  }
  return origins;
}

export function isAllowedWebOrigin(origin) {
  if (!origin) return true;
  if (DEV_ORIGINS.has(origin)) return true;
  if (configuredPublicOrigins().has(origin)) return true;
  try {
    const { protocol, hostname } = new URL(origin);
    if (protocol !== "http:" && protocol !== "https:") return false;
    return isPrivateLanHostname(hostname);
  } catch {
    return false;
  }
}

// WebAuthn rejects IP rpIDs — rewrite loopback to `localhost`.
export function preferLocalhostOrigin(origin) {
  if (!origin) return origin;
  try {
    const o = new URL(origin);
    if (o.hostname === "127.0.0.1" || o.hostname === "[::1]" || o.hostname === "::1") {
      o.hostname = "localhost";
    }
    return o.origin;
  } catch {
    return origin;
  }
}

export function alignAuthUrlToOrigin(url, origin) {
  const alignedOrigin = preferLocalhostOrigin(origin);
  if (!url || !alignedOrigin || !isAllowedWebOrigin(alignedOrigin)) return url;
  try {
    const next = new URL(url);
    const o = new URL(alignedOrigin);
    next.protocol = o.protocol;
    next.host = o.host;
    for (const key of [
      "callbackURL",
      "newUserCallbackURL",
      "errorCallbackURL",
    ]) {
      const raw = next.searchParams.get(key);
      if (!raw) continue;
      try {
        const cb = new URL(raw, alignedOrigin);
        cb.protocol = o.protocol;
        cb.host = o.host;
        next.searchParams.set(key, cb.toString());
      } catch {
        /* leave param */
      }
    }
    return next.toString();
  } catch {
    return url;
  }
}

export { DEV_ORIGINS };
