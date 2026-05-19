ALTER TABLE "publications"
  ADD COLUMN IF NOT EXISTS "publishing_history_group_id" varchar(36);

CREATE INDEX IF NOT EXISTS "publications_history_group_idx"
  ON "publications" USING btree ("publishing_history_group_id");
