ALTER TYPE "public"."workspace_activity_event_type" ADD VALUE 'workspace_deleted';
--> statement-breakpoint
ALTER TABLE "workspace_activity_events" DROP CONSTRAINT "workspace_activity_events_workspace_id_workspaces_id_fk";
--> statement-breakpoint
ALTER TABLE "workspace_activity_events" ALTER COLUMN "workspace_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "workspace_activity_events" ADD CONSTRAINT "workspace_activity_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE set null ON UPDATE no action;
