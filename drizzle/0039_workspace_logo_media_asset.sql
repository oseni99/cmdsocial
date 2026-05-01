ALTER TABLE "workspaces" ADD COLUMN "logo_media_asset_id" integer;
--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_logo_media_asset_id_media_assets_id_fk" FOREIGN KEY ("logo_media_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "workspaces_logo_media_asset_idx" ON "workspaces" USING btree ("logo_media_asset_id");
