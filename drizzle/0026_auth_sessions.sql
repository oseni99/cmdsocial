ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "password_hash" text;

CREATE TABLE IF NOT EXISTS "user_sessions" (
  "id" serial PRIMARY KEY NOT NULL,
  "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
  "token_hash" varchar(64) NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "user_sessions_token_hash_unique"
  ON "user_sessions" USING btree ("token_hash");
CREATE INDEX IF NOT EXISTS "user_sessions_user_idx"
  ON "user_sessions" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "user_sessions_expires_at_idx"
  ON "user_sessions" USING btree ("expires_at");
