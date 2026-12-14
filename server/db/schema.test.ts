import { describe, expect, test } from "bun:test";
import { getTableConfig } from "drizzle-orm/pg-core";
import { account, apikey, auditEvent, civicAction, conversation, embedToken, invitation, investigacionApplicant, investigacionIntake, member, message, organization, savedItem, session, user, userPreference, verification } from "./schema/index.js";

function props(t: Parameters<typeof getTableConfig>[0]): string[] {
  return Object.keys(t).filter((k) => !k.startsWith("_") && typeof (t as Record<string, unknown>)[k] === "object");
}

function dbColumns(t: Parameters<typeof getTableConfig>[0]): string[] {
  return getTableConfig(t).columns.map((c) => c.name);
}

function fkActions(t: Parameters<typeof getTableConfig>[0]): Array<{ to: string; onDelete: string | undefined }> {
  return getTableConfig(t).foreignKeys.map((fk) => ({
    to: getTableConfig(fk.reference().foreignTable).name,
    onDelete: fk.onDelete,
  }));
}

describe("better-auth tables: camelCase properties, snake_case columns", () => {
  test("user carries the two added columns", () => {
    expect(getTableConfig(user).name).toBe("user");
    expect(dbColumns(user)).toEqual([
      "id", "name", "email", "email_verified", "image", "created_at", "updated_at", "locale", "deleted_at",
    ]);
    expect(props(user)).toEqual(expect.arrayContaining(["emailVerified", "createdAt", "updatedAt", "locale", "deletedAt"]));
    const locale = getTableConfig(user).columns.find((c) => c.name === "locale")!;
    expect(locale.notNull).toBe(true);
    expect(String(locale.default)).toBe("es");
  });

  test("session has the organization plugin field and cascades from user", () => {
    expect(dbColumns(session)).toEqual([
      "id", "expires_at", "token", "created_at", "updated_at", "ip_address", "user_agent", "user_id", "active_organization_id",
    ]);
    expect(fkActions(session)).toEqual([{ to: "user", onDelete: "cascade" }]);
  });

  test("account matches the core field list", () => {
    expect(dbColumns(account)).toEqual([
      "id", "account_id", "provider_id", "user_id", "access_token", "refresh_token", "id_token",
      "access_token_expires_at", "refresh_token_expires_at", "scope", "password", "created_at", "updated_at",
    ]);
    expect(fkActions(account)).toEqual([{ to: "user", onDelete: "cascade" }]);
  });

  test("verification stores identifier/value/expiry", () => {
    expect(dbColumns(verification)).toEqual(["id", "identifier", "value", "expires_at", "created_at", "updated_at"]);
  });

  test("organization, member, invitation", () => {
    expect(dbColumns(organization)).toEqual(["id", "name", "slug", "logo", "created_at", "metadata"]);
    expect(dbColumns(member)).toEqual(["id", "organization_id", "user_id", "role", "created_at"]);
    expect(fkActions(member)).toEqual([
      { to: "organization", onDelete: "cascade" },
      { to: "user", onDelete: "cascade" },
    ]);
    expect(dbColumns(invitation)).toEqual([
      "id", "organization_id", "email", "role", "status", "expires_at", "created_at", "inviter_id",
    ]);
    expect(fkActions(invitation)).toEqual([
      { to: "organization", onDelete: "cascade" },
      { to: "user", onDelete: "cascade" },
    ]);
  });

  test("apikey (1.7.8 shape: config_id + reference_id) cascades from user", () => {
    expect(dbColumns(apikey)).toEqual([
      "id", "config_id", "name", "start", "reference_id", "prefix", "key", "refill_interval", "refill_amount",
      "last_refill_at", "enabled", "rate_limit_enabled", "rate_limit_time_window", "rate_limit_max",
      "request_count", "remaining", "last_request", "expires_at", "created_at", "updated_at", "permissions", "metadata",
    ]);
    expect(props(apikey)).toEqual(expect.arrayContaining(["configId", "referenceId", "rateLimitTimeWindow"]));
    expect(fkActions(apikey)).toEqual([{ to: "user", onDelete: "cascade" }]);
  });
});

function indexNames(t: Parameters<typeof getTableConfig>[0]): string[] {
  return getTableConfig(t).indexes.map((i) => i.config.name ?? "").sort();
}

