import { eq, sql } from "drizzle-orm";
import {
  ensureGroqCredentialAndGrants,
  migrateLegacyApiUsageIfPresent,
} from "./credentials.js";
import { closeDb, db } from "./db.js";
import { users } from "./schema.js";
import { LOCAL_USER } from "./user.js";

try {
  const existing = await db
    .select()
    .from(users)
    .where(eq(users.id, LOCAL_USER.id))
    .limit(1);

  if (existing.length) {
    console.log(`User ${LOCAL_USER.id} already exists`);
  } else {
    await db.insert(users).values(LOCAL_USER);
    console.log(`Seeded user ${LOCAL_USER.id}`);
  }

  await migrateLegacyApiUsageIfPresent();
  await ensureGroqCredentialAndGrants();
  console.log("Groq credential + model grants upserted");

  await db.execute(sql`drop table if exists api_usage`);
} finally {
  await closeDb();
}
