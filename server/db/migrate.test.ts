import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { MIGRATIONS_FOLDER, migrateGate, migrationUrl, shouldRunMigrations } from "./migrate.js";

const ROOT = join(import.meta.dir, "..", "..");

test("migrationUrl prefers the direct (unpooled) url and is null when unset", () => {
  expect(migrationUrl({})).toBeNull();
  expect(migrationUrl({ DATABASE_URL: "postgres://pooled" })).toBe("postgres://pooled");
  expect(migrationUrl({ DATABASE_URL: "postgres://pooled", DATABASE_URL_UNPOOLED: "postgres://direct" })).toBe(
    "postgres://direct",
  );
});

describe("migration gate (production-only; shared DATABASE_URL across preview/prod)", () => {
  test("shouldRunMigrations only for production or DB_MIGRATE=1", () => {
    expect(shouldRunMigrations({})).toBe(false);
    expect(shouldRunMigrations({ VERCEL_ENV: "preview" })).toBe(false);
    expect(shouldRunMigrations({ VERCEL_ENV: "development" })).toBe(false);
    expect(shouldRunMigrations({ VERCEL_ENV: "production" })).toBe(true);
    expect(shouldRunMigrations({ DB_MIGRATE: "1" })).toBe(true);
    expect(shouldRunMigrations({ VERCEL_ENV: "preview", DB_MIGRATE: "1" })).toBe(true);
    expect(shouldRunMigrations({ DB_MIGRATE: "true" })).toBe(false);
  });

  test("migrateGate skips with no_url when DATABASE_URL unset", () => {
    expect(migrateGate({ VERCEL_ENV: "production" })).toEqual({ run: false, reason: "no_url" });
  });

  test("migrateGate skips with not_production when url set on preview (does not connect)", () => {
    expect(migrateGate({ DATABASE_URL: "postgres://x", VERCEL_ENV: "preview" })).toEqual({
      run: false,
      reason: "not_production",
    });
    expect(migrateGate({ DATABASE_URL: "postgres://x" })).toEqual({ run: false, reason: "not_production" });
  });

  test("migrateGate runs with url when production or DB_MIGRATE=1", () => {
    expect(migrateGate({ DATABASE_URL: "postgres://x", VERCEL_ENV: "production" })).toEqual({
      run: true,
      url: "postgres://x",
    });
    expect(migrateGate({ DATABASE_URL_UNPOOLED: "postgres://direct", DB_MIGRATE: "1" })).toEqual({
      run: true,
      url: "postgres://direct",
    });
  });
});

describe("committed migration", () => {
  const journalPath = join(ROOT, MIGRATIONS_FOLDER, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: Array<{ tag: string }> };

  test("journal has the foundation entry and its sql file exists", () => {
    expect(journal.entries.length).toBeGreaterThanOrEqual(1);
    expect(journal.entries[0]!.tag).toBe("0000_accounts_foundation");
    for (const e of journal.entries) expect(existsSync(join(ROOT, MIGRATIONS_FOLDER, `${e.tag}.sql`))).toBe(true);
  });

  test("foundation sql creates every spec table and the partial unique index", () => {
    const sql = readFileSync(join(ROOT, MIGRATIONS_FOLDER, "0000_accounts_foundation.sql"), "utf8");
    for (const t of [
      "user",
      "session",
      "account",
      "verification",
      "organization",
      "member",
      "invitation",
      "apikey",
      "conversation",
      "message",
      "user_preference",
      "saved_item",
      "civic_action",
      "audit_event",
      "embed_token",
    ]) {
      expect(sql, t).toContain(`CREATE TABLE "${t}"`);
    }
    expect(sql).toMatch(/CREATE UNIQUE INDEX "civic_action_one_per_target_uniq" ON "civic_action" [^;]*WHERE/);
    expect(sql).toMatch(/CREATE INDEX "conversation_org_last_message_idx" ON "conversation" [^;]*WHERE/);
    expect(sql).toContain('"locale" text DEFAULT \'es\' NOT NULL');
    expect(sql).toContain('"deleted_at" timestamp with time zone');
  });
});
