CREATE TYPE "workspace_membership_role" AS ENUM ('owner', 'member');

CREATE TABLE "workspace_memberships" (
  "id" serial PRIMARY KEY NOT NULL,
  "workspace_id" integer NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "user_id" integer NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
  "role" "workspace_membership_role" DEFAULT 'member' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX "workspace_memberships_workspace_idx"
  ON "workspace_memberships" USING btree ("workspace_id");
CREATE INDEX "workspace_memberships_user_idx"
  ON "workspace_memberships" USING btree ("user_id");
CREATE UNIQUE INDEX "workspace_memberships_user_workspace_unique"
  ON "workspace_memberships" USING btree ("workspace_id", "user_id");

INSERT INTO "workspace_memberships" ("workspace_id", "user_id", "role")
SELECT "id", "user_id", 'owner'::"workspace_membership_role"
FROM "workspaces"
ON CONFLICT ("workspace_id", "user_id") DO NOTHING;
