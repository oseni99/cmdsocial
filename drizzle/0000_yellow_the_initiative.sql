CREATE TYPE "public"."connection_status" AS ENUM('active', 'expired', 'revoked', 'error');--> statement-breakpoint
CREATE TYPE "public"."master_draft_status" AS ENUM('draft', 'ready', 'archived');--> statement-breakpoint
CREATE TYPE "public"."idea_status" AS ENUM('active', 'archived', 'converted');--> statement-breakpoint
CREATE TYPE "public"."platform" AS ENUM('linkedin', 'x', 'instagram');--> statement-breakpoint
CREATE TYPE "public"."publication_status" AS ENUM('scheduled', 'publishing', 'published', 'failed', 'reconnect_needed', 'canceled');--> statement-breakpoint
CREATE TYPE "public"."variant_status" AS ENUM('draft', 'ready', 'invalid');--> statement-breakpoint
CREATE TABLE "ideas" (
	"id" serial PRIMARY KEY NOT NULL,
	"workspace_id" integer NOT NULL,
	"title" varchar(255),
	"body" text NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" "idea_status" DEFAULT 'active' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "master_drafts" (
	"id" serial PRIMARY KEY NOT NULL,
	"workspace_id" integer NOT NULL,
	"source_idea_id" integer,
	"title" varchar(255),
	"body" text NOT NULL,
	"status" "master_draft_status" DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "publications" (
	"id" serial PRIMARY KEY NOT NULL,
	"variant_id" integer NOT NULL,
	"social_connection_id" integer NOT NULL,
	"scheduled_for" timestamp with time zone NOT NULL,
	"published_at" timestamp with time zone,
	"status" "publication_status" DEFAULT 'scheduled' NOT NULL,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"external_post_id" varchar(255),
	"last_error_code" varchar(100),
	"last_error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "social_connections" (
	"id" serial PRIMARY KEY NOT NULL,
	"workspace_id" integer NOT NULL,
	"platform" "platform" NOT NULL,
	"account_label" varchar(255) NOT NULL,
	"platform_account_id" varchar(255) NOT NULL,
	"status" "connection_status" DEFAULT 'active' NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"token_expires_at" timestamp with time zone,
	"last_validated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" varchar(255) NOT NULL,
	"display_name" varchar(255),
	"timezone" varchar(100) DEFAULT 'UTC' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "variants" (
	"id" serial PRIMARY KEY NOT NULL,
	"master_draft_id" integer NOT NULL,
	"platform" "platform" NOT NULL,
	"title" varchar(255),
	"body" text NOT NULL,
	"status" "variant_status" DEFAULT 'draft' NOT NULL,
	"validation_issues" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"last_generated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"name" varchar(255) NOT NULL,
	"is_default" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ideas" ADD CONSTRAINT "ideas_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "master_drafts" ADD CONSTRAINT "master_drafts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "master_drafts" ADD CONSTRAINT "master_drafts_source_idea_id_ideas_id_fk" FOREIGN KEY ("source_idea_id") REFERENCES "public"."ideas"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publications" ADD CONSTRAINT "publications_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publications" ADD CONSTRAINT "publications_social_connection_id_social_connections_id_fk" FOREIGN KEY ("social_connection_id") REFERENCES "public"."social_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_connections" ADD CONSTRAINT "social_connections_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variants_master_draft_id_master_drafts_id_fk" FOREIGN KEY ("master_draft_id") REFERENCES "public"."master_drafts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ideas_workspace_idx" ON "ideas" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "ideas_status_idx" ON "ideas" USING btree ("status");--> statement-breakpoint
CREATE INDEX "master_drafts_workspace_idx" ON "master_drafts" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "master_drafts_source_idea_idx" ON "master_drafts" USING btree ("source_idea_id");--> statement-breakpoint
CREATE INDEX "master_drafts_status_idx" ON "master_drafts" USING btree ("status");--> statement-breakpoint
CREATE INDEX "publications_variant_idx" ON "publications" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "publications_connection_idx" ON "publications" USING btree ("social_connection_id");--> statement-breakpoint
CREATE INDEX "publications_schedule_idx" ON "publications" USING btree ("status","scheduled_for");--> statement-breakpoint
CREATE INDEX "social_connections_workspace_idx" ON "social_connections" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "social_connections_status_idx" ON "social_connections" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "social_connections_platform_account_unique" ON "social_connections" USING btree ("workspace_id","platform","platform_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "variants_master_draft_idx" ON "variants" USING btree ("master_draft_id");--> statement-breakpoint
CREATE INDEX "variants_platform_idx" ON "variants" USING btree ("platform");--> statement-breakpoint
CREATE UNIQUE INDEX "variants_master_draft_platform_unique" ON "variants" USING btree ("master_draft_id","platform");--> statement-breakpoint
CREATE INDEX "workspaces_user_idx" ON "workspaces" USING btree ("user_id");