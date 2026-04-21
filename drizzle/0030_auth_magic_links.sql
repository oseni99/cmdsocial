CREATE TABLE IF NOT EXISTS "auth_magic_links" (
  "id" serial PRIMARY KEY NOT NULL,
  "email" varchar(255) NOT NULL,
  "token_hash" varchar(64) NOT NULL,
  "redirect_to" varchar(1024) DEFAULT '/content' NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "used_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "auth_magic_links_email_idx" ON "auth_magic_links" USING btree ("email");
CREATE INDEX IF NOT EXISTS "auth_magic_links_expires_at_idx" ON "auth_magic_links" USING btree ("expires_at");
CREATE UNIQUE INDEX IF NOT EXISTS "auth_magic_links_token_hash_unique" ON "auth_magic_links" USING btree ("token_hash");
