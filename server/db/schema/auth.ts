// Better Auth tables, written by hand to the 1.7.8 field lists (core:
// @better-auth/core/db/get-tables; organization + api-key plugins) and then
// reconciled against `bunx auth generate`.
//
// Two naming rules the adapter imposes:
//   • PROPERTY names are camelCase and must equal Better Auth's field names
//     (`emailVerified`, `activeOrganizationId`, `referenceId`): the adapter looks
//     fields up by property key and throws "field does not exist" otherwise.
//   • COLUMN names are snake_case (what `auth generate` emits by default).
// Ids stay Better Auth's default base62 text. Every FK to user/organization is
// therefore text, and every personal row cascades.
import { boolean, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

const ts = { withTimezone: true, mode: "date" } as const;

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", ts).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", ts).notNull().defaultNow(),
  // Added columns.
  locale: text("locale").notNull().default("es"),
  deletedAt: timestamp("deleted_at", ts),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", ts).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", ts).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", ts).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // organization plugin
    activeOrganizationId: text("active_organization_id"),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", ts),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", ts),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", ts).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", ts).notNull().defaultNow(),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", ts).notNull(),
    createdAt: timestamp("created_at", ts).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", ts).notNull().defaultNow(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

export const organization = pgTable("organization", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  logo: text("logo"),
  createdAt: timestamp("created_at", ts).notNull().defaultNow(),
  metadata: text("metadata"),
});

export const member = pgTable(
  "member",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("member"),
    createdAt: timestamp("created_at", ts).notNull().defaultNow(),
  },
  (t) => [index("member_organization_id_idx").on(t.organizationId), index("member_user_id_idx").on(t.userId)],
);

export const invitation = pgTable(
  "invitation",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role"),
    status: text("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", ts).notNull(),
    createdAt: timestamp("created_at", ts).notNull().defaultNow(),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("invitation_organization_id_idx").on(t.organizationId), index("invitation_email_idx").on(t.email)],
);

// @better-auth/api-key 1.7.8: the owner column is `referenceId` (user id with the
// default `references: "user"`), and every key belongs to a `configId`
// ("default" unless the plugin is configured with several configs).
export const apikey = pgTable(
  "apikey",
  {
    id: text("id").primaryKey(),
    configId: text("config_id").notNull().default("default"),
    name: text("name"),
    start: text("start"),
    referenceId: text("reference_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    prefix: text("prefix"),
    key: text("key").notNull(),
    refillInterval: integer("refill_interval"),
    refillAmount: integer("refill_amount"),
    lastRefillAt: timestamp("last_refill_at", ts),
    enabled: boolean("enabled").default(true),
    rateLimitEnabled: boolean("rate_limit_enabled").default(true),
    rateLimitTimeWindow: integer("rate_limit_time_window"),
    rateLimitMax: integer("rate_limit_max"),
    requestCount: integer("request_count").default(0),
    remaining: integer("remaining"),
    lastRequest: timestamp("last_request", ts),
    expiresAt: timestamp("expires_at", ts),
    createdAt: timestamp("created_at", ts).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", ts).notNull().defaultNow(),
    permissions: text("permissions"),
    metadata: text("metadata"),
  },
  (t) => [
    index("apikey_reference_id_idx").on(t.referenceId),
    index("apikey_key_idx").on(t.key),
    index("apikey_config_id_idx").on(t.configId),
  ],
);
