ALTER TABLE "publications"
ADD COLUMN "scheduled_timezone" varchar(100);
--> statement-breakpoint
UPDATE "publications" AS p
SET "scheduled_timezone" = COALESCE(w."timezone", 'America/Chicago')
FROM "connected_accounts" AS ca
INNER JOIN "workspaces" AS w ON w."id" = ca."workspace_id"
WHERE p."connected_account_id" = ca."id";
--> statement-breakpoint
ALTER TABLE "publications"
ALTER COLUMN "scheduled_timezone" SET DEFAULT 'America/Chicago',
ALTER COLUMN "scheduled_timezone" SET NOT NULL;
