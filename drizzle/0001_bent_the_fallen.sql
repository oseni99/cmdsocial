CREATE TYPE "public"."publish_attempt_result" AS ENUM('running', 'success', 'retry_scheduled', 'failed', 'reconnect_needed', 'skipped');--> statement-breakpoint
CREATE TABLE "publish_attempts" (
	"id" serial PRIMARY KEY NOT NULL,
	"publication_id" integer NOT NULL,
	"attempt_number" integer NOT NULL,
	"result" "publish_attempt_result" DEFAULT 'running' NOT NULL,
	"worker_id" varchar(120) NOT NULL,
	"error_code" varchar(100),
	"error_message" text,
	"platform_response" jsonb,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "publications" ADD COLUMN "next_retry_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "publications" ADD COLUMN "last_attempted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "publications" ADD COLUMN "processing_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "publications" ADD COLUMN "processing_worker_id" varchar(120);--> statement-breakpoint
ALTER TABLE "publish_attempts" ADD CONSTRAINT "publish_attempts_publication_id_publications_id_fk" FOREIGN KEY ("publication_id") REFERENCES "public"."publications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "publish_attempts_publication_idx" ON "publish_attempts" USING btree ("publication_id");--> statement-breakpoint
CREATE UNIQUE INDEX "publish_attempts_publication_attempt_unique" ON "publish_attempts" USING btree ("publication_id","attempt_number");--> statement-breakpoint
CREATE INDEX "publications_retry_idx" ON "publications" USING btree ("status","next_retry_at");