CREATE TYPE "media_asset_kind" AS ENUM('image');
--> statement-breakpoint
CREATE TYPE "media_asset_status" AS ENUM('uploaded', 'ready', 'failed');
--> statement-breakpoint
CREATE TABLE "media_assets" (
	"id" serial PRIMARY KEY NOT NULL,
	"workspace_id" integer NOT NULL,
	"kind" "media_asset_kind" DEFAULT 'image' NOT NULL,
	"status" "media_asset_status" DEFAULT 'uploaded' NOT NULL,
	"storage_key" text NOT NULL,
	"original_filename" varchar(255),
	"mime_type" varchar(255) NOT NULL,
	"byte_size" integer,
	"width" integer,
	"height" integer,
	"duration_seconds" integer,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_assets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE TABLE "variant_media" (
	"id" serial PRIMARY KEY NOT NULL,
	"variant_id" integer NOT NULL,
	"media_asset_id" integer NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "variant_media_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "variant_media_media_asset_id_media_assets_id_fk" FOREIGN KEY ("media_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX "media_assets_storage_key_unique" ON "media_assets" USING btree ("storage_key");
--> statement-breakpoint
CREATE INDEX "media_assets_workspace_idx" ON "media_assets" USING btree ("workspace_id");
--> statement-breakpoint
CREATE INDEX "media_assets_status_idx" ON "media_assets" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "variant_media_variant_idx" ON "variant_media" USING btree ("variant_id");
--> statement-breakpoint
CREATE INDEX "variant_media_media_asset_idx" ON "variant_media" USING btree ("media_asset_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "variant_media_variant_asset_unique" ON "variant_media" USING btree ("variant_id","media_asset_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "variant_media_variant_sort_order_unique" ON "variant_media" USING btree ("variant_id","sort_order");
