import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const platformEnum = pgEnum("platform", [
  "linkedin",
  "x",
  "instagram",
  "facebook",
  "threads",
  "tiktok",
  "youtube",
]);
export const providerEnum = pgEnum("provider", [
  "x",
  "linkedin",
  "instagram",
  "meta",
  "threads",
  "tiktok",
  "youtube",
]);
export const contentStageEnum = pgEnum("content_stage", [
  "idea",
  "draft",
  "ready",
]);
export const variantStatusEnum = pgEnum("variant_status", [
  "draft",
  "ready",
  "invalid",
]);
export const variantMediaModeEnum = pgEnum("variant_media_mode", [
  "inherit",
  "none",
  "custom",
]);
export const authorizationStatusEnum = pgEnum("authorization_status", [
  "active",
  "expired",
  "revoked",
  "error",
]);
export const connectedAccountPlatformEnum = pgEnum(
  "connected_account_platform",
  ["linkedin", "x", "instagram", "facebook", "threads", "tiktok", "youtube"],
);
export const connectedAccountStatusEnum = pgEnum("connected_account_status", [
  "active",
  "reconnect_needed",
  "disconnected",
  "error",
]);
export const connectedAccountTypeEnum = pgEnum("connected_account_type", [
  "x_account",
  "linkedin_member",
  "linkedin_organization",
  "instagram_business",
  "facebook_page",
  "threads_profile",
  "tiktok_creator",
  "youtube_channel",
]);
export const publicationStatusEnum = pgEnum("publication_status", [
  "scheduled",
  "publishing",
  "published",
  "failed",
  "reconnect_needed",
  "canceled",
]);
export const publishAttemptResultEnum = pgEnum("publish_attempt_result", [
  "running",
  "success",
  "retry_scheduled",
  "failed",
  "reconnect_needed",
  "skipped",
]);
export const publicationEventActorTypeEnum = pgEnum("publication_event_actor_type", [
  "user",
  "worker",
  "system",
]);
export const workspaceMembershipRoleEnum = pgEnum("workspace_membership_role", [
  "owner",
  "member",
  "viewer",
]);
export const workspaceAccentTokenEnum = pgEnum("workspace_accent_token", [
  "spruce",
  "ocean",
  "cobalt",
  "amber",
  "coral",
  "slate",
]);
export const workspaceInvitationStatusEnum = pgEnum("workspace_invitation_status", [
  "pending",
  "accepted",
  "revoked",
  "expired",
]);
export const workspaceActivityEventTypeEnum = pgEnum("workspace_activity_event_type", [
  "workspace_created",
  "invitation_created",
  "invitation_link_refreshed",
  "invitation_resent",
  "invitation_accepted",
  "invitation_revoked",
  "member_added",
  "member_role_changed",
  "member_removed",
  "workspace_left",
  "ownership_transferred",
  "workspace_renamed",
  "workspace_deleted",
  "content_review_requested",
  "content_review_changes_requested",
  "content_review_approved",
  "member_deactivated",
  "review_note_added",
]);
export const providerWebhookStatusEnum = pgEnum("provider_webhook_status", [
  "received",
  "handled",
  "ignored",
  "failed",
]);
export const mediaAssetKindEnum = pgEnum("media_asset_kind", ["image", "video"]);
export const mediaAssetStatusEnum = pgEnum("media_asset_status", ["uploaded", "ready", "failed"]);

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    email: varchar("email", { length: 255 }).notNull(),
    clerkUserId: varchar("clerk_user_id", { length: 255 }),
    firstName: varchar("first_name", { length: 255 }),
    lastName: varchar("last_name", { length: 255 }),
    displayName: varchar("display_name", { length: 255 }),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    activeWorkspaceId: integer("active_workspace_id"),
    timezone: varchar("timezone", { length: 100 }).notNull().default("UTC"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    emailUnique: uniqueIndex("users_email_unique").on(table.email),
    clerkUserIdUnique: uniqueIndex("users_clerk_user_id_unique").on(table.clerkUserId),
  }),
);

export const workspaces = pgTable(
  "workspaces",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    timezone: varchar("timezone", { length: 100 }).notNull().default("America/Chicago"),
    accentToken: workspaceAccentTokenEnum("accent_token").notNull().default("spruce"),
    logoMediaAssetId: integer("logo_media_asset_id"),
    requireReviewApproval: boolean("require_review_approval").notNull().default(false),
    isDefault: boolean("is_default").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    userIdx: index("workspaces_user_idx").on(table.userId),
    logoMediaAssetIdx: index("workspaces_logo_media_asset_idx").on(table.logoMediaAssetId),
  }),
);

