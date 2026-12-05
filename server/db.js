import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";

const DATABASE_URL =
  process.env.DATABASE_URL ||
  "postgres://postgres:postgres@localhost:5433/akiwisp";

export const client = postgres(DATABASE_URL, { max: 10 });
export const db = drizzle(client, { schema });
export { DATABASE_URL };

export async function closeDb() {
  await client.end({ timeout: 5 });
}
