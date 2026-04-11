CREATE TYPE "public"."variant_media_mode" AS ENUM('inherit', 'none');
--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "media_mode" "variant_media_mode" DEFAULT 'inherit' NOT NULL;
