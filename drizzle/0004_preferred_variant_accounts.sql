ALTER TABLE "variants"
ADD COLUMN "preferred_connected_account_id" integer;

ALTER TABLE "variants"
ADD CONSTRAINT "variants_preferred_connected_account_id_connected_accounts_id_fk"
FOREIGN KEY ("preferred_connected_account_id")
REFERENCES "public"."connected_accounts"("id")
ON DELETE set null
ON UPDATE no action;

CREATE INDEX "variants_preferred_connected_account_idx"
ON "variants" USING btree ("preferred_connected_account_id");
