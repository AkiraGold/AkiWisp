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
import { handleChatCompletions } from "./completions.js";
import { listEnabledModels } from "./credentials.js";
import { getCurrentDateTime } from "./datetime.js";
import { geocodePlace } from "./geocode.js";
import { getDefaultGroqModelId } from "./models/groqCatalog.js";
import { assertLocalApiRequest } from "./requestGuard.js";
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

app.post("/api/chat/completions", (c) => handleChatCompletions(c));

export default {
  port: PORT,
  hostname: HOST,
  idleTimeout: 255,
  fetch: app.fetch,
};

console.log(`API listening on http://${HOST}:${PORT}`);