describe("application tables", () => {
  test("conversation: owner set-null, org cascade, visibility check, two indexes", () => {
    expect(dbColumns(conversation)).toEqual([
      "id", "owner_user_id", "organization_id", "title", "visibility", "last_message_at", "created_at", "updated_at", "deleted_at",
    ]);
    expect(fkActions(conversation)).toEqual([
      { to: "user", onDelete: "set null" },
      { to: "organization", onDelete: "cascade" },
    ]);
    expect(indexNames(conversation)).toEqual(["conversation_org_last_message_idx", "conversation_owner_last_message_idx"]);
    const orgIdx = getTableConfig(conversation).indexes.find((i) => i.config.name === "conversation_org_last_message_idx")!;
    expect(orgIdx.config.where).toBeDefined();
    expect(getTableConfig(conversation).checks.map((c) => c.name)).toEqual(["conversation_visibility_org_check"]);
    const vis = getTableConfig(conversation).columns.find((c) => c.name === "visibility")!;
    expect(vis.enumValues).toEqual(["private", "org"]);
  });

  test("message: cascade from conversation, unique (conversation_id, seq)", () => {
    expect(dbColumns(message)).toEqual([
      "id", "conversation_id", "seq", "role", "content", "citations", "viz", "followups", "generation_id", "model", "truncated", "created_at",
    ]);
    expect(fkActions(message)).toEqual([{ to: "conversation", onDelete: "cascade" }]);
    const uniq = getTableConfig(message).indexes.find((i) => i.config.name === "message_conversation_seq_uniq")!;
    expect(uniq.config.unique).toBe(true);
    const role = getTableConfig(message).columns.find((c) => c.name === "role")!;
    expect(role.enumValues).toEqual(["user", "assistant"]);
  });

  test("user_preference: composite pk, cascade", () => {
    expect(dbColumns(userPreference)).toEqual(["user_id", "key", "value", "updated_at"]);
    expect(getTableConfig(userPreference).primaryKeys[0]!.columns.map((c) => c.name)).toEqual(["user_id", "key"]);
    expect(fkActions(userPreference)).toEqual([{ to: "user", onDelete: "cascade" }]);
  });

  test("saved_item: five kinds, owner set-null", () => {
    expect(dbColumns(savedItem)).toEqual([
      "id", "owner_user_id", "organization_id", "kind", "name", "payload", "visibility", "created_at", "updated_at", "deleted_at",
    ]);
    const kind = getTableConfig(savedItem).columns.find((c) => c.name === "kind")!;
    expect(kind.enumValues).toEqual(["watchlist", "explore_view", "compare_pilots", "compare_personas", "portfolio"]);
    expect(fkActions(savedItem)).toEqual([
      { to: "user", onDelete: "set null" },
      { to: "organization", onDelete: "cascade" },
    ]);
  });

  test("civic_action: partial unique one-per-target, (kind, target_id) index", () => {
    expect(dbColumns(civicAction)).toEqual(["id", "user_id", "kind", "target_id", "payload", "created_at", "revoked_at"]);
    expect(fkActions(civicAction)).toEqual([{ to: "user", onDelete: "cascade" }]);
    const names = indexNames(civicAction);
    expect(names).toEqual(["civic_action_kind_target_idx", "civic_action_one_per_target_uniq"]);
    const uniq = getTableConfig(civicAction).indexes.find((i) => i.config.name === "civic_action_one_per_target_uniq")!;
    expect(uniq.config.unique).toBe(true);
    expect(uniq.config.where).toBeDefined();
    const kind = getTableConfig(civicAction).columns.find((c) => c.name === "kind")!;
    expect(kind.enumValues).toEqual(["vote", "amendment", "consensus", "comment", "qvote"]);
  });

  test("audit_event: bigserial, nullable actor set-null, index (actor, created_at desc)", () => {
    expect(dbColumns(auditEvent)).toEqual([
      "id", "actor_user_id", "organization_id", "action", "target", "ip_hash", "ua_class", "meta", "created_at",
    ]);
    expect(fkActions(auditEvent)).toEqual([
      { to: "user", onDelete: "set null" },
      { to: "organization", onDelete: "set null" },
    ]);
    expect(indexNames(auditEvent)).toEqual(["audit_event_actor_created_idx"]);
    const id = getTableConfig(auditEvent).columns.find((c) => c.name === "id")!;
    expect(id.getSQLType()).toBe("bigserial");
  });

  test("embed_token: unique token_hash, owner cascade", () => {
    expect(dbColumns(embedToken)).toEqual([
      "id", "owner_user_id", "organization_id", "token_hash", "label", "scope", "expires_at", "revoked_at", "created_at",
    ]);
    expect(fkActions(embedToken)).toEqual([
      { to: "user", onDelete: "cascade" },
      { to: "organization", onDelete: "set null" },
    ]);
    const hash = getTableConfig(embedToken).columns.find((c) => c.name === "token_hash")!;
    expect(hash.isUnique).toBe(true);
  });
});

