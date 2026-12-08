import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { auth, getSessionUserId } from "./auth.js";
import { runWithUserId } from "./authContext.js";
import {
  countChats,
  deleteChat,
  listChatsForUser,
  listMemoryEntries,
  replaceAllChats,
  replaceMemoryEntries,
} from "./chatStore.js";
import {
  bridgeToken,
  clearBridgeCache,
  getBridgeEndpoint,
} from "./bridge/discover.js";
import { handleChatCompletions } from "./completions.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE_BINARY = path.join(
  __dirname,
  "../bridge/.build/release/akiwisp-bridge"
);
import {
  disableProviderGrants,
  ensureAnthropicCredentialAndGrants,
  ensureGroqCredentialAndGrants,
  listEnabledModels,
  listProviderModelOptions,
  setProviderEnabledModels,
} from "./credentials.js";
import { getCurrentDateTime } from "./datetime.js";
import { geocodePlace } from "./geocode.js";
import { ANTHROPIC_PROVIDER } from "./models/anthropicCatalog.js";
import {
  GROQ_PROVIDER,
  getDefaultGroqModelId,
} from "./models/groqCatalog.js";
import { isAllowedWebOrigin } from "./lanOrigin.js";
import {
  apiAccessToken,
  assertLocalApiRequest,
  isLoopbackBind,
  tokensMatch,
} from "./requestGuard.js";
import {
  discoverAnthropicModels,
  discoverOpenAiCompatibleModels,
} from "./modelDiscovery.js";
import {
  createOpenAiEndpoint,
  deleteOpenAiEndpoint,
  listOpenAiEndpoints,
  updateOpenAiEndpoint,
} from "./openaiEndpoints.js";
import {
  getProviderKeyStatus,
  migrateLegacyProviderKeysFile,
  setStoredProviderKeys,
} from "./secretsStore.js";
import { executeToolCall } from "./tools/index.js";
import { getUsageSnapshot } from "./usage.js";

const app = new Hono();
const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || "127.0.0.1";

if (!String(process.env.BETTER_AUTH_SECRET || "").trim()) {
  console.warn(
    "BETTER_AUTH_SECRET is unset — set a long random secret before real use."
  );
}

if (!isLoopbackBind(HOST) && !apiAccessToken()) {
  console.error(
    `Refusing to bind HOST=${HOST} without AKI_WISP_API_TOKEN. Use 127.0.0.1 or set a bearer token.`
  );
  process.exit(1);
}

app.use(
  "*",
  cors({
    origin: (origin) => {
      if (!origin) return true;
      return isAllowedWebOrigin(origin) ? origin : null;
    },
    credentials: true,
    allowHeaders: [
      "Content-Type",
      "Authorization",
      "X-AkiWisp-Api-Token",
      "X-AkiWisp-Bridge-Token",
    ],
    allowMethods: ["GET", "PUT", "POST", "PATCH", "DELETE", "OPTIONS"],
  })
);

app.use("/api/*", async (c, next) => {
  if (c.req.method === "OPTIONS") return next();
  const path = c.req.path;
  const isAuth = path === "/api/auth" || path.startsWith("/api/auth/");
  const isHealth = path === "/api/health";
  const isBridgeTools = path === "/api/bridge/tools";

  const blocked = assertLocalApiRequest(c, {
    requireJson:
      !isAuth && ["POST", "PUT", "PATCH"].includes(c.req.method),
    skipApiToken: isBridgeTools,
  });
  if (blocked) return blocked;

  if (isAuth || isHealth || isBridgeTools) {
    return next();
  }

  const userId = await getSessionUserId(c.req.raw.headers);
  if (!userId) {
    return c.json({ error: { message: "Sign in required" } }, 401);
  }
  c.set("userId", userId);
  return runWithUserId(userId, () => next());
});

app.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw));

app.get("/api/health", (c) =>
  c.json({
    ok: true,
    now: getCurrentDateTime(),
  })
);

app.get("/api/models", async (c) => {
  const models = await listEnabledModels(c.get("userId"));
  return c.json({
    models,
    defaultModelId: getDefaultGroqModelId(),
  });
});

app.get("/api/settings/keys", async (c) => {
  try {
    const keys = await getProviderKeyStatus(c.get("userId"));
    return c.json({ keys });
  } catch (error) {
    return c.json(
      { error: { message: error.message || String(error) } },
      error.code === "SECRETS_KEY_MISSING" || error.code === "SECRETS_KEY_INVALID"
        ? 503
        : 500
    );
  }
});

