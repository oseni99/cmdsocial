ALTER TABLE "workspace_invitations"
ADD COLUMN IF NOT EXISTS "raw_token" varchar(255);