describe("investigacion_applicant (/investigacion join form)", () => {
  test("column list, enums and defaults", () => {
    const cfg = getTableConfig(investigacionApplicant);
    expect(cfg.name).toBe("investigacion_applicant");
    expect(dbColumns(investigacionApplicant)).toEqual([
      "id", "name", "email", "whatsapp", "country", "country_other", "institution", "role", "themes", "involvement",
      "availability", "note", "lang", "status", "team_notes", "ip_hash", "ua_class", "created_at", "updated_at",
    ]);
    const col = (n: string) => cfg.columns.find((c) => c.name === n)!;
    expect(col("involvement").enumValues).toEqual(["lead", "support", "either"]);
    expect(col("status").enumValues).toEqual(["new", "contacted", "in_conversation", "confirmed", "declined"]);
    expect(String(col("status").default)).toBe("new");
    expect(String(col("lang").default)).toBe("es");
    expect(col("themes").getSQLType()).toBe("integer[]");
    expect(cfg.columns.some((c) => c.name === "ip" || c.name === "ip_address")).toBe(false);
    expect(fkActions(investigacionApplicant)).toEqual([]);
  });

  test("unique lower(email) plus created_at and (status, created_at) indexes", () => {
    expect(indexNames(investigacionApplicant)).toEqual([
      "investigacion_applicant_created_idx",
      "investigacion_applicant_email_uniq",
      "investigacion_applicant_status_created_idx",
    ]);
    const uniq = getTableConfig(investigacionApplicant).indexes.find((i) => i.config.name === "investigacion_applicant_email_uniq")!;
    expect(uniq.config.unique).toBe(true);
  });
});

describe("investigacion_intake (/investigacion research intake, v3)", () => {
  test("column list, status enum reuse and defaults", () => {
    const cfg = getTableConfig(investigacionIntake);
    expect(cfg.name).toBe("investigacion_intake");
    expect(dbColumns(investigacionIntake)).toEqual([
      "id", "submission_id", "schema_version", "name", "email", "whatsapp", "country", "country_other", "institution",
      "role", "answers", "lang", "status", "team_notes", "ip_hash", "ua_class", "created_at", "notified_at",
    ]);
    const col = (n: string) => cfg.columns.find((c) => c.name === n)!;
    expect(col("id").getSQLType()).toBe("uuid");
    expect(col("submission_id").getSQLType()).toBe("uuid");
    expect(col("submission_id").isUnique).toBe(true);
    expect(col("submission_id").notNull).toBe(true);
    expect(col("answers").getSQLType()).toBe("jsonb");
    expect(col("status").enumValues).toEqual(["new", "contacted", "in_conversation", "confirmed", "declined"]);
    expect(String(col("status").default)).toBe("new");
    expect(String(col("lang").default)).toBe("es");
    // notified_at: null until the team heads-up is claimed (sent once per row)
    expect(col("notified_at").getSQLType()).toBe("timestamp with time zone");
    expect(col("notified_at").notNull).toBe(false);
    expect(col("notified_at").hasDefault).toBe(false);
    expect(cfg.columns.some((c) => c.name === "ip" || c.name === "ip_address")).toBe(false);
    expect(fkActions(investigacionIntake)).toEqual([]);
  });

  test("created_at desc index", () => {
    expect(indexNames(investigacionIntake)).toEqual(["investigacion_intake_created_idx"]);
  });
});
