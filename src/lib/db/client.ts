import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { getDatabaseUrl } from "./config";
import * as schema from "./schema";

declare global {
  var __cmdSocialSql: ReturnType<typeof postgres> | undefined;
  var __cmdSocialDb: ReturnType<typeof drizzle<typeof schema>> | undefined;
  var __cmdSocialDbUrl: string | undefined;
}

function getSqlClient() {
  const databaseUrl = getDatabaseUrl();

  if (!globalThis.__cmdSocialSql || globalThis.__cmdSocialDbUrl !== databaseUrl) {
    globalThis.__cmdSocialSql = postgres(databaseUrl, {
      prepare: false,
    });
    globalThis.__cmdSocialDbUrl = databaseUrl;
  }

  return globalThis.__cmdSocialSql;
}

export function getDb() {
  const databaseUrl = getDatabaseUrl();

  if (!globalThis.__cmdSocialDb || globalThis.__cmdSocialDbUrl !== databaseUrl) {
    globalThis.__cmdSocialDb = drizzle({
      client: getSqlClient(),
      schema,
    });
  }

  return globalThis.__cmdSocialDb;
}
