import { defineConfig } from "drizzle-kit";

const defaultDatabaseUrl = "postgres://postgres:postgres@127.0.0.1:5432/cmd_social";

export default defineConfig({
  out: "./drizzle",
  schema: "./src/lib/db/schema.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? defaultDatabaseUrl,
  },
});
