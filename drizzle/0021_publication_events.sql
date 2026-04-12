CREATE TYPE "public"."publication_event_actor_type" AS ENUM('user', 'worker', 'system');--> statement-breakpoint
CREATE TABLE "publication_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"publication_id" integer NOT NULL,
	"from_status" "publication_status",
	"to_status" "publication_status" NOT NULL,
	"reason_code" varchar(100) NOT NULL,
	"reason_message" text,
	"actor_type" "publication_event_actor_type" DEFAULT 'system' NOT NULL,
	"actor_id" varchar(120),
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "publication_events" ADD CONSTRAINT "publication_events_publication_id_publications_id_fk" FOREIGN KEY ("publication_id") REFERENCES "public"."publications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "publication_events_publication_idx" ON "publication_events" USING btree ("publication_id");--> statement-breakpoint
CREATE INDEX "publication_events_created_at_idx" ON "publication_events" USING btree ("created_at");
