import {defaultOperations,type ChatOperations} from '@/lib/chat/availability';
import { sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  bigserial,
  bigint,
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  PgSchema,
  type PgTableFn,
  pgTable as defaultPgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Explicit qualification prevents pooled-session search_path from redirecting
// queries to an absent or unrelated schema. PgSchema's table builder preserves
// the existing public tables; this is a query qualification change, not a move.
// Drizzle Kit represents the default public schema as undefined in snapshots.
// Keep its representation stable while qualifying application SQL explicitly.
const pgTable: PgTableFn<string|undefined> = process.env.ENT_SCHEMA_GENERATION === "true"
  ? defaultPgTable
  : new PgSchema("public").table;

const timestamps = () => ({
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const workspaceRole = pgEnum("workspace_role", ["owner", "admin", "member"]);
export const membershipStatus = pgEnum("membership_status", ["active", "suspended"]);
export const invitationState = pgEnum("invitation_state", ["pending", "accepted", "cancelled", "expired"]);
export const feedbackStatus = pgEnum("feedback_status", ["open", "planned", "in-progress", "shipped"]);
export const changelogCategory = pgEnum("changelog_category", ["new-feature", "improvement", "bug-fix", "performance", "documentation", "announcement"]);
export const changelogStatus = pgEnum("changelog_status", ["draft", "scheduled", "published"]);
export const attachmentStatus = pgEnum("attachment_status", ["pending", "attached", "expired"]);
export const widgetDetailsMode = pgEnum("widget_details_mode", ["none", "optional", "required"]);
export const widgetReplyTime = pgEnum("widget_reply_time", ["automatic", "day", "days", "week"]);
export const notificationEventType = pgEnum("notification_event_type", [
  "new_feedback",
  "feedback_comment",
  "comment_reply",
  "comment_reaction",
  "feedback_reaction",
  "status_changed",
  "type_changed",
]);
export const integrationProvider = pgEnum("integration_provider", ["slack", "discord", "email"]);
export const integrationScope = pgEnum("integration_scope", ["personal", "workspace"]);
export const integrationAuthorizationState = pgEnum("integration_authorization_state", [
  "disconnected",
  "pending",
  "connected",
  "error",
]);
export const workspaceTheme = pgEnum("workspace_theme", ["dynamic", "light", "dark"]);
export const jobStatus = pgEnum("job_status", ["pending", "running", "succeeded", "failed"]);

const handleCheck = (constraintName: string, columnName: string) =>
  check(
    constraintName,
    sql`length(${sql.identifier(columnName)}) between 2 and 64 and ${sql.identifier(columnName)} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`,
  );

const normalizedEmailCheck = (columnName: string) =>
  check(
    `${columnName}_normalized_check`,
    sql`${sql.identifier(columnName)} = lower(${sql.identifier(columnName)})`,
  );

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clerkUserId: text("clerk_user_id").notNull(),
    email: text("email"),
    name: text("name"),
    avatarUrl: text("avatar_url"),
    ...timestamps(),
  },
  (table) => [
    unique("users_clerk_user_id_unique").on(table.clerkUserId),
    uniqueIndex("users_email_unique").on(table.email).where(sql`${table.email} is not null`),
    check("users_clerk_user_id_not_empty_check", sql`length(trim(${table.clerkUserId})) > 0`),
    check(
      "users_email_normalized_check",
      sql`${table.email} is null or ${table.email} = lower(${table.email})`,
    ),
  ],
);

// Account-level lifecycle mail, deliberately independent of feedback preferences.
export const lifecycleEmailState = pgTable("lifecycle_email_state", {
  userId: uuid("user_id").primaryKey().references(() => users.id, {onDelete:"cascade"}),
  enrolledAt: timestamp("enrolled_at", {withTimezone:true}).notNull().defaultNow(),
  lastActiveAt: timestamp("last_active_at", {withTimezone:true}).notNull().defaultNow(),
  onboardingStartedAt: timestamp("onboarding_started_at", {withTimezone:true}),
  onboardingCompletedAt: timestamp("onboarding_completed_at", {withTimezone:true}),
  optedOutAt: timestamp("opted_out_at", {withTimezone:true}),
  welcomeEligible: boolean("welcome_eligible").notNull().default(false),
}, table => [index("lifecycle_email_state_active_idx").on(table.lastActiveAt)]);

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    handle: text("handle").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    website: text("website"),
    accentColor: text("accent_color").notNull().default("#212529"),
    logoUrl: text("logo_url"),
    theme: workspaceTheme("theme").notNull().default("dynamic"),
    hideAttribution: boolean("hide_attribution").notNull().default(false),
    widgetFirstLoadedAt: timestamp("widget_first_loaded_at", { withTimezone: true }),
    widgetInstalledDomain: text("widget_installed_domain"),
    ...timestamps(),
  },
  (table) => [
    unique("workspaces_handle_unique").on(table.handle),
    uniqueIndex("workspaces_name_normalized_unique").on(sql`lower(regexp_replace(btrim(${table.name}), '[[:space:]]+', ' ', 'g'))`),
    handleCheck("workspaces_handle_format_check", "handle"),
    check("workspaces_accent_color_check", sql`${table.accentColor} ~ '^#[0-9a-fA-F]{6}$'`),
  ],
);

export const guestActors = pgTable(
  "guest_actors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("guest_actors_token_hash_unique").on(table.tokenHash),
    unique("guest_actors_id_workspace_id_unique").on(table.id, table.workspaceId),
    index("guest_actors_workspace_id_idx").on(table.workspaceId),
  ],
);

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: workspaceRole("role").notNull().default("member"),
    status: membershipStatus("status").notNull().default("active"),
    ...timestamps(),
  },
  (table) => [
    unique("workspace_members_workspace_user_unique").on(table.workspaceId, table.userId),
    index("workspace_members_user_id_idx").on(table.userId),
    index("workspace_members_workspace_role_idx").on(table.workspaceId, table.role),
  ],
);

export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: workspaceRole("role").notNull().default("member"),
    inviterUserId: uuid("inviter_user_id").references(() => users.id, { onDelete: "set null" }),
    state: invitationState("state").notNull().default("pending"),
    tokenHash: text("token_hash").notNull(),
    acceptedByUserId: uuid("accepted_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    emailSentAt: timestamp("email_sent_at", { withTimezone: true }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    ...timestamps(),
  },
  (table) => [
    unique("invitations_token_hash_unique").on(table.tokenHash),
    uniqueIndex("invitations_pending_workspace_email_unique")
      .on(table.workspaceId, table.email)
      .where(sql`${table.state} = 'pending'`),
    index("invitations_workspace_state_idx").on(table.workspaceId, table.state),
    normalizedEmailCheck("email"),
    check("invitations_role_not_owner_check", sql`${table.role} <> 'owner'`),
  ],
);

export const boards = pgTable(
  "boards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    handle: text("handle").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    color: text("color").notNull().default("#737373"),
    emoji: text("emoji"),
    position: integer("position").notNull().default(0),
    ...timestamps(),
  },
  (table) => [
    unique("boards_workspace_handle_unique").on(table.workspaceId, table.handle),
    unique("boards_id_workspace_id_unique").on(table.id, table.workspaceId),
    index("boards_workspace_position_idx").on(table.workspaceId, table.position),
    handleCheck("boards_handle_format_check", "handle"),
    check("boards_color_check", sql`${table.color} ~ '^#[0-9a-fA-F]{6}$'`),
    check("boards_position_check", sql`${table.position} >= 0`),
  ],
);

