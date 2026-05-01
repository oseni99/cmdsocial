CREATE TYPE "public"."workspace_accent_token" AS ENUM('spruce', 'ocean', 'cobalt', 'amber', 'coral', 'slate');
--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "accent_token" "workspace_accent_token" DEFAULT 'spruce' NOT NULL;