export const workspaceMemberships = pgTable(
  "workspace_memberships",
  {
    id: serial("id").primaryKey(),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: workspaceMembershipRoleEnum("role").notNull().default("member"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    workspaceIdx: index("workspace_memberships_workspace_idx").on(table.workspaceId),
    userIdx: index("workspace_memberships_user_idx").on(table.userId),
    userWorkspaceUnique: uniqueIndex("workspace_memberships_user_workspace_unique").on(
      table.workspaceId,
      table.userId,
    ),
  }),
);

export const workspaceInvitations = pgTable(
  "workspace_invitations",
  {
    id: serial("id").primaryKey(),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    invitedByUserId: integer("invited_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    invitedEmail: varchar("invited_email", { length: 255 }).notNull(),
    role: workspaceMembershipRoleEnum("role").notNull().default("member"),
    rawToken: varchar("raw_token", { length: 255 }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    status: workspaceInvitationStatusEnum("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    workspaceIdx: index("workspace_invitations_workspace_idx").on(table.workspaceId),
    invitedEmailIdx: index("workspace_invitations_invited_email_idx").on(table.invitedEmail),
    statusIdx: index("workspace_invitations_status_idx").on(table.status),
    tokenHashUnique: uniqueIndex("workspace_invitations_token_hash_unique").on(table.tokenHash),
  }),
);

export const workspaceNotificationStates = pgTable(
  "workspace_notification_states",
  {
    id: serial("id").primaryKey(),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    notificationKey: varchar("notification_key", { length: 255 }).notNull(),
    notificationKind: varchar("notification_kind", { length: 100 }).notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    workspaceIdx: index("workspace_notification_states_workspace_idx").on(table.workspaceId),
    notificationKindIdx: index("workspace_notification_states_kind_idx").on(
      table.notificationKind,
    ),
    workspaceNotificationKeyUnique: uniqueIndex(
      "workspace_notification_states_workspace_key_unique",
    ).on(table.workspaceId, table.notificationKey),
  }),
);

export const workspaceActivityEvents = pgTable(
  "workspace_activity_events",
  {
    id: serial("id").primaryKey(),
    workspaceId: integer("workspace_id").references(() => workspaces.id, {
      onDelete: "set null",
    }),
    eventType: workspaceActivityEventTypeEnum("event_type").notNull(),
    actorUserId: integer("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    subjectUserId: integer("subject_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    invitationId: integer("invitation_id").references(() => workspaceInvitations.id, {
      onDelete: "set null",
    }),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    workspaceIdx: index("workspace_activity_events_workspace_idx").on(table.workspaceId),
    eventTypeIdx: index("workspace_activity_events_event_type_idx").on(table.eventType),
    createdAtIdx: index("workspace_activity_events_created_at_idx").on(table.createdAt),
  }),
);

export const contentItems = pgTable(
  "content_items",
  {
    id: serial("id").primaryKey(),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }),
    body: text("body").notNull(),
    stage: contentStageEnum("stage").notNull().default("idea"),
    tags: jsonb("tags")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    notes: text("notes"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    workspaceIdx: index("content_items_workspace_idx").on(table.workspaceId),
    stageIdx: index("content_items_stage_idx").on(table.stage),
  }),
);

