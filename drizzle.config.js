import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./server/schema.js",
  out: "./server/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url:
      process.env.DATABASE_URL ||
      "postgres://postgres:postgres@localhost:5433/akiwisp",
  },
});
