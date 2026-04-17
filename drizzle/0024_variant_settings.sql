ALTER TABLE "variants"
ADD COLUMN "settings" jsonb DEFAULT '{}'::jsonb NOT NULL;