app.put("/api/settings/keys", async (c) => {
  const userId = c.get("userId");
  const body = await c.req.json().catch(() => ({}));
  const patch = {};
  if (Object.prototype.hasOwnProperty.call(body, "groq")) {
    patch.groq = body.groq;
  }
  if (Object.prototype.hasOwnProperty.call(body, "anthropic")) {
    patch.anthropic = body.anthropic;
  }
  if (!Object.keys(patch).length) {
    return c.json(
      { error: { message: "Provide groq and/or anthropic fields" } },
      400
    );
  }

  let keys;
  try {
    keys = await setStoredProviderKeys(patch, userId);
  } catch (error) {
    return c.json(
      { error: { message: error.message || String(error) } },
      error.code === "SECRETS_KEY_MISSING" || error.code === "SECRETS_KEY_INVALID"
        ? 503
        : 500
    );
  }

  try {
    if (Object.prototype.hasOwnProperty.call(patch, "groq")) {
      if (keys.groq.configured) {
        await ensureGroqCredentialAndGrants(userId, {
          modelIds: Array.isArray(body.modelIds) ? body.modelIds : null,
        });
      } else await disableProviderGrants(GROQ_PROVIDER, userId);
    }
    if (Object.prototype.hasOwnProperty.call(patch, "anthropic")) {
      if (keys.anthropic.configured) {
        await ensureAnthropicCredentialAndGrants(userId, {
          modelIds: Array.isArray(body.modelIds) ? body.modelIds : null,
        });
      } else {
        await disableProviderGrants(ANTHROPIC_PROVIDER, userId);
      }
    }
  } catch (error) {
    console.error("Key grant refresh failed:", error);
  }
  return c.json({ keys });
});

app.post("/api/settings/discover-models", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const kind = String(body.kind || "openai").trim();
  try {
    if (kind === "anthropic") {
      const models = await discoverAnthropicModels(body.apiKey);
      return c.json({ models });
    }
    const baseUrl =
      kind === "groq"
        ? "https://api.groq.com/openai/v1"
        : String(body.baseUrl || "").trim();
    const models = await discoverOpenAiCompatibleModels({
      baseUrl,
      apiKey: body.apiKey,
    });
    return c.json({ models });
  } catch (error) {
    return c.json(
      { error: { message: error.message || String(error) } },
      error.status || 502
    );
  }
});

app.get("/api/settings/provider-models", async (c) => {
  const kind = String(c.req.query("kind") || "").trim();
  const id = String(c.req.query("id") || "").trim();
  try {
    const result = await listProviderModelOptions(
      { kind, id: id || undefined },
      c.get("userId")
    );
    return c.json(result);
  } catch (error) {
    return c.json(
      { error: { message: error.message || String(error) } },
      error.status || 500
    );
  }
});

app.put("/api/settings/provider-models", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const kind = String(body.kind || "").trim();
  const id = String(body.id || "").trim();
  try {
    const result = await setProviderEnabledModels(
      { kind, id: id || undefined },
      body.modelIds,
      c.get("userId")
    );
    return c.json(result);
  } catch (error) {
    return c.json(
      { error: { message: error.message || String(error) } },
      error.status || 500
    );
  }
});

app.get("/api/settings/endpoints", async (c) => {
  try {
    const endpoints = await listOpenAiEndpoints(c.get("userId"));
    return c.json({ endpoints });
  } catch (error) {
    return c.json(
      { error: { message: error.message || String(error) } },
      error.code === "SECRETS_KEY_MISSING" || error.code === "SECRETS_KEY_INVALID"
        ? 503
        : 500
    );
  }
});

app.post("/api/settings/endpoints", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  try {
    const endpoint = await createOpenAiEndpoint(body, c.get("userId"));
    return c.json({ endpoint }, 201);
  } catch (error) {
    return c.json(
      { error: { message: error.message || String(error) } },
      error.status ||
        (error.code === "SECRETS_KEY_MISSING" ||
        error.code === "SECRETS_KEY_INVALID"
          ? 503
          : 500)
    );
  }
});

app.put("/api/settings/endpoints/:id", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  try {
    const endpoint = await updateOpenAiEndpoint(
      c.req.param("id"),
      body,
      c.get("userId")
    );
    return c.json({ endpoint });
  } catch (error) {
    return c.json(
      { error: { message: error.message || String(error) } },
      error.status ||
        (error.code === "SECRETS_KEY_MISSING" ||
        error.code === "SECRETS_KEY_INVALID"
          ? 503
          : 500)
    );
  }
});

app.delete("/api/settings/endpoints/:id", async (c) => {
  try {
    await deleteOpenAiEndpoint(c.req.param("id"), c.get("userId"));
    return c.json({ ok: true });
  } catch (error) {
    return c.json(
      { error: { message: error.message || String(error) } },
      error.status || 500
    );
  }
});

app.get("/api/settings/bridge", async (c) => {
  clearBridgeCache();
  let downloadAvailable = false;
  try {
    await access(BRIDGE_BINARY);
    downloadAvailable = true;
  } catch {
    downloadAvailable = false;
  }
  const endpoint = await getBridgeEndpoint();
  return c.json({
    bridge: {
      running: Boolean(endpoint),
      source: endpoint?.source || null,
      modelAvailable: endpoint?.modelAvailable !== false,
      tokenConfigured: Boolean(bridgeToken()),
      downloadAvailable,
      runCommand: "bun run bridge",
      buildCommand: "bun run bridge:build",
    },
  });
});

