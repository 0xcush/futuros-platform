// Application tables and their indexes. Ids are uuid
// (gen_random_uuid()); FKs to Better Auth tables are text because those keep
// Better Auth's base62 ids.
//
// Owner FKs on the two shareable tables are SET NULL, not CASCADE: Postgres
// cannot cascade private rows and keep org rows from one constraint. The account
// purge deletes `visibility = 'private'` rows explicitly before the user row;
// org rows survive with owner null and render as "former member".
import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth.js";

const ts = { withTimezone: true, mode: "date" } as const;

export const itemVisibility = pgEnum("item_visibility", ["private", "org"]);
export const messageRole = pgEnum("message_role", ["user", "assistant"]);
export const savedItemKind = pgEnum("saved_item_kind", [
  "watchlist",
  "explore_view",
  "compare_pilots",
  "compare_personas",
  "portfolio",
]);
export const civicActionKind = pgEnum("civic_action_kind", ["vote", "amendment", "consensus", "comment", "qvote"]);

export const conversation = pgTable(
  "conversation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerUserId: text("owner_user_id").references(() => user.id, { onDelete: "set null" }),
    organizationId: text("organization_id").references(() => organization.id, { onDelete: "cascade" }),
    title: text("title").notNull().default(""),
    visibility: itemVisibility("visibility").notNull().default("private"),
    lastMessageAt: timestamp("last_message_at", ts).notNull().defaultNow(),
    createdAt: timestamp("created_at", ts).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", ts).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", ts),
  },
  (t) => [
    index("conversation_owner_last_message_idx").on(t.ownerUserId, t.lastMessageAt.desc()),
    index("conversation_org_last_message_idx")
      .on(t.organizationId, t.lastMessageAt.desc())
      .where(sql`${t.visibility} = 'org'`),
    check(
      "conversation_visibility_org_check",
      sql`(${t.visibility} = 'private' AND ${t.organizationId} IS NULL) OR (${t.visibility} = 'org' AND ${t.organizationId} IS NOT NULL)`,
    ),
  ],
);

export const message = pgTable(
  "message",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    role: messageRole("role").notNull(),
    content: text("content").notNull(),
    citations: jsonb("citations"),
    viz: jsonb("viz"),
    followups: jsonb("followups"),
    generationId: text("generation_id"),
    model: text("model"),
    truncated: boolean("truncated").notNull().default(false),
    createdAt: timestamp("created_at", ts).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("message_conversation_seq_uniq").on(t.conversationId, t.seq)],
);

export const userPreference = pgTable(
  "user_preference",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
    updatedAt: timestamp("updated_at", ts).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "user_preference_pk", columns: [t.userId, t.key] })],
);

export const savedItem = pgTable(
  "saved_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerUserId: text("owner_user_id").references(() => user.id, { onDelete: "set null" }),
    organizationId: text("organization_id").references(() => organization.id, { onDelete: "cascade" }),
    kind: savedItemKind("kind").notNull(),
    name: text("name").notNull().default(""),
    payload: jsonb("payload").notNull(),
    visibility: itemVisibility("visibility").notNull().default("private"),
    createdAt: timestamp("created_at", ts).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", ts).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", ts),
  },
  (t) => [
    index("saved_item_owner_idx").on(t.ownerUserId, t.kind),
    // Additive: one live private row per user for the singleton kinds
    // (watchlist, compare trays) and one per name for explore views and
    // portfolios. Concurrent first saves from two tabs or a migration racing a
    // click lose to the index and are answered as idempotent success, never 500.
    uniqueIndex("saved_item_singleton_uniq")
      .on(t.ownerUserId, t.kind)
      .where(
        sql`${t.kind} IN ('watchlist', 'compare_pilots', 'compare_personas') AND ${t.visibility} = 'private' AND ${t.deletedAt} IS NULL`,
      ),
    uniqueIndex("saved_item_named_uniq")
      .on(t.ownerUserId, t.kind, t.name)
      .where(sql`${t.kind} IN ('explore_view', 'portfolio') AND ${t.visibility} = 'private' AND ${t.deletedAt} IS NULL`),
    index("saved_item_org_idx").on(t.organizationId, t.kind).where(sql`${t.visibility} = 'org'`),
    check(
      "saved_item_visibility_org_check",
      sql`(${t.visibility} = 'private' AND ${t.organizationId} IS NULL) OR (${t.visibility} = 'org' AND ${t.organizationId} IS NOT NULL)`,
    ),
  ],
);

