DROP TABLE IF EXISTS "auth_magic_links";
DROP TABLE IF EXISTS "user_sessions";
ALTER TABLE "users" DROP COLUMN IF EXISTS "google_subject";
ALTER TABLE "users" DROP COLUMN IF EXISTS "password_hash";
DROP INDEX IF EXISTS "users_google_subject_unique";
