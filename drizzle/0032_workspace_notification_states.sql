CREATE TABLE "workspace_notification_states" (
	"id" serial PRIMARY KEY NOT NULL,
	"workspace_id" integer NOT NULL,
	"notification_key" varchar(255) NOT NULL,
	"notification_kind" varchar(100) NOT NULL,
	"read_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspace_notification_states" ADD CONSTRAINT "workspace_notification_states_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "workspace_notification_states_workspace_idx" ON "workspace_notification_states" USING btree ("workspace_id");
--> statement-breakpoint
CREATE INDEX "workspace_notification_states_kind_idx" ON "workspace_notification_states" USING btree ("notification_kind");
--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_notification_states_workspace_key_unique" ON "workspace_notification_states" USING btree ("workspace_id","notification_key");
