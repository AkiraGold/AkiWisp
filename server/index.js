import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  countChats,
  deleteChat,
  listChatsForLocalUser,
  listMemoryEntries,
  replaceAllChats,
  replaceMemoryEntries,
} from "./chatStore.js";
import { bridgeToken } from "./bridge/discover.js";
import { handleChatCompletions } from "./completions.js";
import { listEnabledModels } from "./credentials.js";
import { getCurrentDateTime } from "./datetime.js";
import { geocodePlace } from "./geocode.js";
import { getDefaultGroqModelId } from "./models/groqCatalog.js";
import { assertLocalApiRequest } from "./requestGuard.js";
import { executeToolCall } from "./tools/index.js";
import { getUsageSnapshot } from "./usage.js";
import { LOCAL_USER_ID } from "./user.js";

const app = new Hono();
const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || "127.0.0.1";

app.use(
  "*",
  cors({
    origin: [
      "http://localhost:5173",
      "http://localhost:5174",
      "http://127.0.0.1:5173",
      "http://127.0.0.1:5174",
    ],
    allowHeaders: ["Content-Type"],
    allowMethods: ["GET", "PUT", "POST", "PATCH", "DELETE", "OPTIONS"],
  })
);

app.use("/api/*", async (c, next) => {
  if (c.req.method === "OPTIONS") return next();
  const blocked = assertLocalApiRequest(c, {
    requireJson: ["POST", "PUT", "PATCH"].includes(c.req.method),
  });
  if (blocked) return blocked;
  return next();
});

app.get("/api/health", (c) =>
  c.json({
    ok: true,
    userId: LOCAL_USER_ID,
    now: getCurrentDateTime(),
  })
);

app.get("/api/models", async (c) => {
  const models = await listEnabledModels();
  return c.json({
    models,
    defaultModelId: getDefaultGroqModelId(),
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
  const chats = await listChatsForLocalUser();
  return c.json({ chats });
});

app.put("/api/chats", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const chats = await replaceAllChats(body.chats || []);
  return c.json({ chats });
});

app.delete("/api/chats/:id", async (c) => {
  await deleteChat(c.req.param("id"));
  return c.json({ ok: true });
});

app.get("/api/memory", async (c) => {
  const entries = await listMemoryEntries();
  return c.json({ entries });
});

app.put("/api/memory", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const entries = await replaceMemoryEntries(body.entries || []);
  return c.json({ entries });
});

app.post("/api/import/local", async (c) => {
  const existing = await countChats();
  if (existing > 0) {
    const chats = await listChatsForLocalUser();
    const entries = await listMemoryEntries();
    return c.json({ imported: false, reason: "db_not_empty", chats, entries });
  }

  const body = await c.req.json().catch(() => ({}));
  const chats = await replaceAllChats(body.chats || []);
  const entries = await replaceMemoryEntries(body.entries || []);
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
  if (!expected || provided !== expected) {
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

export default {
  port: PORT,
  hostname: HOST,
  idleTimeout: 255,
  fetch: app.fetch,
};

console.log(`API listening on http://${HOST}:${PORT}`);
