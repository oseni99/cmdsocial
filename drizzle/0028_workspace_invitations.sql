ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "active_workspace_id" integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type
    WHERE typname = 'workspace_invitation_status'
  ) THEN
    CREATE TYPE "workspace_invitation_status" AS ENUM ('pending', 'accepted', 'revoked', 'expired');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "workspace_invitations" (
  "id" serial PRIMARY KEY NOT NULL,
  "workspace_id" integer NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "invited_by_user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
  "invited_email" varchar(255) NOT NULL,
  "role" "workspace_membership_role" DEFAULT 'member' NOT NULL,
  "token_hash" varchar(64) NOT NULL,
  "status" "workspace_invitation_status" DEFAULT 'pending' NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "accepted_at" timestamp with time zone,
  "revoked_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "workspace_invitations_workspace_idx" ON "workspace_invitations" USING btree ("workspace_id");
CREATE INDEX IF NOT EXISTS "workspace_invitations_invited_email_idx" ON "workspace_invitations" USING btree ("invited_email");
CREATE INDEX IF NOT EXISTS "workspace_invitations_status_idx" ON "workspace_invitations" USING btree ("status");
CREATE UNIQUE INDEX IF NOT EXISTS "workspace_invitations_token_hash_unique" ON "workspace_invitations" USING btree ("token_hash");

UPDATE "users"
SET "active_workspace_id" = "workspaces"."id"
FROM "workspaces"
WHERE "workspaces"."user_id" = "users"."id"
  AND "workspaces"."is_default" = true
  AND "users"."active_workspace_id" IS NULL;
