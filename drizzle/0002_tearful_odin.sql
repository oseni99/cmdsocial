CREATE TYPE "public"."connected_account_platform" AS ENUM('linkedin', 'x', 'instagram', 'facebook');--> statement-breakpoint
CREATE TYPE "public"."connected_account_status" AS ENUM('active', 'reconnect_needed', 'disconnected', 'error');--> statement-breakpoint
CREATE TYPE "public"."connected_account_type" AS ENUM('x_account', 'linkedin_member', 'linkedin_organization', 'instagram_business', 'facebook_page');--> statement-breakpoint
CREATE TYPE "public"."provider" AS ENUM('x', 'linkedin', 'meta');--> statement-breakpoint
ALTER TYPE "public"."connection_status" RENAME TO "authorization_status";--> statement-breakpoint
CREATE TABLE "connected_accounts" (
	"id" serial PRIMARY KEY NOT NULL,
	"workspace_id" integer NOT NULL,
	"provider_authorization_id" integer NOT NULL,
	"platform" "connected_account_platform" NOT NULL,
	"account_type" "connected_account_type" NOT NULL,
	"platform_account_id" varchar(255) NOT NULL,
	"platform_handle" varchar(255),
	"platform_display_name" varchar(255),
	"user_label" varchar(255) NOT NULL,
	"status" "connected_account_status" DEFAULT 'active' NOT NULL,
	"last_validated_at" timestamp with time zone,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_authorizations" (
	"id" serial PRIMARY KEY NOT NULL,
	"workspace_id" integer NOT NULL,
	"provider" "provider" NOT NULL,
	"provider_user_id" varchar(255) NOT NULL,
	"provider_user_name" varchar(255),
	"provider_user_email" varchar(255),
	"access_token" text,
	"refresh_token" text,
	"token_expires_at" timestamp with time zone,
	"scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" "authorization_status" DEFAULT 'active' NOT NULL,
	"last_validated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "publications" RENAME COLUMN "social_connection_id" TO "connected_account_id";--> statement-breakpoint
ALTER TABLE "publications" DROP CONSTRAINT "publications_social_connection_id_social_connections_id_fk";
--> statement-breakpoint
DROP INDEX "publications_connection_idx";--> statement-breakpoint
INSERT INTO "provider_authorizations" (
	"id",
	"workspace_id",
	"provider",
	"provider_user_id",
	"provider_user_name",
	"access_token",
	"refresh_token",
	"token_expires_at",
	"scopes",
	"status",
	"last_validated_at",
	"created_at",
	"updated_at"
)
SELECT
	"id",
	"workspace_id",
	CASE
		WHEN "platform"::text = 'instagram' THEN 'meta'
		ELSE "platform"::text
	END::"provider",
	"platform_account_id",
	"account_label",
	"access_token",
	"refresh_token",
	"token_expires_at",
	'[]'::jsonb,
	"status",
	"last_validated_at",
	"created_at",
	"updated_at"
FROM "social_connections";--> statement-breakpoint
INSERT INTO "connected_accounts" (
	"id",
	"workspace_id",
	"provider_authorization_id",
	"platform",
	"account_type",
	"platform_account_id",
	"platform_display_name",
	"user_label",
	"status",
	"last_validated_at",
	"metadata",
	"created_at",
	"updated_at"
)
SELECT
	"id",
	"workspace_id",
	"id",
	"platform"::text::"connected_account_platform",
	CASE
		WHEN "platform"::text = 'x' THEN 'x_account'
		WHEN "platform"::text = 'linkedin' THEN 'linkedin_member'
		WHEN "platform"::text = 'instagram' THEN 'instagram_business'
		ELSE 'facebook_page'
	END::"connected_account_type",
	"platform_account_id",
	"account_label",
	"account_label",
	CASE
		WHEN "status"::text = 'active' THEN 'active'
		WHEN "status"::text = 'error' THEN 'error'
		ELSE 'reconnect_needed'
	END::"connected_account_status",
	"last_validated_at",
	'{}'::jsonb,
	"created_at",
	"updated_at"
FROM "social_connections";--> statement-breakpoint
SELECT setval(
	pg_get_serial_sequence('"provider_authorizations"', 'id'),
	coalesce((SELECT max("id") FROM "provider_authorizations"), 1),
	true
);--> statement-breakpoint
SELECT setval(
	pg_get_serial_sequence('"connected_accounts"', 'id'),
	coalesce((SELECT max("id") FROM "connected_accounts"), 1),
	true
);--> statement-breakpoint
ALTER TABLE "connected_accounts" ADD CONSTRAINT "connected_accounts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connected_accounts" ADD CONSTRAINT "connected_accounts_provider_authorization_id_provider_authorizations_id_fk" FOREIGN KEY ("provider_authorization_id") REFERENCES "public"."provider_authorizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_authorizations" ADD CONSTRAINT "provider_authorizations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connected_accounts_workspace_idx" ON "connected_accounts" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "connected_accounts_platform_idx" ON "connected_accounts" USING btree ("platform");--> statement-breakpoint
CREATE INDEX "connected_accounts_status_idx" ON "connected_accounts" USING btree ("status");--> statement-breakpoint
CREATE INDEX "connected_accounts_provider_authorization_idx" ON "connected_accounts" USING btree ("provider_authorization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "connected_accounts_platform_account_unique" ON "connected_accounts" USING btree ("workspace_id","platform","platform_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "connected_accounts_user_label_unique" ON "connected_accounts" USING btree ("workspace_id","user_label");--> statement-breakpoint
CREATE INDEX "provider_authorizations_workspace_idx" ON "provider_authorizations" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "provider_authorizations_provider_idx" ON "provider_authorizations" USING btree ("provider");--> statement-breakpoint
CREATE INDEX "provider_authorizations_status_idx" ON "provider_authorizations" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "provider_authorizations_provider_user_unique" ON "provider_authorizations" USING btree ("workspace_id","provider","provider_user_id");--> statement-breakpoint
ALTER TABLE "publications" ADD CONSTRAINT "publications_connected_account_id_connected_accounts_id_fk" FOREIGN KEY ("connected_account_id") REFERENCES "public"."connected_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "publications_connected_account_idx" ON "publications" USING btree ("connected_account_id");--> statement-breakpoint
ALTER TABLE "social_connections" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "social_connections" CASCADE;
