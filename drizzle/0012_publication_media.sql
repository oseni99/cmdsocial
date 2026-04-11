CREATE TABLE "publication_media" (
	"id" serial PRIMARY KEY NOT NULL,
	"publication_id" integer NOT NULL,
	"kind" "media_asset_kind" DEFAULT 'image' NOT NULL,
	"storage_key" text NOT NULL,
	"original_filename" varchar(255),
	"mime_type" varchar(255) NOT NULL,
	"byte_size" integer,
	"width" integer,
	"height" integer,
	"duration_seconds" integer,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "publication_media_publication_id_publications_id_fk" FOREIGN KEY ("publication_id") REFERENCES "public"."publications"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX "publication_media_publication_idx" ON "publication_media" USING btree ("publication_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "publication_media_publication_sort_order_unique" ON "publication_media" USING btree ("publication_id","sort_order");
