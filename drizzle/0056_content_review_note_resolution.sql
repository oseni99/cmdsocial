ALTER TABLE "content_review_notes"
  ADD COLUMN IF NOT EXISTS "resolved_at" timestamp with time zone;

ALTER TABLE "content_review_notes"
  ADD COLUMN IF NOT EXISTS "resolved_by_user_id" integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'content_review_notes_resolved_by_user_id_users_id_fk'
  ) THEN
    ALTER TABLE "content_review_notes"
      ADD CONSTRAINT "content_review_notes_resolved_by_user_id_users_id_fk"
      FOREIGN KEY ("resolved_by_user_id") REFERENCES "users"("id") ON DELETE set null;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "content_review_notes_variant_resolved_idx"
  ON "content_review_notes" ("variant_id", "resolved_at");
