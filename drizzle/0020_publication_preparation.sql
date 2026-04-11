ALTER TABLE "public"."publications"
ADD COLUMN "publication_preparation" jsonb,
ADD COLUMN "prepared_at" timestamp with time zone;