export const previewClaims = pgTable("preview_claims", {
  workspaceId: uuid("workspace_id").primaryKey().references(() => workspaces.id, {onDelete:"cascade"}),
  boardId: uuid("board_id").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  prospectName: text("prospect_name"),
  expiresAt: timestamp("expires_at", {withTimezone:true}).notNull(),
  claimedAt: timestamp("claimed_at", {withTimezone:true}),
}, table => [foreignKey({columns:[table.boardId,table.workspaceId],foreignColumns:[boards.id,boards.workspaceId]}).onDelete("cascade")]).enableRLS();

export const changelogEntries = pgTable(
  "changelog_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    summary: text("summary"),
    coverImage: text("cover_image"),
    body: text("body").notNull(),
    category: changelogCategory("category").notNull().default("new-feature"),
    status: changelogStatus("status").notNull().default("draft"),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    ...timestamps(),
  },
  (table) => [
    unique("changelog_entries_id_workspace_id_unique").on(table.id, table.workspaceId),
    unique("changelog_entries_workspace_slug_unique").on(table.workspaceId, table.slug),
    index("changelog_entries_workspace_published_idx").on(table.workspaceId, table.publishedAt.desc()),
    index("changelog_entries_scheduled_idx").on(table.status, table.scheduledFor),
    check("changelog_entries_title_length", sql`length(${table.title}) between 1 and 120`),
    check("changelog_entries_body_length", sql`length(${table.body}) between 1 and 20000`),
    check("changelog_entries_slug_format", sql`${table.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(${table.slug}) between 1 and 80`),
    check("changelog_entries_summary_length", sql`${table.summary} is null or length(${table.summary}) <= 300`),
  ],
);

export const changelogUploads = pgTable("changelog_uploads", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, {onDelete:"cascade"}),
  storageKey: text("storage_key").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  createdAt: timestamp("created_at", {withTimezone:true}).notNull().defaultNow(),
}, table => [index("changelog_uploads_workspace_idx").on(table.workspaceId)]);

export const feedback = pgTable(
  "feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    boardId: uuid("board_id").notNull(),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    guestName: text("guest_name"),
    guestEmail: text("guest_email"),
    title: text("title").notNull(),
    isSample: boolean("is_sample").notNull().default(false),
    startingVotes: integer("starting_votes").notNull().default(0),
    body: text("body").notNull().default(""),
    category: text("category").$type<"feedback" | "bug" | "feature_request" | "question">().notNull().default("feedback"),
    status: feedbackStatus("status").notNull().default("open"),
    roadmapVisible: boolean("roadmap_visible").notNull().default(true),
    roadmapOrder: doublePrecision("roadmap_order"),
    publicNote: text("public_note"),
    shippedAt: timestamp("shipped_at", {withTimezone:true}),
    shippedNotifiedAt: timestamp("shipped_notified_at", {withTimezone:true}),
    mergedIntoId: uuid("merged_into_id"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps(),
  },
  (table) => [
    foreignKey({
      name: "feedback_board_workspace_fk",
      columns: [table.boardId, table.workspaceId],
      foreignColumns: [boards.id, boards.workspaceId],
    }).onDelete("cascade"),
    unique("feedback_id_workspace_id_unique").on(table.id, table.workspaceId),
    check("feedback_starting_votes_nonnegative", sql`${table.startingVotes} >= 0`),
    foreignKey({name:'feedback_merged_target_fk',columns:[table.mergedIntoId,table.workspaceId],foreignColumns:[table.id,table.workspaceId]}),
    check('feedback_merge_not_self_check',sql`${table.mergedIntoId} is null or ${table.mergedIntoId} <> ${table.id}`),
    index("feedback_roadmap_idx").on(table.workspaceId,table.status,table.roadmapOrder),
    check("feedback_public_note_length",sql`${table.publicNote} is null or length(${table.publicNote}) <= 140`),
    index("feedback_board_created_at_idx").on(table.boardId, table.createdAt),
    index("feedback_archived_idx").on(table.workspaceId, table.archivedAt),
    index("feedback_board_status_created_at_idx").on(table.boardId, table.status, table.createdAt),
    index("feedback_workspace_created_at_idx").on(table.workspaceId, table.createdAt),
    index("feedback_search_idx").using(
      "gin",
      sql`to_tsvector('english', ${table.title} || ' ' || ${table.body})`,
    ),
    check("feedback_category_check", sql`${table.category} in ('feedback', 'bug', 'feature_request', 'question')`),
    check("feedback_title_not_empty_check", sql`length(trim(${table.title})) between 1 and 200`),
    check("feedback_guest_email_normalized_check", sql`${table.guestEmail} is null or ${table.guestEmail} = lower(${table.guestEmail})`),
  ],
).enableRLS();

/** A changelog entry can announce several feedback requests; the pair is unique per workspace. */
export const changelogFeedback = pgTable(
  "changelog_feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    changelogId: uuid("changelog_id").notNull(),
    feedbackId: uuid("feedback_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("changelog_feedback_pair_unique").on(table.changelogId, table.feedbackId),
    foreignKey({
      name: "changelog_feedback_entry_workspace_fk",
      columns: [table.changelogId, table.workspaceId],
      foreignColumns: [changelogEntries.id, changelogEntries.workspaceId],
    }).onDelete("cascade"),
    foreignKey({
      name: "changelog_feedback_item_workspace_fk",
      columns: [table.feedbackId, table.workspaceId],
      foreignColumns: [feedback.id, feedback.workspaceId],
    }).onDelete("cascade"),
    index("changelog_feedback_item_idx").on(table.feedbackId),
  ],
);

export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    feedbackId: uuid("feedback_id").notNull(),
    parentCommentId: uuid("parent_comment_id"),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    guestName: text("guest_name"),
    guestEmail: text("guest_email"),
    guestActorId: uuid("guest_actor_id"),
    body: text("body").notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps(),
  },
  (table) => [
    foreignKey({
      name: "comments_feedback_workspace_fk",
      columns: [table.feedbackId, table.workspaceId],
      foreignColumns: [feedback.id, feedback.workspaceId],
    }).onDelete("cascade"),
    foreignKey({
      name: "comments_parent_comment_fk",
      columns: [table.parentCommentId, table.feedbackId],
      foreignColumns: [table.id, table.feedbackId],
    }).onDelete("cascade"),
    unique("comments_id_workspace_id_unique").on(table.id, table.workspaceId),
    unique("comments_id_feedback_id_unique").on(table.id, table.feedbackId),
    index("comments_feedback_created_at_idx").on(table.feedbackId, table.createdAt),
    check("comments_body_not_empty_check", sql`length(trim(${table.body})) between 1 and 10000`),
    check(
      "comments_guest_email_normalized_check",
      sql`${table.guestEmail} is null or ${table.guestEmail} = lower(${table.guestEmail})`,
    ),
  ],
);

export const votes = pgTable(
  "votes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    feedbackId: uuid("feedback_id").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    guestActorId: uuid("guest_actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "votes_feedback_workspace_fk",
      columns: [table.feedbackId, table.workspaceId],
      foreignColumns: [feedback.id, feedback.workspaceId],
    }).onDelete("cascade"),
    foreignKey({
      name: "votes_guest_actor_workspace_fk",
      columns: [table.guestActorId, table.workspaceId],
      foreignColumns: [guestActors.id, guestActors.workspaceId],
    }).onDelete("cascade"),
    uniqueIndex("votes_feedback_user_unique")
      .on(table.feedbackId, table.userId)
      .where(sql`${table.userId} is not null`),
    uniqueIndex("votes_feedback_guest_actor_unique")
      .on(table.feedbackId, table.guestActorId)
      .where(sql`${table.guestActorId} is not null`),
    index("votes_feedback_id_idx").on(table.feedbackId),
    index("votes_user_id_idx").on(table.userId),
    check("votes_single_actor_check", sql`num_nonnulls(${table.userId}, ${table.guestActorId}) = 1`),
  ],
);

