CREATE TABLE "variant_preferred_accounts" (
  "id" serial PRIMARY KEY NOT NULL,
  "variant_id" integer NOT NULL,
  "connected_account_id" integer NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "variant_preferred_accounts"
ADD CONSTRAINT "variant_preferred_accounts_variant_id_variants_id_fk"
FOREIGN KEY ("variant_id")
REFERENCES "public"."variants"("id")
ON DELETE cascade
ON UPDATE no action;

ALTER TABLE "variant_preferred_accounts"
ADD CONSTRAINT "variant_preferred_accounts_connected_account_id_connected_accounts_id_fk"
FOREIGN KEY ("connected_account_id")
REFERENCES "public"."connected_accounts"("id")
ON DELETE cascade
ON UPDATE no action;

CREATE INDEX "variant_preferred_accounts_variant_idx"
ON "variant_preferred_accounts" USING btree ("variant_id");

CREATE INDEX "variant_preferred_accounts_connected_account_idx"
ON "variant_preferred_accounts" USING btree ("connected_account_id");

CREATE UNIQUE INDEX "variant_preferred_accounts_variant_account_unique"
ON "variant_preferred_accounts" USING btree ("variant_id", "connected_account_id");

INSERT INTO "variant_preferred_accounts" ("variant_id", "connected_account_id")
SELECT "id", "preferred_connected_account_id"
FROM "variants"
WHERE "preferred_connected_account_id" IS NOT NULL;