export const providerAuthorizations = pgTable(
  "provider_authorizations",
  {
    id: serial("id").primaryKey(),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    provider: providerEnum("provider").notNull(),
    providerUserId: varchar("provider_user_id", { length: 255 }).notNull(),
    providerUserName: varchar("provider_user_name", { length: 255 }),
    providerUserEmail: varchar("provider_user_email", { length: 255 }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    xOauth1AccessToken: text("x_oauth1_access_token"),
    xOauth1AccessTokenSecret: text("x_oauth1_access_token_secret"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    scopes: jsonb("scopes")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    status: authorizationStatusEnum("status").notNull().default("active"),
    lastValidatedAt: timestamp("last_validated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    workspaceIdx: index("provider_authorizations_workspace_idx").on(
      table.workspaceId,
    ),
    providerIdx: index("provider_authorizations_provider_idx").on(
      table.provider,
    ),
    statusIdx: index("provider_authorizations_status_idx").on(table.status),
    providerUserUnique: uniqueIndex(
      "provider_authorizations_provider_user_unique",
    ).on(table.workspaceId, table.provider, table.providerUserId),
  }),
);

export const connectedAccounts = pgTable(
  "connected_accounts",
  {
    id: serial("id").primaryKey(),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    providerAuthorizationId: integer("provider_authorization_id")
      .notNull()
      .references(() => providerAuthorizations.id, { onDelete: "cascade" }),
    platform: connectedAccountPlatformEnum("platform").notNull(),
    accountType: connectedAccountTypeEnum("account_type").notNull(),
    platformAccountId: varchar("platform_account_id", {
      length: 255,
    }).notNull(),
    platformHandle: varchar("platform_handle", { length: 255 }),
    platformDisplayName: varchar("platform_display_name", { length: 255 }),
    userLabel: varchar("user_label", { length: 255 }).notNull(),
    status: connectedAccountStatusEnum("status").notNull().default("active"),
    lastValidatedAt: timestamp("last_validated_at", { withTimezone: true }),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    workspaceIdx: index("connected_accounts_workspace_idx").on(
      table.workspaceId,
    ),
    platformIdx: index("connected_accounts_platform_idx").on(table.platform),
    statusIdx: index("connected_accounts_status_idx").on(table.status),
    providerAuthorizationIdx: index(
      "connected_accounts_provider_authorization_idx",
    ).on(table.providerAuthorizationId),
    platformAccountUnique: uniqueIndex(
      "connected_accounts_platform_account_unique",
    ).on(table.workspaceId, table.platform, table.platformAccountId),
    userLabelUnique: uniqueIndex("connected_accounts_user_label_unique").on(
      table.workspaceId,
      table.userLabel,
    ),
  }),
);

export const variants = pgTable(
  "variants",
  {
    id: serial("id").primaryKey(),
    contentItemId: integer("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    platform: platformEnum("platform").notNull(),
    title: varchar("title", { length: 255 }),
    body: text("body").notNull(),
    status: variantStatusEnum("status").notNull().default("draft"),
    mediaMode: variantMediaModeEnum("media_mode").notNull().default("inherit"),
    settings: jsonb("settings")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    validationIssues: jsonb("validation_issues")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    lastGeneratedAt: timestamp("last_generated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    contentItemIdx: index("variants_content_item_idx").on(table.contentItemId),
    platformIdx: index("variants_platform_idx").on(table.platform),
    contentItemPlatformUnique: uniqueIndex(
      "variants_content_item_platform_unique",
    ).on(table.contentItemId, table.platform),
  }),
);

export const contentReviewNotes = pgTable(
  "content_review_notes",
  {
    id: serial("id").primaryKey(),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    contentItemId: integer("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "cascade" }),
    authorUserId: integer("author_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    body: text("body").notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedByUserId: integer("resolved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    variantCreatedIdx: index("content_review_notes_variant_created_idx").on(
      table.variantId,
      table.createdAt,
    ),
    workspaceIdx: index("content_review_notes_workspace_idx").on(
      table.workspaceId,
    ),
    contentItemIdx: index("content_review_notes_content_item_idx").on(
      table.contentItemId,
    ),
    variantResolvedIdx: index("content_review_notes_variant_resolved_idx").on(
      table.variantId,
      table.resolvedAt,
    ),
  }),
);

export const mediaAssets = pgTable(
  "media_assets",
  {
    id: serial("id").primaryKey(),
    workspaceId: integer("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    kind: mediaAssetKindEnum("kind").notNull().default("image"),
    status: mediaAssetStatusEnum("status").notNull().default("uploaded"),
    storageKey: text("storage_key").notNull(),
    originalFilename: varchar("original_filename", { length: 255 }),
    mimeType: varchar("mime_type", { length: 255 }).notNull(),
    byteSize: integer("byte_size"),
    width: integer("width"),
    height: integer("height"),
    durationSeconds: integer("duration_seconds"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    workspaceIdx: index("media_assets_workspace_idx").on(table.workspaceId),
    statusIdx: index("media_assets_status_idx").on(table.status),
    storageKeyUnique: uniqueIndex("media_assets_storage_key_unique").on(
      table.storageKey,
    ),
  }),
);

export const contentMedia = pgTable(
  "content_media",
  {
    id: serial("id").primaryKey(),
    contentItemId: integer("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    mediaAssetId: integer("media_asset_id")
      .notNull()
      .references(() => mediaAssets.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    contentItemIdx: index("content_media_content_item_idx").on(
      table.contentItemId,
    ),
    mediaAssetIdx: index("content_media_media_asset_idx").on(
      table.mediaAssetId,
    ),
    contentItemAssetUnique: uniqueIndex(
      "content_media_content_item_asset_unique",
    ).on(table.contentItemId, table.mediaAssetId),
    contentItemSortOrderUnique: uniqueIndex(
      "content_media_content_item_sort_order_unique",
    ).on(table.contentItemId, table.sortOrder),
  }),
);

export const variantMedia = pgTable(
  "variant_media",
  {
    id: serial("id").primaryKey(),
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "cascade" }),
    mediaAssetId: integer("media_asset_id")
      .notNull()
      .references(() => mediaAssets.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    variantIdx: index("variant_media_variant_idx").on(table.variantId),
    mediaAssetIdx: index("variant_media_media_asset_idx").on(
      table.mediaAssetId,
    ),
    variantAssetUnique: uniqueIndex("variant_media_variant_asset_unique").on(
      table.variantId,
      table.mediaAssetId,
    ),
    variantSortOrderUnique: uniqueIndex(
      "variant_media_variant_sort_order_unique",
    ).on(table.variantId, table.sortOrder),
  }),
);

export const variantPreferredAccounts = pgTable(
  "variant_preferred_accounts",
  {
    id: serial("id").primaryKey(),
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "cascade" }),
    connectedAccountId: integer("connected_account_id")
      .notNull()
      .references(() => connectedAccounts.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    variantIdx: index("variant_preferred_accounts_variant_idx").on(
      table.variantId,
    ),
    connectedAccountIdx: index(
      "variant_preferred_accounts_connected_account_idx",
    ).on(table.connectedAccountId),
    variantAccountUnique: uniqueIndex(
      "variant_preferred_accounts_variant_account_unique",
    ).on(table.variantId, table.connectedAccountId),
  }),
);

