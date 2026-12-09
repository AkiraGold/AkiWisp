import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/** App + Better Auth user (modelName: users). */
export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** Encrypted BYO provider keys + bridge pairing token (AES-GCM). */
export const providerSecrets = pgTable(
  "provider_secrets",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    ciphertext: text("ciphertext").notNull(),
    nonce: text("nonce").notNull(),
    hint: text("hint"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.provider] })]
);

/** User-defined OpenAI-compatible chat endpoints (base URL + key + models). */
export const openaiEndpoints = pgTable("openai_endpoints", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  baseUrl: text("base_url").notNull(),
  models: jsonb("models").notNull().default([]),
  ciphertext: text("ciphertext").notNull(),
  nonce: text("nonce").notNull(),
  hint: text("hint"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const credentials = pgTable("credentials", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  label: text("label").notNull(),
  keyFingerprint: text("key_fingerprint").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const quotaBuckets = pgTable("quota_buckets", {
  id: text("id").primaryKey(),
  credentialId: text("credential_id")
    .notNull()
    .references(() => credentials.id, { onDelete: "cascade" }),
  scope: text("scope").notNull(),
  label: text("label").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const modelGrants = pgTable("model_grants", {
  id: text("id").primaryKey(),
  credentialId: text("credential_id")
    .notNull()
    .references(() => credentials.id, { onDelete: "cascade" }),
  bucketId: text("bucket_id")
    .notNull()
    .references(() => quotaBuckets.id, { onDelete: "cascade" }),
  modelId: text("model_id").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const usageDaily = pgTable(
  "usage_daily",
  {
    bucketId: text("bucket_id")
      .notNull()
      .references(() => quotaBuckets.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    tokens: integer("tokens").notNull().default(0),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    costMicros: bigint("cost_micros", { mode: "number" }).notNull().default(0),
    requests: integer("requests").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.bucketId, table.day] })]
);

export const chats = pgTable("chats", {
  id: bigint("id", { mode: "number" }).primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  title: text("title").notNull(),
  titleLocked: boolean("title_locked").notNull().default(false),
  modelId: text("model_id"),
  summary: text("summary").notNull().default(""),
  omittedCount: integer("omitted_count").notNull().default(0),
  compressedSummary: text("compressed_summary").notNull().default(""),
  compressedThroughId: text("compressed_through_id"),
  lastCompressedAt: timestamp("last_compressed_at", { withTimezone: true }),
  lastCompressedPendingTokens: integer("last_compressed_pending_tokens")
    .notNull()
    .default(0),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const messages = pgTable("messages", {
  id: text("id").primaryKey(),
  chatId: bigint("chat_id", { mode: "number" })
    .notNull()
    .references(() => chats.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  usage: jsonb("usage"),
  parts: jsonb("parts").notNull().default([]),
  stopped: boolean("stopped").notNull().default(false),
  position: integer("position").notNull(),
});

/** Per-user preferences outside provider secrets (nothing sensitive here). */
export const userSettings = pgTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  memoryModelId: text("memory_model_id"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const memoryEntries = pgTable("memory_entries", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  chatId: bigint("chat_id", { mode: "number" }),
  chatTitle: text("chat_title").notNull().default(""),
  role: text("role").notNull(),
  kind: text("kind").notNull(),
  text: text("text").notNull(),
  terms: jsonb("terms").notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
});
