import { spawn } from "node:child_process";
import { currentUserId } from "../authContext.js";
import { getBridgeToken } from "../secretsStore.js";

const SERVICE_TYPE = "_akiwisp-bridge._tcp";
const DEFAULT_PORT = 8791;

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

// Health is public; never send the bridge token (mDNS can be spoofed).
async function probeHealth(baseUrl, signal) {
  const response = await fetch(`${baseUrl}/health`, {
    method: "GET",
    signal,
  }).catch(() => null);
  if (!response?.ok) return null;
  const data = await response.json().catch(() => ({}));
  return { baseUrl, data };
}

/** Localhost, then loopback Bonjour. Token is the user's Connections pairing. */
export async function discoverBridge({ timeoutMs = 2_500, token = null } = {}) {
  async function probe(baseUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1_500);
    try {
      return await probeHealth(baseUrl, controller.signal);
    } finally {
      clearTimeout(timer);
    }
  }

  function hitResult(hit, source, extra = {}) {
    return {
      baseUrl: hit.baseUrl,
      token: token || null,
      source,
      version: hit.data?.version || null,
      modelAvailable: hit.data?.modelAvailable !== false,
      raw: hit.data,
      ...extra,
    };
  }

  const fallback = `http://127.0.0.1:${DEFAULT_PORT}`;
  const localHit = await probe(fallback);
  if (localHit) return hitResult(localHit, "localhost");

  const instances = await browseBonjour(timeoutMs);
  for (const instance of instances.filter((i) => isLoopbackHost(i.host))) {
    const baseUrl = `http://${instance.host}:${instance.port}`;
    const hit = await probe(baseUrl);
    if (hit) {
      return hitResult(hit, "bonjour", { name: instance.name });
    }
  }

  return null;
}

let cache = { at: 0, value: null, userId: null, token: null };
const CACHE_MS = 5_000;

export async function getBridgeEndpoint(userId = currentUserId()) {
  const token = await getBridgeToken(userId);
  const now = Date.now();
  if (
    cache.value &&
    cache.userId === userId &&
    cache.token === token &&
    now - cache.at < CACHE_MS
  ) {
    return cache.value;
  }
  const value = await discoverBridge({ token });
  cache = { at: now, value, userId, token };
  return value;
}

export function clearBridgeCache() {
  cache = { at: 0, value: null, userId: null, token: null };
}

export async function waitBriefly(ms = 50) {
  await sleep(ms);
}
