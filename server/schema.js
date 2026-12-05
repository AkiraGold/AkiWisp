import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const chats = pgTable("chats", {
  id: bigint("id", { mode: "number" }).primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  title: text("title").notNull(),
  titleLocked: boolean("title_locked").notNull().default(false),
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
  stopped: boolean("stopped").notNull().default(false),
  position: integer("position").notNull(),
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

export const apiUsage = pgTable("api_usage", {
  keyFingerprint: text("key_fingerprint").primaryKey(),
  day: text("day").notNull(),
  tokens: integer("tokens").notNull().default(0),
  requests: integer("requests").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});