export const reactions = pgTable(
  "reactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    feedbackId: uuid("feedback_id"),
    commentId: uuid("comment_id"),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    guestActorId: uuid("guest_actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "reactions_feedback_workspace_fk",
      columns: [table.feedbackId, table.workspaceId],
      foreignColumns: [feedback.id, feedback.workspaceId],
    }).onDelete("cascade"),
    foreignKey({
      name: "reactions_comment_workspace_fk",
      columns: [table.commentId, table.workspaceId],
      foreignColumns: [comments.id, comments.workspaceId],
    }).onDelete("cascade"),
    foreignKey({
      name: "reactions_guest_actor_workspace_fk",
      columns: [table.guestActorId, table.workspaceId],
      foreignColumns: [guestActors.id, guestActors.workspaceId],
    }).onDelete("cascade"),
    uniqueIndex("reactions_feedback_user_unique")
      .on(table.feedbackId, table.userId)
      .where(sql`${table.feedbackId} is not null and ${table.userId} is not null`),
    uniqueIndex("reactions_feedback_guest_actor_unique")
      .on(table.feedbackId, table.guestActorId)
      .where(sql`${table.feedbackId} is not null and ${table.guestActorId} is not null`),
    uniqueIndex("reactions_comment_user_unique")
      .on(table.commentId, table.userId)
      .where(sql`${table.commentId} is not null and ${table.userId} is not null`),
    uniqueIndex("reactions_comment_guest_actor_unique")
      .on(table.commentId, table.guestActorId)
      .where(sql`${table.commentId} is not null and ${table.guestActorId} is not null`),
    index("reactions_feedback_id_idx").on(table.feedbackId),
    index("reactions_comment_id_idx").on(table.commentId),
    check("reactions_single_target_check", sql`num_nonnulls(${table.feedbackId}, ${table.commentId}) = 1`),
    check("reactions_single_actor_check", sql`num_nonnulls(${table.userId}, ${table.guestActorId}) = 1`),
  ],
);

export const follows = pgTable(
  "follows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    feedbackId: uuid("feedback_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "follows_feedback_workspace_fk",
      columns: [table.feedbackId, table.workspaceId],
      foreignColumns: [feedback.id, feedback.workspaceId],
    }).onDelete("cascade"),
    unique("follows_feedback_user_unique").on(table.feedbackId, table.userId),
    index("follows_user_id_idx").on(table.userId),
  ],
);

const attachmentMimeTypes = sql`('image/png', 'image/jpeg', 'image/webp', 'image/gif')`;

export const attachments = pgTable(
  "attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    feedbackId: uuid("feedback_id"),
    commentId: uuid("comment_id"),
    storageKey: text("storage_key").notNull(),
    mimeType: text("mime_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    width: integer("width"),
    height: integer("height"),
    uploadedByUserId: uuid("uploaded_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    guestActorId: uuid("guest_actor_id"),
    status: attachmentStatus("status").notNull().default("pending"),
    attachedAt: timestamp("attached_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    ...timestamps(),
  },
  (table) => [
    foreignKey({
      name: "attachments_feedback_workspace_fk",
      columns: [table.feedbackId, table.workspaceId],
      foreignColumns: [feedback.id, feedback.workspaceId],
    }).onDelete("cascade"),
    foreignKey({
      name: "attachments_comment_workspace_fk",
      columns: [table.commentId, table.workspaceId],
      foreignColumns: [comments.id, comments.workspaceId],
    }).onDelete("cascade"),
    foreignKey({
      name: "attachments_guest_actor_workspace_fk",
      columns: [table.guestActorId, table.workspaceId],
      foreignColumns: [guestActors.id, guestActors.workspaceId],
    }).onDelete("cascade"),
    unique("attachments_storage_key_unique").on(table.storageKey),
    index("attachments_feedback_id_idx").on(table.feedbackId),
    index("attachments_comment_id_idx").on(table.commentId),
    index("attachments_status_expires_at_idx").on(table.status, table.expiresAt),
    check("attachments_mime_type_check", sql`${table.mimeType} in ${attachmentMimeTypes}`),
    check("attachments_byte_size_check", sql`${table.byteSize} > 0 and ${table.byteSize} <= 2097152`),
    check("attachments_single_uploader_check", sql`num_nonnulls(${table.uploadedByUserId}, ${table.guestActorId}) = 1`),
    check(
      "attachments_parent_state_check",
      sql`(${table.status} = 'attached' and num_nonnulls(${table.feedbackId}, ${table.commentId}) = 1 and ${table.attachedAt} is not null) or (${table.status} <> 'attached' and ${table.feedbackId} is null and ${table.commentId} is null and ${table.attachedAt} is null)`,
    ),
  ],
);

export const statusHistory = pgTable(
  "status_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    feedbackId: uuid("feedback_id").notNull(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    previousStatus: feedbackStatus("previous_status"),
    newStatus: feedbackStatus("new_status").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "status_history_feedback_workspace_fk",
      columns: [table.feedbackId, table.workspaceId],
      foreignColumns: [feedback.id, feedback.workspaceId],
    }).onDelete("cascade"),
    index("status_history_feedback_created_at_idx").on(table.feedbackId, table.createdAt),
    check(
      "status_history_changed_check",
      sql`${table.previousStatus} is null or ${table.previousStatus} <> ${table.newStatus}`,
    ),
  ],
);

export const widgetSettings = pgTable(
  "widget_settings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    boardId: uuid("board_id"),
    enabled: boolean("enabled").notNull().default(true),
    details: widgetDetailsMode("details").notNull().default("optional"),
    collectEmail: boolean("collect_email").notNull().default(true),
    collectName: boolean("collect_name").notNull().default(false),
    greeting: text("greeting").notNull().default(""),
    replyTime: widgetReplyTime("reply_time").notNull().default("automatic"),
    submitNotice: boolean("submit_notice").notNull().default(true),
    showChangelog: boolean("show_changelog").notNull().default(true),
    ...timestamps(),
  },
  (table) => [
    foreignKey({
      name: "widget_settings_workspace_fk",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "widget_settings_board_workspace_fk",
      columns: [table.boardId, table.workspaceId],
      foreignColumns: [boards.id, boards.workspaceId],
    }).onDelete("cascade"),
    uniqueIndex("widget_settings_workspace_scope_unique")
      .on(table.workspaceId)
      .where(sql`${table.boardId} is null`),
    uniqueIndex("widget_settings_board_scope_unique")
      .on(table.workspaceId, table.boardId)
      .where(sql`${table.boardId} is not null`),
    check("widget_settings_greeting_length_check", sql`length(${table.greeting}) <= 500`),
  ],
);

