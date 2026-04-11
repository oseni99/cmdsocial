CREATE TYPE "public"."content_stage" AS ENUM('idea', 'draft', 'ready');--> statement-breakpoint
CREATE TABLE "content_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"workspace_id" integer NOT NULL,
	"title" varchar(255),
	"body" text NOT NULL,
	"stage" "content_stage" DEFAULT 'idea' NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"notes" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "content_items" ADD CONSTRAINT "content_items_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_items_workspace_idx" ON "content_items" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "content_items_stage_idx" ON "content_items" USING btree ("stage");--> statement-breakpoint

INSERT INTO "content_items" (
	"id",
	"workspace_id",
	"title",
	"body",
	"stage",
	"tags",
	"notes",
	"archived_at",
	"created_at",
	"updated_at"
)
SELECT
	"master_drafts"."id",
	"master_drafts"."workspace_id",
	"master_drafts"."title",
	"master_drafts"."body",
	CASE
		WHEN "master_drafts"."status" = 'ready' THEN 'ready'::"content_stage"
		ELSE 'draft'::"content_stage"
	END,
	'[]'::jsonb,
	NULL,
	CASE
		WHEN "master_drafts"."status" = 'archived' THEN "master_drafts"."updated_at"
		ELSE NULL
	END,
	"master_drafts"."created_at",
	"master_drafts"."updated_at"
FROM "master_drafts";--> statement-breakpoint

SELECT setval(
	pg_get_serial_sequence('content_items', 'id'),
	coalesce((SELECT max("id") FROM "content_items"), 1),
	true
);--> statement-breakpoint

INSERT INTO "content_items" (
	"workspace_id",
	"title",
	"body",
	"stage",
	"tags",
	"notes",
	"archived_at",
	"created_at",
	"updated_at"
)
SELECT
	"ideas"."workspace_id",
	"ideas"."title",
	"ideas"."body",
	CASE
		WHEN "ideas"."status" = 'converted' THEN 'draft'::"content_stage"
		ELSE 'idea'::"content_stage"
	END,
	"ideas"."tags",
	NULL,
	CASE
		WHEN "ideas"."status" = 'archived' THEN "ideas"."archived_at"
		ELSE NULL
	END,
	"ideas"."created_at",
	"ideas"."updated_at"
FROM "ideas"
LEFT JOIN "master_drafts" ON "master_drafts"."source_idea_id" = "ideas"."id"
WHERE "master_drafts"."id" IS NULL;--> statement-breakpoint

SELECT setval(
	pg_get_serial_sequence('content_items', 'id'),
	coalesce((SELECT max("id") FROM "content_items"), 1),
	true
);--> statement-breakpoint

ALTER TABLE "variants" ADD COLUMN "content_item_id" integer;--> statement-breakpoint
UPDATE "variants"
SET "content_item_id" = "master_draft_id";--> statement-breakpoint
ALTER TABLE "variants" ALTER COLUMN "content_item_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variants_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "variants_content_item_idx" ON "variants" USING btree ("content_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "variants_content_item_platform_unique" ON "variants" USING btree ("content_item_id","platform");--> statement-breakpoint

ALTER TABLE "variants" DROP CONSTRAINT "variants_master_draft_id_master_drafts_id_fk";--> statement-breakpoint
DROP INDEX "variants_master_draft_idx";--> statement-breakpoint
DROP INDEX "variants_master_draft_platform_unique";--> statement-breakpoint
ALTER TABLE "variants" DROP COLUMN "master_draft_id";--> statement-breakpoint

DROP TABLE "master_drafts";--> statement-breakpoint
DROP TABLE "ideas";--> statement-breakpoint
DROP TYPE "public"."master_draft_status";--> statement-breakpoint
DROP TYPE "public"."idea_status";--> statement-breakpoint
