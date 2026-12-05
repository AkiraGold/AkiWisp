import { migrate } from "drizzle-orm/postgres-js/migrator";
import { closeDb, db } from "./db.js";

try {
  await migrate(db, { migrationsFolder: "./server/migrations" });
  console.log("Migrations applied");
} finally {
  await closeDb();
}
