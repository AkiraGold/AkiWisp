// Destructive re-run helper; migration 0006 already wipes `local` once.
import { sql } from "drizzle-orm";
import { closeDb, db } from "./db.js";

const LOCAL = "local";

try {
  await db.execute(sql`
    DELETE FROM messages
    WHERE chat_id IN (SELECT id FROM chats WHERE user_id = ${LOCAL})
  `);
  await db.execute(sql`DELETE FROM memory_entries WHERE user_id = ${LOCAL}`);
  await db.execute(sql`DELETE FROM chats WHERE user_id = ${LOCAL}`);
  await db.execute(sql`DELETE FROM provider_secrets WHERE user_id = ${LOCAL}`);
  await db.execute(sql`
    DELETE FROM usage_daily
    WHERE bucket_id IN (
      SELECT qb.id FROM quota_buckets qb
      INNER JOIN credentials c ON c.id = qb.credential_id
      WHERE c.user_id = ${LOCAL}
    )
  `);
  await db.execute(sql`
    DELETE FROM model_grants
    WHERE credential_id IN (SELECT id FROM credentials WHERE user_id = ${LOCAL})
  `);
  await db.execute(sql`
    DELETE FROM quota_buckets
    WHERE credential_id IN (SELECT id FROM credentials WHERE user_id = ${LOCAL})
  `);
  await db.execute(sql`DELETE FROM credentials WHERE user_id = ${LOCAL}`);
  await db.execute(sql`DELETE FROM passkey WHERE user_id = ${LOCAL}`);
  await db.execute(sql`DELETE FROM session WHERE user_id = ${LOCAL}`);
  await db.execute(sql`DELETE FROM account WHERE user_id = ${LOCAL}`);
  await db.execute(sql`DELETE FROM users WHERE id = ${LOCAL}`);
  console.log("Wiped synthetic local user (if present).");
} finally {
  await closeDb();
}
