export const defaultDatabaseUrl = "postgres://postgres:postgres@127.0.0.1:5432/cmd_social";

export function getDatabaseUrl() {
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL;
  }

  if (process.env.NODE_ENV !== "production") {
    return defaultDatabaseUrl;
  }

  throw new Error("DATABASE_URL is not set.");
}

export function getDatabaseSetupHint() {
  return "Start Postgres with `pnpm db:up`, then run `pnpm db:setup`.";
}
