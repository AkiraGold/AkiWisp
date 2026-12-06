import { spawn } from "node:child_process";

const SERVICE_TYPE = "_akiwisp-bridge._tcp";
const DEFAULT_PORT = 8791;

export function bridgeToken() {
  return String(process.env.AKI_WISP_BRIDGE_TOKEN || "").trim();
}

export function bridgeUrlOverride() {
  return String(process.env.AKI_WISP_BRIDGE_URL || "").trim().replace(/\/$/, "");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function runDnsSd(args, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn("dns-sd", args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.on("close", () => {
      clearTimeout(timer);
      resolve(stdout);
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve("");
    });
  });
}

function parseBrowse(stdout) {
  const names = [];
  for (const line of stdout.split("\n")) {
    if (!/\bAdd\b/.test(line)) continue;
    const match = line.match(/_akiwisp-bridge\._tcp\.\s+(.+?)\s*$/i);
    if (match?.[1]) names.push(match[1].trim());
  }
  return [...new Set(names)];
}

function parseLookup(stdout) {
  const reach = stdout.match(/can be reached at\s+(\S+?):(\d+)/i);
  if (reach) {
    return {
      host: reach[1].replace(/\.$/, ""),
      port: Number(reach[2]),
    };
  }
  return null;
}

async function resolveInstance(name, timeoutMs = 2_000) {
  const stdout = await runDnsSd(
    ["-L", name, SERVICE_TYPE, "local"],
    timeoutMs
  );
  return parseLookup(stdout);
}

async function browseBonjour(timeoutMs = 2_500) {
  const stdout = await runDnsSd(["-B", SERVICE_TYPE, "local"], timeoutMs);
  const names = parseBrowse(stdout);
  const resolved = [];
  for (const name of names) {
    const endpoint = await resolveInstance(name);
    if (endpoint) resolved.push({ name, ...endpoint });
  }
  return resolved;
}

function isLoopbackHost(host) {
  const h = String(host || "").toLowerCase();
  return (
    h === "127.0.0.1" ||
    h === "localhost" ||
    h === "::1" ||
    h.endsWith(".localhost")
  );
}

/** Health is public — never attach the bridge token (LAN mDNS can be spoofed). */
async function probeHealth(baseUrl, signal) {
  const response = await fetch(`${baseUrl}/health`, {
    method: "GET",
    signal,
  }).catch(() => null);
  if (!response?.ok) return null;
  const data = await response.json().catch(() => ({}));
  return { baseUrl, data };
}

function allowLanDiscovery() {
  return ["1", "true", "yes", "on"].includes(
    String(process.env.AKI_WISP_BRIDGE_ALLOW_LAN || "")
      .trim()
      .toLowerCase()
  );
}

/**
 * Prefer AKI_WISP_BRIDGE_URL, then localhost, then Bonjour.
 * Non-loopback Bonjour requires AKI_WISP_BRIDGE_ALLOW_LAN=1 (cleartext; opt-in only).
 */
export async function discoverBridge({ timeoutMs = 2_500 } = {}) {
  const token = bridgeToken();
  const override = bridgeUrlOverride();

  async function probe(baseUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1_500);
    try {
      return await probeHealth(baseUrl, controller.signal);
    } finally {
      clearTimeout(timer);
    }
  }

  if (override) {
    const hit = await probe(override);
    if (hit) {
      return {
        baseUrl: hit.baseUrl,
        token,
        source: "env",
        modelAvailable: hit.data?.modelAvailable !== false,
        raw: hit.data,
      };
    }
    return null;
  }

  const fallback = `http://127.0.0.1:${DEFAULT_PORT}`;
  const localHit = await probe(fallback);
  if (localHit) {
    return {
      baseUrl: localHit.baseUrl,
      token,
      source: "localhost",
      modelAvailable: localHit.data?.modelAvailable !== false,
      raw: localHit.data,
    };
  }

  const instances = await browseBonjour(timeoutMs);
  const allowLan = allowLanDiscovery();
  const ordered = [
    ...instances.filter((i) => isLoopbackHost(i.host)),
    ...(allowLan ? instances.filter((i) => !isLoopbackHost(i.host)) : []),
  ];

  for (const instance of ordered) {
    const baseUrl = `http://${instance.host}:${instance.port}`;
    const hit = await probe(baseUrl);
    if (hit) {
      return {
        baseUrl: hit.baseUrl,
        token,
        source: "bonjour",
        name: instance.name,
        modelAvailable: hit.data?.modelAvailable !== false,
        raw: hit.data,
      };
    }
  }

  return null;
}

let cache = { at: 0, value: null };
const CACHE_MS = 5_000;

export async function getBridgeEndpoint() {
  const now = Date.now();
  if (cache.value && now - cache.at < CACHE_MS) return cache.value;
  const value = await discoverBridge();
  cache = { at: now, value };
  return value;
}

export function clearBridgeCache() {
  cache = { at: 0, value: null };
}

export async function waitBriefly(ms = 50) {
  await sleep(ms);
}
