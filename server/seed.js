import { eq, sql } from "drizzle-orm";
import { runWithUserId } from "./authContext.js";
import {
  ensureGroqCredentialAndGrants,
  migrateLegacyApiUsageIfPresent,
} from "./credentials.js";
import { closeDb, db } from "./db.js";
import { users } from "./schema.js";
import { migrateLegacyProviderKeysFile } from "./secretsStore.js";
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

  await runWithUserId(LOCAL_USER.id, async () => {
    try {
      await migrateLegacyProviderKeysFile();
    } catch (error) {
      console.log(
        `Skipping legacy key migration: ${error?.message || error}`
      );
    }

    await migrateLegacyApiUsageIfPresent(LOCAL_USER.id);
    try {
      await ensureGroqCredentialAndGrants(LOCAL_USER.id);
      console.log("Groq credential + model grants upserted");
    } catch (error) {
      console.log(`Skipping Groq grants: ${error?.message || error}`);
    }
  });

  await db.execute(sql`drop table if exists api_usage`);
} finally {
  await closeDb();
}
