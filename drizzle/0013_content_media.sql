CREATE TABLE "content_media" (
	"id" serial PRIMARY KEY NOT NULL,
	"content_item_id" integer NOT NULL,
	"media_asset_id" integer NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_media_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "content_media_media_asset_id_media_assets_id_fk" FOREIGN KEY ("media_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX "content_media_content_item_idx" ON "content_media" USING btree ("content_item_id");
--> statement-breakpoint
CREATE INDEX "content_media_media_asset_idx" ON "content_media" USING btree ("media_asset_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "content_media_content_item_asset_unique" ON "content_media" USING btree ("content_item_id","media_asset_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "content_media_content_item_sort_order_unique" ON "content_media" USING btree ("content_item_id","sort_order");
