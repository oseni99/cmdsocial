ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "google_subject" varchar(255);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "email_verified_at" timestamp with time zone;

CREATE UNIQUE INDEX IF NOT EXISTS "users_google_subject_unique" ON "users" USING btree ("google_subject");