export const publications = pgTable(
  "publications",
  {
    id: serial("id").primaryKey(),
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "cascade" }),
    connectedAccountId: integer("connected_account_id")
      .notNull()
      .references(() => connectedAccounts.id, { onDelete: "cascade" }),
    publishingHistoryGroupId: varchar("publishing_history_group_id", { length: 36 }),
    titleSnapshot: varchar("title_snapshot", { length: 255 }),
    bodySnapshot: text("body_snapshot").notNull(),
    publicationPreparation: jsonb("publication_preparation").$type<Record<
      string,
      unknown
    > | null>(),
    preparedAt: timestamp("prepared_at", { withTimezone: true }),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    scheduledTimezone: varchar("scheduled_timezone", { length: 100 }).notNull().default("America/Chicago"),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
    lastAttemptedAt: timestamp("last_attempted_at", { withTimezone: true }),
    processingStartedAt: timestamp("processing_started_at", {
      withTimezone: true,
    }),
    processingWorkerId: varchar("processing_worker_id", { length: 120 }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    status: publicationStatusEnum("status").notNull().default("scheduled"),
    retryCount: integer("retry_count").notNull().default(0),
    externalPostId: varchar("external_post_id", { length: 255 }),
    lastErrorCode: varchar("last_error_code", { length: 100 }),
    lastErrorMessage: text("last_error_message"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    variantIdx: index("publications_variant_idx").on(table.variantId),
    connectionIdx: index("publications_connected_account_idx").on(
      table.connectedAccountId,
    ),
    publishingHistoryGroupIdx: index("publications_history_group_idx").on(
      table.publishingHistoryGroupId,
    ),
    scheduleIdx: index("publications_schedule_idx").on(
      table.status,
      table.scheduledFor,
    ),
    retryIdx: index("publications_retry_idx").on(
      table.status,
      table.nextRetryAt,
    ),
    activeQueueExactDuplicateUnique: uniqueIndex(
      "publications_variant_connected_account_scheduled_for_unique",
    )
      .on(table.variantId, table.connectedAccountId, table.scheduledFor)
      .where(
        sql`${table.status} in ('scheduled', 'publishing', 'reconnect_needed', 'failed')`,
      ),
  }),
);

