ALTER TABLE "publication_media"
  ADD COLUMN "media_asset_id" integer;
--> statement-breakpoint
ALTER TABLE "publication_media"
  ADD CONSTRAINT "publication_media_media_asset_id_media_assets_id_fk"
  FOREIGN KEY ("media_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "publication_media_media_asset_idx" ON "publication_media" USING btree ("media_asset_id");
