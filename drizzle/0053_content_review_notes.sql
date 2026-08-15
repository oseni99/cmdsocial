CREATE TABLE IF NOT EXISTS "content_review_notes" (
  "id" serial PRIMARY KEY NOT NULL,
  "workspace_id" integer NOT NULL,
  "content_item_id" integer NOT NULL,
  "variant_id" integer NOT NULL,
  "author_user_id" integer,
  "body" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "content_review_notes_workspace_id_workspaces_id_fk"
    FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade,
  CONSTRAINT "content_review_notes_content_item_id_content_items_id_fk"
    FOREIGN KEY ("content_item_id") REFERENCES "content_items"("id") ON DELETE cascade,
  CONSTRAINT "content_review_notes_variant_id_variants_id_fk"
    FOREIGN KEY ("variant_id") REFERENCES "variants"("id") ON DELETE cascade,
  CONSTRAINT "content_review_notes_author_user_id_users_id_fk"
    FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE set null
);

CREATE INDEX IF NOT EXISTS "content_review_notes_variant_created_idx"
  ON "content_review_notes" ("variant_id", "created_at");
CREATE INDEX IF NOT EXISTS "content_review_notes_workspace_idx"
  ON "content_review_notes" ("workspace_id");
CREATE INDEX IF NOT EXISTS "content_review_notes_content_item_idx"
  ON "content_review_notes" ("content_item_id");