export const civicAction = pgTable(
  "civic_action",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: civicActionKind("kind").notNull(),
    targetId: text("target_id").notNull(),
    payload: jsonb("payload"),
    createdAt: timestamp("created_at", ts).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", ts),
  },
  (t) => [
    index("civic_action_kind_target_idx").on(t.kind, t.targetId),
    uniqueIndex("civic_action_one_per_target_uniq")
      .on(t.userId, t.kind, t.targetId)
      .where(sql`${t.kind} IN ('vote', 'consensus', 'qvote') AND ${t.revokedAt} IS NULL`),
  ],
);

export const auditEvent = pgTable(
  "audit_event",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    organizationId: text("organization_id").references(() => organization.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    target: text("target"),
    ipHash: text("ip_hash"),
    uaClass: text("ua_class"),
    meta: jsonb("meta"),
    createdAt: timestamp("created_at", ts).notNull().defaultNow(),
  },
  (t) => [index("audit_event_actor_created_idx").on(t.actorUserId, t.createdAt.desc())],
);

export const embedToken = pgTable(
  "embed_token",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").references(() => organization.id, { onDelete: "set null" }),
    tokenHash: text("token_hash").notNull().unique(),
    label: text("label").notNull().default(""),
    scope: jsonb("scope").notNull(),
    expiresAt: timestamp("expires_at", ts).notNull(),
    revokedAt: timestamp("revoked_at", ts),
    createdAt: timestamp("created_at", ts).notNull().defaultNow(),
  },
);

// /investigacion join form (Futuros Institute). One row per applicant email
// (unique on lower(email)); a resubmission updates the row. No raw IP: ip_hash
// is server/scrape/emit.ts hashIp. Written by server/investigacion/store.ts.
export const investigacionInvolvement = pgEnum("investigacion_involvement", ["lead", "support", "either"]);
export const investigacionStatus = pgEnum("investigacion_status", [
  "new",
  "contacted",
  "in_conversation",
  "confirmed",
  "declined",
]);

export const investigacionApplicant = pgTable(
  "investigacion_applicant",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    whatsapp: text("whatsapp").notNull(),
    country: text("country").notNull(),
    countryOther: text("country_other"),
    institution: text("institution").notNull(),
    role: text("role").notNull(),
    themes: integer("themes").array().notNull(),
    involvement: investigacionInvolvement("involvement").notNull(),
    availability: text("availability").notNull(),
    note: text("note"),
    lang: text("lang").notNull().default("es"),
    status: investigacionStatus("status").notNull().default("new"),
    teamNotes: text("team_notes"),
    ipHash: text("ip_hash"),
    uaClass: text("ua_class"),
    createdAt: timestamp("created_at", ts).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", ts).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("investigacion_applicant_email_uniq").on(sql`lower(${t.email})`),
    index("investigacion_applicant_created_idx").on(t.createdAt.desc()),
    index("investigacion_applicant_status_created_idx").on(t.status, t.createdAt),
  ],
);

// /investigacion research intake (schema ia-research-intake-v3), which replaced
// the join form. One row per submission_id (unique): the client mints one id
// per page session and reuses it on retry, so a retried POST never stores a
// second row. Contact columns are typed; the intake answers ride in `answers`
// (the validated payload minus contact, submission_id and schema_version).
// Written by server/investigacion/intake-store.ts. investigacion_applicant
// above stays as it is (0 rows, migration 0002).
export const investigacionIntake = pgTable(
  "investigacion_intake",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    submissionId: uuid("submission_id").notNull().unique(),
    schemaVersion: text("schema_version").notNull(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    whatsapp: text("whatsapp").notNull(),
    country: text("country").notNull(),
    countryOther: text("country_other"),
    institution: text("institution").notNull(),
    role: text("role").notNull(),
    answers: jsonb("answers").notNull(),
    lang: text("lang").notNull().default("es"),
    status: investigacionStatus("status").notNull().default("new"),
    teamNotes: text("team_notes"),
    ipHash: text("ip_hash"),
    uaClass: text("ua_class"),
    createdAt: timestamp("created_at", ts).notNull().defaultNow(),
    /** Set once the team heads-up for this row is claimed; null = not notified yet. */
    notifiedAt: timestamp("notified_at", ts),
  },
  (t) => [index("investigacion_intake_created_idx").on(t.createdAt.desc())],
);

export type NewAuditEvent = typeof auditEvent.$inferInsert;
export type ConversationRow = typeof conversation.$inferSelect;
export type SavedItemRow = typeof savedItem.$inferSelect;
export type InvestigacionApplicantRow = typeof investigacionApplicant.$inferSelect;
export type InvestigacionIntakeRow = typeof investigacionIntake.$inferSelect;
