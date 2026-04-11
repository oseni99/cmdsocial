CREATE TABLE "worker_heartbeats" (
	"id" serial PRIMARY KEY NOT NULL,
	"worker_id" varchar(120) NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"stopped_at" timestamp with time zone,
	"limit" integer DEFAULT 10 NOT NULL,
	"concurrency" integer DEFAULT 3 NOT NULL,
	"poll_interval_ms" integer DEFAULT 5000 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "worker_heartbeats_worker_id_unique" ON "worker_heartbeats" USING btree ("worker_id");
--> statement-breakpoint
CREATE INDEX "worker_heartbeats_last_seen_idx" ON "worker_heartbeats" USING btree ("last_seen_at");
--> statement-breakpoint
CREATE INDEX "worker_heartbeats_stopped_idx" ON "worker_heartbeats" USING btree ("stopped_at");
