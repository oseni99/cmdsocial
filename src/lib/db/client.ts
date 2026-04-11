import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { getDatabaseUrl } from "./config";
import * as schema from "./schema";

declare global {
  var __cmdSocialSql: ReturnType<typeof postgres> | undefined;
  var __cmdSocialDb: ReturnType<typeof drizzle<typeof schema>> | undefined;
}

function getSqlClient() {
  if (!globalThis.__cmdSocialSql) {
    globalThis.__cmdSocialSql = postgres(getDatabaseUrl(), {
      prepare: false,
    });
  }

  return globalThis.__cmdSocialSql;
}

export function getDb() {
  if (!globalThis.__cmdSocialDb) {
    globalThis.__cmdSocialDb = drizzle({
      client: getSqlClient(),
      schema,
    });
  }

  return globalThis.__cmdSocialDb;
}