app.get("/api/settings/bridge/download", async (c) => {
  try {
    await access(BRIDGE_BINARY);
  } catch {
    return c.json(
      {
        error: {
          message:
            "Bridge binary not built yet. Run `bun run bridge:build` on the host, then download.",
        },
      },
      404
    );
  }
  const bytes = await readFile(BRIDGE_BINARY);
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="akiwisp-bridge"',
      "Content-Length": String(bytes.length),
    },
  });
});

app.get("/api/usage", async (c) => {
  const model = c.req.query("model") || null;
  const usage = await getUsageSnapshot(model);
  return c.json({ usage });
});

app.get("/api/geocode", async (c) => {
  const q = c.req.query("q") || "";
  const result = await geocodePlace(q);
  if (!result.ok) {
    return c.json({ error: { message: result.error || "Geocode failed" } }, 404);
  }
  return c.json(result);
});

app.get("/api/chats", async (c) => {
  const chats = await listChatsForUser(c.get("userId"));
  return c.json({ chats });
});

app.put("/api/chats", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const chats = await replaceAllChats(body.chats || [], c.get("userId"));
  return c.json({ chats });
});

app.delete("/api/chats/:id", async (c) => {
  try {
    await deleteChat(c.req.param("id"), c.get("userId"));
    return c.json({ ok: true });
  } catch (error) {
    return c.json(
      { error: { message: error.message || String(error) } },
      error.status || 500
    );
  }
});

app.get("/api/memory", async (c) => {
  const entries = await listMemoryEntries(c.get("userId"));
  return c.json({ entries });
});

app.put("/api/memory", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const entries = await replaceMemoryEntries(
    body.entries || [],
    c.get("userId")
  );
  return c.json({ entries });
});

app.post("/api/import/local", async (c) => {
  const userId = c.get("userId");
  const existing = await countChats(userId);
  if (existing > 0) {
    const chats = await listChatsForUser(userId);
    const entries = await listMemoryEntries(userId);
    return c.json({ imported: false, reason: "db_not_empty", chats, entries });
  }

  const body = await c.req.json().catch(() => ({}));
  const chats = await replaceAllChats(body.chats || [], userId);
  const entries = await replaceMemoryEntries(body.entries || [], userId);
  return c.json({ imported: true, chats, entries });
});

function compactBridgeToolResult(name, result) {
  if (!result || typeof result !== "object") return result;
  // search_places returns `results`; normalize to `places` for the model/UI skill.
  const placeList = Array.isArray(result.places)
    ? result.places
    : Array.isArray(result.results)
      ? result.results
      : null;
  if (name === "search_places" && placeList) {
    return {
      ok: result.ok,
      query: result.query,
      count: placeList.length,
      places: placeList.slice(0, 10).map((place) => {
        const next = {};
        for (const key of [
          "name",
          "address",
          "lat",
          "lng",
          "phone",
          "website",
          "openingHours",
          "category",
          "cuisine",
          "imageUrl",
        ]) {
          if (place?.[key] != null && place[key] !== "") next[key] = place[key];
        }
        return next;
      }),
    };
  }
  if (name === "web_search" && Array.isArray(result.results)) {
    return {
      ...result,
      results: result.results.slice(0, 5).map((item) => ({
        title: item?.title,
        url: item?.url,
        snippet: String(item?.snippet || "").slice(0, 180),
      })),
    };
  }
  if (typeof result.text === "string" && result.text.length > 2_000) {
    return { ...result, text: `${result.text.slice(0, 2_000)}…` };
  }
  return result;
}

app.post("/api/bridge/tools", async (c) => {
  const expected = bridgeToken();
  const provided =
    c.req.header("x-akiwisp-bridge-token") ||
    String(c.req.header("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!expected || !tokensMatch(provided, expected)) {
    return c.json({ error: { message: "Unauthorized" } }, 401);
  }

  const body = await c.req.json().catch(() => ({}));
  const name = String(body.name || "").trim();
  if (!name) {
    return c.json({ error: { message: "name required" } }, 400);
  }
  const args =
    body.arguments && typeof body.arguments === "object" ? body.arguments : {};
  const result = await executeToolCall({
    id: "bridge",
    type: "function",
    function: {
      name,
      arguments: JSON.stringify(args),
    },
  });
  return c.json(compactBridgeToolResult(name, result));
});

app.post("/api/chat/completions", (c) => handleChatCompletions(c));

try {
  await migrateLegacyProviderKeysFile();
} catch (error) {
  if (
    error?.code === "SECRETS_KEY_MISSING" ||
    error?.code === "SECRETS_KEY_INVALID"
  ) {
    console.warn(
      `${error.message} Provider keys stay unavailable until it is set.`
    );
  } else {
    console.error("Provider key migration on boot failed:", error);
  }
}

export default {
  port: PORT,
  hostname: HOST,
  idleTimeout: 255,
  fetch: app.fetch,
};

console.log(`API listening on http://${HOST}:${PORT}`);