export const publicationMedia = pgTable(
  "publication_media",
  {
    id: serial("id").primaryKey(),
    publicationId: integer("publication_id")
      .notNull()
      .references(() => publications.id, { onDelete: "cascade" }),
    mediaAssetId: integer("media_asset_id").references(() => mediaAssets.id, {
      onDelete: "set null",
    }),
    kind: mediaAssetKindEnum("kind").notNull().default("image"),
    storageKey: text("storage_key").notNull(),
    originalFilename: varchar("original_filename", { length: 255 }),
    mimeType: varchar("mime_type", { length: 255 }).notNull(),
    byteSize: integer("byte_size"),
    width: integer("width"),
    height: integer("height"),
    durationSeconds: integer("duration_seconds"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    publicationIdx: index("publication_media_publication_idx").on(
      table.publicationId,
    ),
    mediaAssetIdx: index("publication_media_media_asset_idx").on(
      table.mediaAssetId,
    ),
    publicationSortOrderUnique: uniqueIndex(
      "publication_media_publication_sort_order_unique",
    ).on(table.publicationId, table.sortOrder),
  }),
);

export const publishAttempts = pgTable(
  "publish_attempts",
  {
    id: serial("id").primaryKey(),
    publicationId: integer("publication_id")
      .notNull()
      .references(() => publications.id, { onDelete: "cascade" }),
    attemptNumber: integer("attempt_number").notNull(),
    result: publishAttemptResultEnum("result").notNull().default("running"),
    workerId: varchar("worker_id", { length: 120 }).notNull(),
    errorCode: varchar("error_code", { length: 100 }),
    errorMessage: text("error_message"),
    platformResponse: jsonb("platform_response").$type<Record<
      string,
      unknown
    > | null>(),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    publicationIdx: index("publish_attempts_publication_idx").on(
      table.publicationId,
    ),
    attemptUnique: uniqueIndex(
      "publish_attempts_publication_attempt_unique",
    ).on(table.publicationId, table.attemptNumber),
  }),
);

export const publicationEvents = pgTable(
  "publication_events",
  {
    id: serial("id").primaryKey(),
    publicationId: integer("publication_id")
      .notNull()
      .references(() => publications.id, { onDelete: "cascade" }),
    fromStatus: publicationStatusEnum("from_status"),
    toStatus: publicationStatusEnum("to_status").notNull(),
    reasonCode: varchar("reason_code", { length: 100 }).notNull(),
    reasonMessage: text("reason_message"),
    actorType: publicationEventActorTypeEnum("actor_type")
      .notNull()
      .default("system"),
    actorId: varchar("actor_id", { length: 120 }),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    publicationIdx: index("publication_events_publication_idx").on(
      table.publicationId,
    ),
    createdAtIdx: index("publication_events_created_at_idx").on(
      table.createdAt,
    ),
  }),
);

export const providerWebhookEvents = pgTable("provider_webhook_events", {
  id: serial("id").primaryKey(),
  provider: providerEnum("provider").notNull(),
  providerObject: varchar("provider_object", { length: 100 }),
  deliveryKey: varchar("delivery_key", { length: 255 }),
  requestSignature: varchar("request_signature", { length: 255 }),
  status: providerWebhookStatusEnum("status").notNull().default("received"),
  matchedCount: integer("matched_count").notNull().default(0),
  updatedCount: integer("updated_count").notNull().default(0),
  confirmedCount: integer("confirmed_count").notNull().default(0),
  errorCode: varchar("error_code", { length: 100 }),
  errorMessage: text("error_message"),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  providerIdx: index("provider_webhook_events_provider_idx").on(table.provider),
  statusIdx: index("provider_webhook_events_status_idx").on(table.status),
  deliveryKeyIdx: index("provider_webhook_events_delivery_key_idx").on(table.deliveryKey),
  receivedAtIdx: index("provider_webhook_events_received_at_idx").on(table.receivedAt),
}));
export const workerHeartbeats = pgTable("worker_heartbeats", {
  id: serial("id").primaryKey(),
  workerId: varchar("worker_id", { length: 120 }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  stoppedAt: timestamp("stopped_at", { withTimezone: true }),
  limit: integer("limit").notNull().default(10),
  concurrency: integer("concurrency").notNull().default(3),
  pollIntervalMs: integer("poll_interval_ms").notNull().default(5000),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workerIdUnique: uniqueIndex("worker_heartbeats_worker_id_unique").on(table.workerId),
  lastSeenIdx: index("worker_heartbeats_last_seen_idx").on(table.lastSeenAt),
  stoppedIdx: index("worker_heartbeats_stopped_idx").on(table.stoppedAt),
}));
