CREATE TYPE "public"."workspace_activity_event_type" AS ENUM('invitation_created', 'invitation_accepted', 'invitation_revoked', 'member_role_changed', 'member_removed', 'workspace_left', 'ownership_transferred');
--> statement-breakpoint
CREATE TABLE "workspace_activity_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"workspace_id" integer NOT NULL,
	"event_type" "workspace_activity_event_type" NOT NULL,
	"actor_user_id" integer,
	"subject_user_id" integer,
	"invitation_id" integer,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspace_activity_events" ADD CONSTRAINT "workspace_activity_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workspace_activity_events" ADD CONSTRAINT "workspace_activity_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workspace_activity_events" ADD CONSTRAINT "workspace_activity_events_subject_user_id_users_id_fk" FOREIGN KEY ("subject_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workspace_activity_events" ADD CONSTRAINT "workspace_activity_events_invitation_id_workspace_invitations_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "public"."workspace_invitations"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "workspace_activity_events_workspace_idx" ON "workspace_activity_events" USING btree ("workspace_id");
--> statement-breakpoint
CREATE INDEX "workspace_activity_events_event_type_idx" ON "workspace_activity_events" USING btree ("event_type");
--> statement-breakpoint
CREATE INDEX "workspace_activity_events_created_at_idx" ON "workspace_activity_events" USING btree ("created_at");