export const notificationPreferences = pgTable(
  "notification_preferences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    notificationEmail: text("notification_email"),
    newFeedback: boolean("new_feedback").notNull().default(true),
    feedbackComments: boolean("feedback_comments").notNull().default(true),
    commentReplies: boolean("comment_replies").notNull().default(true),
    commentReactions: boolean("comment_reactions").notNull().default(true),
    feedbackReactions: boolean("feedback_reactions").notNull().default(true),
    statusChanges: boolean("status_changes").notNull().default(true),
    typeChanges: boolean("type_changes").notNull().default(true),
    ...timestamps(),
  },
  (table) => [
    unique("notification_preferences_user_unique").on(table.userId),
    check(
      "notification_preferences_email_normalized_check",
      sql`${table.notificationEmail} is null or ${table.notificationEmail} = lower(${table.notificationEmail})`,
    ),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recipientUserId: uuid("recipient_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    feedbackId: uuid("feedback_id"),
    commentId: uuid("comment_id"),
    eventType: notificationEventType("event_type").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "notifications_feedback_workspace_fk",
      columns: [table.feedbackId, table.workspaceId],
      foreignColumns: [feedback.id, feedback.workspaceId],
    }).onDelete("cascade"),
    foreignKey({
      name: "notifications_comment_workspace_fk",
      columns: [table.commentId, table.workspaceId],
      foreignColumns: [comments.id, comments.workspaceId],
    }).onDelete("cascade"),
    unique("notifications_dedupe_key_unique").on(table.dedupeKey),
    index("notifications_recipient_created_at_idx").on(table.recipientUserId, table.createdAt),
    index("notifications_recipient_read_at_idx").on(table.recipientUserId, table.readAt),
  ],
);

export const integrationConnections = pgTable(
  "integration_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    provider: integrationProvider("provider").notNull(),
    scope: integrationScope("scope").notNull().default("workspace"),
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "cascade" }),
    authorizationState: integrationAuthorizationState("authorization_state")
      .notNull()
      .default("disconnected"),
    encryptedSecretRef: text("encrypted_secret_ref"),
    allowedChannels: jsonb("allowed_channels").$type<string[]>().notNull().default([]),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("integration_connections_workspace_provider_unique")
      .on(table.workspaceId, table.provider)
      .where(sql`${table.scope} = 'workspace'`),
    uniqueIndex("integration_connections_personal_provider_unique")
      .on(table.workspaceId, table.provider, table.ownerUserId)
      .where(sql`${table.scope} = 'personal'`),
    index("integration_connections_workspace_idx").on(table.workspaceId),
    check(
      "integration_connections_owner_scope_check",
      sql`(${table.scope} = 'personal' and ${table.ownerUserId} is not null) or (${table.scope} = 'workspace' and ${table.ownerUserId} is null)`,
    ),
  ],
);

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    status: jobStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    runAt: timestamp("run_at", { withTimezone: true }).notNull().defaultNow(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lastError: text("last_error"),
    dedupeKey: text("dedupe_key"),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("jobs_dedupe_key_unique")
      .on(table.dedupeKey)
      .where(sql`${table.dedupeKey} is not null`),
    index("jobs_status_run_at_idx").on(table.status, table.runAt),
    check("jobs_attempts_check", sql`${table.attempts} >= 0 and ${table.attempts} <= ${table.maxAttempts}`),
    check("jobs_max_attempts_check", sql`${table.maxAttempts} > 0`),
  ],
);

export const clerkWebhookEvents = pgTable("clerk_webhook_events", {
  eventId: text("event_id").primaryKey(),
  eventType: text("event_type").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  processedAt: timestamp("processed_at", { withTimezone: true }),
});

/** Fixed windows are atomically incremented across application instances. */
export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull().default(0),
  expiresAt: timestamp('expires_at', {withTimezone:true}).notNull(),
}, table=>[index('rate_limits_expiry_idx').on(table.expiresAt)]);

export const tags = pgTable("tags", {
 id: uuid("id").primaryKey().defaultRandom(),
 workspaceId: uuid("workspace_id").notNull().references(()=>workspaces.id,{onDelete:"cascade"}),
 name: text("name").notNull(),
 ...timestamps(),
},table=>[
 unique("tags_id_workspace_unique").on(table.id,table.workspaceId),
 uniqueIndex("tags_workspace_name_unique").on(table.workspaceId,sql`lower(${table.name})`),
 check("tags_name_check",sql`length(trim(${table.name})) between 1 and 32`),
]);
export const feedbackTags = pgTable("feedback_tags", {
 workspaceId: uuid("workspace_id").notNull(),
 feedbackId: uuid("feedback_id").notNull(),
 tagId: uuid("tag_id").notNull(),
},table=>[
 primaryKey({columns:[table.feedbackId,table.tagId]}),
 foreignKey({columns:[table.feedbackId,table.workspaceId],foreignColumns:[feedback.id,feedback.workspaceId]}).onDelete("cascade"),
 foreignKey({columns:[table.tagId,table.workspaceId],foreignColumns:[tags.id,tags.workspaceId]}).onDelete("cascade"),
 index("feedback_tags_workspace_tag_idx").on(table.workspaceId,table.tagId),
]);

export const workspaceSubscriptions = pgTable('workspace_subscriptions', {
 workspaceId:uuid('workspace_id').primaryKey().references(()=>workspaces.id,{onDelete:'cascade'}),
 customerId:text('customer_id'),subscriptionId:text('subscription_id').unique(),
 status:text('status').notNull().default('none'),interval:text('interval').notNull().default('monthly'),
 trialUsed:boolean('trial_used').notNull().default(false),trialEnd:timestamp('trial_end',{withTimezone:true}),
 prepaidUntil:timestamp('prepaid_until',{withTimezone:true}),prepaidInterval:text('prepaid_interval'),
 periodEnd:timestamp('period_end',{withTimezone:true}),cancelAtPeriodEnd:boolean('cancel_at_period_end').notNull().default(false),
 ...timestamps(),
});
export const billingCheckouts = pgTable('billing_checkouts', {
 id:uuid('id').primaryKey().defaultRandom(),workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 productId:text('product_id').notNull(),interval:text('interval').notNull(),status:text('status').notNull().default('creating'),
 mode:text('mode').notNull().default('subscription'),amount:text('amount'),paymentId:text('payment_id').unique(),paidAt:timestamp('paid_at',{withTimezone:true}),accessUntil:timestamp('access_until',{withTimezone:true}),
 checkoutId:text('checkout_id').unique(),checkoutUrl:text('checkout_url'),expiresAt:timestamp('expires_at',{withTimezone:true}).notNull(),
 ...timestamps(),
},table=>[index('billing_checkouts_workspace_idx').on(table.workspaceId),uniqueIndex('billing_checkouts_one_pending').on(table.workspaceId).where(sql`${table.status} in ('creating','open')`)]);
export const billingWebhookEvents = pgTable('billing_webhook_events', {
 id:text('id').primaryKey(),type:text('type').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
});
// No workspace/user cascade: deleting a workspace must not reset trial eligibility.
export const billingTrialClaims = pgTable('billing_trial_claims', {
 subject:text('subject').primaryKey(),
 checkoutAttemptId:uuid('checkout_attempt_id').references(()=>billingCheckouts.id,{onDelete:'set null'}),
 usedAt:timestamp('used_at',{withTimezone:true}),
 expiresAt:timestamp('expires_at',{withTimezone:true}).notNull(),
 ...timestamps(),
});


