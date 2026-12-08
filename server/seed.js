import { sql } from "drizzle-orm";
import { closeDb, db } from "./db.js";

try {
  // Accounts are created via passkey / magic link — no synthetic local user.
  console.log("Seed: no default user (sign in via /api/auth)");
  await db.execute(sql`drop table if exists api_usage`);
} finally {
  await closeDb();
}