// Conversation capabilities are independent of public feedback visitor tokens.
export const chatSettings = pgTable("chat_settings", {
  workspaceId: uuid("workspace_id").primaryKey().references(() => workspaces.id, {onDelete:"cascade"}),
  enabled: boolean("enabled").notNull().default(false),
  operations: jsonb("operations").$type<ChatOperations>().notNull().default(defaultOperations),
  slackEscalations: boolean("slack_escalations").notNull().default(true),
  slackFollowups: boolean("slack_followups").notNull().default(true),
  slackFeedback: boolean("slack_feedback").notNull().default(false),
  slackStatuses: boolean("slack_statuses").notNull().default(false),
  ...timestamps(),
}).enableRLS();
export const chatWebsites = pgTable("chat_websites", {
 workspaceId:uuid("workspace_id").primaryKey().references(()=>workspaces.id,{onDelete:"cascade"}),
 documentationUrl:text("documentation_url"),documentationPages:jsonb("documentation_pages").$type<{url:string;title:string;text:string}[]>().notNull().default([]),documentationSyncedAt:timestamp("documentation_synced_at",{withTimezone:true}),
 url:text("url").notNull().default(""),pages:jsonb("pages").$type<{url:string;title:string;text:string}[]>().notNull().default([]),
 syncedAt:timestamp("synced_at",{withTimezone:true}).notNull().defaultNow(),
 ...timestamps(),
}).enableRLS();
export const chatFaqs = pgTable("chat_faqs", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, {onDelete:"cascade"}),
  question: text("question").notNull(), answer: text("answer").notNull(), ...timestamps(),
}, t => [index("chat_faqs_workspace_idx").on(t.workspaceId), check("chat_faq_lengths",sql`length(${t.question}) between 1 and 200 and length(${t.answer}) between 1 and 3000`)]).enableRLS();
export const conversations = pgTable("conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id,{onDelete:"cascade"}),
  tokenHash: text("token_hash").notNull(), email: text("email"), visitorName: text("visitor_name"),
  status: text("status").$type<"open"|"escalated"|"resolved">().notNull().default("open"),
  mode: text("mode").$type<"ai"|"human">().notNull().default("ai"),
  lastActivityAt: timestamp("last_activity_at",{withTimezone:true}).notNull().defaultNow(),
  preview: text("preview").notNull().default(""),
  topicIds: jsonb("topic_ids").$type<string[]>().notNull().default([]),
  unread: boolean("unread").notNull().default(false),
  teamReadSequence: bigint("team_read_sequence",{mode:"number"}).notNull().default(0),
  visitorReadSequence: bigint("visitor_read_sequence",{mode:"number"}).notNull().default(0),
  generationId: uuid("generation_id"), generationExpiresAt: timestamp("generation_expires_at",{withTimezone:true}),
  ...timestamps(),
}, t => [unique("conversations_id_workspace_unique").on(t.id,t.workspaceId),unique("conversations_token_unique").on(t.tokenHash),index("conversations_inbox_idx").on(t.workspaceId,t.status,t.lastActivityAt),check("conversations_status_check",sql`${t.status} in ('open','escalated','resolved')`),check("conversations_mode_check",sql`${t.mode} in ('ai','human')`)]).enableRLS();
export const chatMessages = pgTable("chat_messages", {
  sequence: bigserial("sequence",{mode:"number"}).notNull(),
  id: uuid("id").primaryKey().defaultRandom(), workspaceId: uuid("workspace_id").notNull(),
  conversationId: uuid("conversation_id").notNull(),
  role: text("role").$type<"visitor"|"assistant"|"team">().notNull(),
  body: text("body").notNull(), requestId: uuid("request_id").notNull(),
  sourceIds: jsonb("source_ids").$type<string[]>().notNull().default([]),
  suggestion: jsonb("suggestion").$type<{title:string;description:string;feedbackId?:string}|null>(),
  authorUserId: uuid("author_user_id").references(()=>users.id,{onDelete:"set null"}),
  createdAt: timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[foreignKey({columns:[t.conversationId,t.workspaceId],foreignColumns:[conversations.id,conversations.workspaceId]}).onDelete("cascade"),unique("chat_messages_request_role_unique").on(t.conversationId,t.requestId,t.role),index("chat_messages_cursor_idx").on(t.conversationId,t.sequence),check("chat_messages_role_check",sql`${t.role} in ('visitor','assistant','team')`),check("chat_messages_body_length",sql`length(${t.body}) between 1 and 4000`)]).enableRLS();
export const conversationFeedback = pgTable("conversation_feedback", {
 workspaceId:uuid("workspace_id").notNull(),conversationId:uuid("conversation_id").notNull(),feedbackId:uuid("feedback_id").notNull(),
 createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[primaryKey({columns:[t.conversationId,t.feedbackId]}),foreignKey({columns:[t.conversationId,t.workspaceId],foreignColumns:[conversations.id,conversations.workspaceId]}).onDelete("cascade"),foreignKey({columns:[t.feedbackId,t.workspaceId],foreignColumns:[feedback.id,feedback.workspaceId]}).onDelete("cascade")]).enableRLS();

export const chatUploads = pgTable('chat_uploads', {
 id:uuid('id').primaryKey().defaultRandom(), workspaceId:uuid('workspace_id').notNull(), conversationId:uuid('conversation_id').notNull(),
 uploaderUserId:uuid('uploader_user_id').references(()=>users.id,{onDelete:'set null'}),
 storageKey:text('storage_key').notNull(),requestId:uuid('request_id'),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[foreignKey({columns:[t.conversationId,t.workspaceId],foreignColumns:[conversations.id,conversations.workspaceId]}).onDelete('cascade'),index('chat_uploads_request_idx').on(t.conversationId,t.requestId)]).enableRLS();
export const slackThreads = pgTable('slack_threads', {
 id:uuid('id').primaryKey().defaultRandom(),workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 connectionId:uuid('connection_id').notNull().references(()=>integrationConnections.id,{onDelete:'cascade'}),
 channel:text('channel').notNull(),threadTs:text('thread_ts').notNull(),
 conversationId:uuid('conversation_id'),feedbackId:uuid('feedback_id'),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[unique('slack_threads_channel_ts_unique').on(t.connectionId,t.channel,t.threadTs),uniqueIndex('slack_threads_conversation_unique').on(t.connectionId,t.conversationId),uniqueIndex('slack_threads_feedback_unique').on(t.connectionId,t.feedbackId),check('slack_threads_one_target',sql`num_nonnulls(${t.conversationId},${t.feedbackId})=1`)]).enableRLS();

export const operatorPresence = pgTable("operator_presence", {
 workspaceId:uuid("workspace_id").notNull().references(()=>workspaces.id,{onDelete:"cascade"}),
 userId:uuid("user_id").notNull().references(()=>users.id,{onDelete:"cascade"}),
 appSeenAt:timestamp("app_seen_at",{withTimezone:true}),
 slackCheckedAt:timestamp("slack_checked_at",{withTimezone:true}),
 slackOnline:boolean("slack_online").notNull().default(false),
 slackUserId:text("slack_user_id"),slackConnectionVersion:text("slack_connection_version"),
},t=>[primaryKey({columns:[t.workspaceId,t.userId]})]).enableRLS();

// A verified address is bound to one resource and requester, never a global
// claim inferred from another anonymous visitor's matching email string.
export const guestEmailVerifications=pgTable('guest_email_verifications',{
 id:uuid('id').primaryKey().defaultRandom(),
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 kind:text('kind').$type<'feedback'|'chat'>().notNull(),
 subjectId:uuid('subject_id').notNull(),
 requesterHash:text('requester_hash').notNull(),
 email:text('email').notNull(),
 tokenHash:text('token_hash').notNull(),
 expiresAt:timestamp('expires_at',{withTimezone:true}).notNull(),
 verifiedAt:timestamp('verified_at',{withTimezone:true}),
 ...timestamps(),
},t=>[unique('guest_email_subject_unique').on(t.workspaceId,t.kind,t.subjectId),index('guest_email_token_idx').on(t.tokenHash),check('guest_email_kind_check',sql`${t.kind} in ('feedback','chat')`)]).enableRLS();

export const voterEmailOptouts=pgTable('voter_email_optouts',{
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 email:text('email').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[primaryKey({columns:[t.workspaceId,t.email]})]).enableRLS();

// Launch-gated integrations use separate storage so existing Slack installs stay intact.
export const connectedApps=pgTable('connected_apps',{
 id:uuid('id').primaryKey().defaultRandom(),workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 provider:text('provider').notNull().$type<'linear'|'discord'>(),externalId:text('external_id').notNull(),label:text('label').notNull(),
 encryptedCredentials:text('encrypted_credentials'),settings:jsonb('settings').$type<Record<string,unknown>>().notNull().default({}),
 connected:boolean('connected').notNull().default(true),createdByUserId:uuid('created_by_user_id').references(()=>users.id,{onDelete:'set null'}),...timestamps(),
},t=>[unique('connected_apps_workspace_provider_unique').on(t.workspaceId,t.provider),check('connected_apps_provider_check',sql`${t.provider} in ('linear','discord')`)]).enableRLS();
export const linearIssueLinks=pgTable('linear_issue_links',{
 id:uuid('id').primaryKey().defaultRandom(),workspaceId:uuid('workspace_id').notNull(),connectionId:uuid('connection_id').notNull().references(()=>connectedApps.id,{onDelete:'cascade'}),
 feedbackId:uuid('feedback_id').notNull(),issueId:text('issue_id').notNull(),identifier:text('identifier').notNull(),url:text('url').notNull(),syncedAt:timestamp('synced_at',{withTimezone:true}),...timestamps(),
},t=>[foreignKey({columns:[t.feedbackId,t.workspaceId],foreignColumns:[feedback.id,feedback.workspaceId]}).onDelete('cascade'),unique('linear_issue_feedback_unique').on(t.connectionId,t.feedbackId),unique('linear_issue_external_unique').on(t.connectionId,t.issueId)]).enableRLS();
export const discordIdentities=pgTable('discord_identities',{
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),userId:uuid('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),discordUserId:text('discord_user_id').notNull(),
},t=>[primaryKey({columns:[t.workspaceId,t.userId]}),unique('discord_identity_external_unique').on(t.workspaceId,t.discordUserId)]).enableRLS();
export const discordDeliveries=pgTable('discord_deliveries',{
 id:uuid('id').primaryKey().defaultRandom(),workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),connectionId:uuid('connection_id').notNull().references(()=>connectedApps.id,{onDelete:'cascade'}),
 eventKey:text('event_key').notNull(),messageId:text('message_id').notNull(),channelId:text('channel_id').notNull(),conversationId:uuid('conversation_id'),feedbackId:uuid('feedback_id'),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[unique('discord_delivery_event_unique').on(t.connectionId,t.eventKey),unique('discord_delivery_message_unique').on(t.connectionId,t.messageId),foreignKey({columns:[t.feedbackId,t.workspaceId],foreignColumns:[feedback.id,feedback.workspaceId]}).onDelete('cascade'),foreignKey({columns:[t.conversationId,t.workspaceId],foreignColumns:[conversations.id,conversations.workspaceId]}).onDelete('cascade'),check('discord_delivery_target_check',sql`num_nonnulls(${t.feedbackId},${t.conversationId})=1`)]).enableRLS();

/** One manually configured GitHub repository webhook per workspace. */
export const githubChangelogConnections=pgTable('github_changelog_connections',{
 id:uuid('id').primaryKey().defaultRandom(),workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 repository:text('repository').notNull(),encryptedSecret:text('encrypted_secret').notNull(),createdByUserId:uuid('created_by_user_id').references(()=>users.id,{onDelete:'set null'}),...timestamps(),
},t=>[unique('github_changelog_workspace_unique').on(t.workspaceId)]).enableRLS();
export const githubChangelogReceipts=pgTable('github_changelog_receipts',{
 connectionId:uuid('connection_id').notNull().references(()=>githubChangelogConnections.id,{onDelete:'cascade'}),pullRequestId:text('pull_request_id').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[primaryKey({columns:[t.connectionId,t.pullRequestId]})]).enableRLS();

/** GitHub App installations are bound to one workspace and one selected repository. */
export const githubAppChangelogConnections=pgTable('github_app_changelog_connections',{
 id:uuid('id').primaryKey().defaultRandom(),workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 installationId:text('installation_id').notNull(),repositoryId:text('repository_id').notNull(),repository:text('repository').notNull(),
 createdByUserId:uuid('created_by_user_id').references(()=>users.id,{onDelete:'set null'}),...timestamps(),
},t=>[unique('github_app_changelog_workspace_unique').on(t.workspaceId),unique('github_app_changelog_installation_unique').on(t.installationId)]).enableRLS();
export const githubAppChangelogReceipts=pgTable('github_app_changelog_receipts',{
 connectionId:uuid('connection_id').notNull().references(()=>githubAppChangelogConnections.id,{onDelete:'cascade'}),pullRequestId:text('pull_request_id').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[primaryKey({columns:[t.connectionId,t.pullRequestId]})]).enableRLS();

/** Explicit workspace consent for independently scoped AI processing. */
export const workspaceAiSettings=pgTable('workspace_ai_settings',{
 workspaceId:uuid('workspace_id').primaryKey().references(()=>workspaces.id,{onDelete:'cascade'}),
 feedbackEnabled:boolean('feedback_enabled').notNull().default(false),
 githubEnabled:boolean('github_enabled').notNull().default(false),
 pulseEnabled:boolean('pulse_enabled').notNull().default(false),
 updatedByUserId:uuid('updated_by_user_id').references(()=>users.id,{onDelete:'set null'}),...timestamps(),
}).enableRLS();

export const workspaceWeeklySummaries=pgTable('workspace_weekly_summaries',{
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 weekStart:timestamp('week_start',{withTimezone:true}).notNull(),
 points:jsonb('points').$type<string[]>().notNull().default([]),
 count:integer('count').notNull().default(0),truncated:boolean('truncated').notNull().default(false),
 source:text('source').notNull().default('legacy'),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[primaryKey({columns:[t.workspaceId,t.weekStart]}),check('weekly_summary_count_check',sql`${t.count} >= 0`)]).enableRLS();

export const feedbackAiSuggestions=pgTable('feedback_ai_suggestions',{
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 feedbackId:uuid('feedback_id').notNull(),
 category:text('category').$type<'feedback'|'bug'|'feature_request'|'question'>().notNull(),
 tagIds:jsonb('tag_ids').$type<string[]>().notNull().default([]),
 sourceUpdatedAt:timestamp('source_updated_at',{withTimezone:true}).notNull(),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[primaryKey({columns:[t.workspaceId,t.feedbackId]}),foreignKey({columns:[t.feedbackId,t.workspaceId],foreignColumns:[feedback.id,feedback.workspaceId]}).onDelete('cascade'),check('feedback_ai_suggestion_category_check',sql`${t.category} in ('feedback','bug','feature_request','question')`)]).enableRLS();

export const mcpDraftProposals=pgTable('mcp_draft_proposals',{
 id:uuid('id').primaryKey().defaultRandom(),
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 authorUserId:uuid('author_user_id').references(()=>users.id,{onDelete:'set null'}),
 title:text('title').notNull(),body:text('body').notNull(),feedbackIds:jsonb('feedback_ids').$type<string[]>().notNull().default([]),
 status:text('status').$type<'pending'|'approved'|'rejected'>().notNull().default('pending'),
 changelogId:uuid('changelog_id').references(()=>changelogEntries.id,{onDelete:'set null'}),
 ...timestamps(),
},t=>[index('mcp_draft_proposals_workspace_status_idx').on(t.workspaceId,t.status,t.createdAt),check('mcp_draft_proposal_status_check',sql`${t.status} in ('pending','approved','rejected')`),check('mcp_draft_proposal_title_check',sql`length(${t.title}) between 1 and 120`),check('mcp_draft_proposal_body_check',sql`length(${t.body}) between 1 and 5000`)]).enableRLS();

/** Agent-authored public replies require an explicit workspace admin review. */
export const mcpReplyProposals=pgTable('mcp_reply_proposals',{
 id:uuid('id').primaryKey().defaultRandom(),
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 feedbackId:uuid('feedback_id').notNull(),
 authorUserId:uuid('author_user_id').references(()=>users.id,{onDelete:'set null'}),
 body:text('body').notNull(),
 status:text('status').$type<'pending'|'approved'|'rejected'>().notNull().default('pending'),
 ...timestamps(),
},t=>[foreignKey({columns:[t.feedbackId,t.workspaceId],foreignColumns:[feedback.id,feedback.workspaceId]}).onDelete('cascade'),index('mcp_reply_proposals_target_idx').on(t.workspaceId,t.feedbackId,t.status),check('mcp_reply_proposal_status_check',sql`${t.status} in ('pending','approved','rejected')`),check('mcp_reply_proposal_body_check',sql`length(${t.body}) between 1 and 5000`)]).enableRLS();

/** First consented analytics observation per board; distinct from installation state. */
export const analyticsWidgetInstalls=pgTable('analytics_widget_installs',{
 boardId:uuid('board_id').primaryKey(),
 workspaceId:uuid('workspace_id').notNull(),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[foreignKey({columns:[t.boardId,t.workspaceId],foreignColumns:[boards.id,boards.workspaceId]}).onDelete('cascade')]).enableRLS();

/** Lens is per-workspace and off until an admin turns it on; retention drives report expiry. */
export const lensSettings=pgTable('lens_settings',{
 workspaceId:uuid('workspace_id').primaryKey().references(()=>workspaces.id,{onDelete:'cascade'}),
 enabled:boolean('enabled').notNull().default(false),
 screenshotEnabled:boolean('screenshot_enabled').notNull().default(true),
 consoleEnabled:boolean('console_enabled').notNull().default(true),
 networkEnabled:boolean('network_enabled').notNull().default(true),
 replayEnabled:boolean('replay_enabled').notNull().default(false),
 replayDefaultChecked:boolean('replay_default_checked').notNull().default(false),
 replayRetentionDays:integer('replay_retention_days').notNull().default(30),
 maskSelectors:jsonb('mask_selectors').$type<string[]>().notNull().default([]),
 retentionDays:integer('retention_days').notNull().default(90),
 ...timestamps(),
},t=>[check('lens_settings_retention_check',sql`${t.retentionDays} between 1 and 365`),check('lens_settings_replay_retention_check',sql`${t.replayRetentionDays} between 1 and 365`),check('lens_settings_mask_selectors_check',sql`jsonb_typeof(${t.maskSelectors}) = 'array' and jsonb_array_length(${t.maskSelectors}) <= 50`)]).enableRLS();

/** One technical capture per bug report. Deleting the request removes the report with it. */
export const lensReports=pgTable('lens_reports',{
 id:uuid('id').primaryKey().defaultRandom(),
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 feedbackId:uuid('feedback_id').notNull(),
 pageUrl:text('page_url').notNull(),
 pagePath:text('page_path').notNull(),
 viewportW:integer('viewport_w').notNull(),
 viewportH:integer('viewport_h').notNull(),
 userAgent:text('user_agent'),
 selector:text('selector'),
 elementText:text('element_text'),
 screenshotKey:text('screenshot_key'),
 elementBox:jsonb('element_box').$type<{x:number;y:number;width:number;height:number}>(),
 release:text('release'),
 consoleErrors:jsonb('console_errors').$type<string[]>().notNull().default([]),
 networkFailures:jsonb('network_failures').$type<{method:string;path:string;status:number;durationMs:number}[]>().notNull().default([]),
 fingerprint:text('fingerprint').notNull(),
 reporterKey:text('reporter_key'),
 reporterName:text('reporter_name'),
 visitorLabel:text('visitor_label'),
 consentTechnical:boolean('consent_technical').notNull().default(false),
 expiresAt:timestamp('expires_at',{withTimezone:true}).notNull(),
 ...timestamps(),
},t=>[
 unique('lens_reports_id_workspace_unique').on(t.id,t.workspaceId),
 foreignKey({name:'lens_reports_feedback_fk',columns:[t.feedbackId,t.workspaceId],foreignColumns:[feedback.id,feedback.workspaceId]}).onDelete('cascade'),
 index('lens_reports_workspace_created_at_idx').on(t.workspaceId,t.createdAt),
 index('lens_reports_workspace_fingerprint_idx').on(t.workspaceId,t.fingerprint),
 index('lens_reports_expires_at_idx').on(t.expiresAt),
 check('lens_reports_viewport_check',sql`${t.viewportW} between 1 and 10000 and ${t.viewportH} between 1 and 10000`),
 check('lens_reports_page_url_length_check',sql`length(${t.pageUrl}) between 1 and 2048`),
 check('lens_reports_page_path_length_check',sql`length(${t.pagePath}) between 1 and 512`),
 check('lens_reports_selector_length_check',sql`${t.selector} is null or length(${t.selector}) <= 500`),
 check('lens_reports_element_text_length_check',sql`${t.elementText} is null or length(${t.elementText}) <= 300`),
 check('lens_reports_release_length_check',sql`${t.release} is null or length(${t.release}) <= 64`),
 check('lens_reports_user_agent_length_check',sql`${t.userAgent} is null or length(${t.userAgent}) <= 512`),
 check('lens_reports_console_errors_check',sql`jsonb_typeof(${t.consoleErrors}) = 'array' and jsonb_array_length(${t.consoleErrors}) <= 20`),
 check('lens_reports_network_failures_check',sql`jsonb_typeof(${t.networkFailures}) = 'array' and jsonb_array_length(${t.networkFailures}) <= 20`),
 check('lens_reports_fingerprint_check',sql`length(${t.fingerprint}) = 64`),
 check('lens_reports_reporter_key_check',sql`${t.reporterKey} is null or ${t.reporterKey} ~ '^[0-9a-f]{64}$'`),
 check('lens_reports_reporter_name_check',sql`${t.reporterName} is null or length(${t.reporterName}) <= 80`),
 check('lens_reports_visitor_label_check',sql`${t.visitorLabel} is null or ${t.visitorLabel} ~ '^[0-9a-f]{4}$'`),
]).enableRLS();

export const lensReplays=pgTable('lens_replays',{
 id:uuid('id').primaryKey().defaultRandom(),
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 lensReportId:uuid('lens_report_id'),
 uploadedByUserId:uuid('uploaded_by_user_id').references(()=>users.id,{onDelete:'set null'}),
 guestActorId:uuid('guest_actor_id').references(()=>guestActors.id,{onDelete:'set null'}),
 objectKey:text('object_key').notNull(),
 bytesCompressed:integer('bytes_compressed').notNull(),
 durationMs:integer('duration_ms').notNull(),
 eventCount:integer('event_count').notNull(),
 recorderVersion:text('recorder_version').notNull(),
 maskingProfile:text('masking_profile').notNull(),
 status:text('status').$type<'pending'|'linked'>().notNull().default('pending'),
 expiresAt:timestamp('expires_at',{withTimezone:true}).notNull(),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[
 foreignKey({columns:[t.lensReportId,t.workspaceId],foreignColumns:[lensReports.id,lensReports.workspaceId]}).onDelete('cascade'),
 unique('lens_replays_report_unique').on(t.workspaceId,t.lensReportId),
 unique('lens_replays_object_key_unique').on(t.objectKey),
 index('lens_replays_workspace_expiry_idx').on(t.workspaceId,t.expiresAt),
 check('lens_replays_status_check',sql`(${t.status} = 'pending' and ${t.lensReportId} is null) or (${t.status} = 'linked' and ${t.lensReportId} is not null)`),
 check('lens_replays_size_check',sql`${t.bytesCompressed} between 1 and 2000000`),
 check('lens_replays_duration_check',sql`${t.durationMs} between 0 and 40000`),
 check('lens_replays_event_count_check',sql`${t.eventCount} between 1 and 100000`),
 check('lens_replays_version_check',sql`length(${t.recorderVersion}) between 1 and 64 and length(${t.maskingProfile}) between 1 and 64`),
 check('lens_replays_object_scope_check',sql`${t.objectKey} = 'lens/' || ${t.workspaceId}::text || '/' || ${t.id}::text || '.json.gz'`),
]).enableRLS();

export const pulseDuplicateHints=pgTable('pulse_duplicate_hint',{
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 sourceFeedbackId:uuid('source_feedback_id').notNull(),
 targetFeedbackId:uuid('target_feedback_id').notNull(),
 sourceUpdatedAt:timestamp('source_updated_at',{withTimezone:true,mode:'string'}).notNull(),
 targetUpdatedAt:timestamp('target_updated_at',{withTimezone:true,mode:'string'}).notNull(),
},t=>[
 primaryKey({columns:[t.workspaceId,t.sourceFeedbackId,t.targetFeedbackId]}),
 foreignKey({columns:[t.sourceFeedbackId,t.workspaceId],foreignColumns:[feedback.id,feedback.workspaceId]}).onDelete('cascade'),
 foreignKey({columns:[t.targetFeedbackId,t.workspaceId],foreignColumns:[feedback.id,feedback.workspaceId]}).onDelete('cascade'),
 check('pulse_duplicate_hint_not_self_check',sql`${t.sourceFeedbackId} <> ${t.targetFeedbackId}`),
]).enableRLS();

export const pulseClusters=pgTable('pulse_cluster',{
 id:uuid('id').primaryKey().defaultRandom(),
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 fingerprint:text('fingerprint').notNull(),title:text('title').notNull(),...timestamps(),
},t=>[unique('pulse_cluster_id_workspace_unique').on(t.id,t.workspaceId),unique('pulse_cluster_fingerprint_unique').on(t.workspaceId,t.fingerprint)]).enableRLS();

export const pulseClusterMembers=pgTable('pulse_cluster_member',{
 id:uuid('id').primaryKey().defaultRandom(),
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 clusterId:uuid('cluster_id').notNull(),feedbackId:uuid('feedback_id'),lensReportId:uuid('lens_report_id'),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[
 foreignKey({columns:[t.clusterId,t.workspaceId],foreignColumns:[pulseClusters.id,pulseClusters.workspaceId]}).onDelete('cascade'),
 foreignKey({columns:[t.feedbackId,t.workspaceId],foreignColumns:[feedback.id,feedback.workspaceId]}).onDelete('cascade'),
 foreignKey({columns:[t.lensReportId,t.workspaceId],foreignColumns:[lensReports.id,lensReports.workspaceId]}).onDelete('cascade'),
 check('pulse_cluster_member_source_check',sql`num_nonnulls(${t.feedbackId},${t.lensReportId}) = 1`),
 unique('pulse_cluster_member_feedback_unique').on(t.workspaceId,t.clusterId,t.feedbackId),
 unique('pulse_cluster_member_lens_unique').on(t.workspaceId,t.clusterId,t.lensReportId),
]).enableRLS();

export const pulseScoreSnapshots=pgTable('pulse_score_snapshot',{
 id:uuid('id').primaryKey().defaultRandom(),
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 clusterId:uuid('cluster_id').notNull(),score:doublePrecision('score').notNull(),
 inputs:jsonb('inputs').$type<Record<string,unknown>>().notNull(),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[foreignKey({columns:[t.clusterId,t.workspaceId],foreignColumns:[pulseClusters.id,pulseClusters.workspaceId]}).onDelete('cascade'),index('pulse_score_snapshot_cluster_created_idx').on(t.workspaceId,t.clusterId,t.createdAt)]).enableRLS();

export const pulseDigests=pgTable('pulse_digest',{
 id:uuid('id').primaryKey().defaultRandom(),
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 payload:jsonb('payload').$type<Record<string,unknown>>().notNull(),rendered:text('rendered').notNull().default(''),
 promptVersion:text('prompt_version').notNull(),model:text('model').notNull(),
 status:text('status').$type<'pending'|'completed'|'failed'>().notNull().default('pending'),deliveredAt:timestamp('delivered_at',{withTimezone:true}),deliveryAttempts:integer('delivery_attempts').notNull().default(0),...timestamps(),
},t=>[unique('pulse_digest_id_workspace_unique').on(t.id,t.workspaceId),index('pulse_digest_workspace_created_idx').on(t.workspaceId,t.createdAt),check('pulse_digest_status_check',sql`${t.status} in ('pending','completed','failed')`)]).enableRLS();

const vector=customType<{data:number[];driverData:string}>({dataType:()=>'vector(1536)',toDriver:(value)=>'['+value.join(',')+']',fromDriver:(value)=>value.replace(/^\[/,'').replace(/\]$/,'').split(',').filter(Boolean).map(Number)});

export const pulseEmbeddings=pgTable('pulse_embedding',{
 id:uuid('id').primaryKey().defaultRandom(),
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 feedbackId:uuid('feedback_id').notNull().references(()=>feedback.id,{onDelete:'cascade'}),
 model:text('model').notNull(),
 contentHash:text('content_hash').notNull(),
 embedding:vector('embedding').notNull(),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[unique('pulse_embedding_feedback_unique').on(t.workspaceId,t.feedbackId),index('pulse_embedding_workspace_model_idx').on(t.workspaceId,t.model)]).enableRLS();

export const pulseOverrides=pgTable('pulse_override',{
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 clusterId:uuid('cluster_id').notNull(),effort:integer('effort').$type<1|2|3>().notNull().default(2),
 blocking:boolean('blocking').notNull().default(false),...timestamps(),
},t=>[primaryKey({columns:[t.workspaceId,t.clusterId]}),foreignKey({columns:[t.clusterId,t.workspaceId],foreignColumns:[pulseClusters.id,pulseClusters.workspaceId]}).onDelete('cascade'),check('pulse_override_effort_check',sql`${t.effort} in (1,2,3)`)]).enableRLS();

export const pulseLlmLogs=pgTable('pulse_llm_log',{
 id:uuid('id').primaryKey().defaultRandom(),
 workspaceId:uuid('workspace_id').notNull().references(()=>workspaces.id,{onDelete:'cascade'}),
 digestId:uuid('digest_id').notNull(),month:text('month').notNull(),tokens:integer('tokens').notNull(),
 inputTokens:integer('input_tokens'),outputTokens:integer('output_tokens'),
 status:text('status').$type<'reserved'|'completed'|'failed'>().notNull().default('reserved'),
 model:text('model').notNull(),...timestamps(),
},t=>[
 foreignKey({columns:[t.digestId,t.workspaceId],foreignColumns:[pulseDigests.id,pulseDigests.workspaceId]}).onDelete('cascade'),
 index('pulse_llm_log_workspace_month_idx').on(t.workspaceId,t.month),
 check('pulse_llm_log_month_check',sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
 check('pulse_llm_log_tokens_check',sql`${t.tokens} >= 0 and (${t.inputTokens} is null or ${t.inputTokens} >= 0) and (${t.outputTokens} is null or ${t.outputTokens} >= 0)`),
 check('pulse_llm_log_status_check',sql`${t.status} in ('reserved','completed','failed')`),
]).enableRLS();
