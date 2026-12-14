// Programmatic migrator (drizzle-orm, Neon HTTP). Runs from scripts/db-migrate.ts
// during `prebuild:full` on Vercel production and locally via
// `DB_MIGRATE=1 bun run db:migrate`. Uses the DIRECT connection string: Neon
// documents that DDL over the pooled host can fail. Idempotent: drizzle records
// applied migrations in drizzle.__drizzle_migrations and skips them next time.
//
// Gate (orchestrator decision): preview and production share ONE DATABASE_URL
// (no Neon branch per preview), so a preview migrating would apply unmerged
// schema to production. Skip unless VERCEL_ENV=production or DB_MIGRATE=1.
import { migrate } from "drizzle-orm/neon-http/migrator";
import { databaseUrlUnpooled, type Env } from "../auth/env.js";
import { createDb } from "./client.js";

export const MIGRATIONS_FOLDER = "server/db/migrations";

export function migrationUrl(env: Env = process.env): string | null {
  return databaseUrlUnpooled(env);
}

/** True only when migrations are allowed to touch the database. */
export function shouldRunMigrations(env: Env = process.env): boolean {
  return env.VERCEL_ENV === "production" || env.DB_MIGRATE === "1";
}

export type MigrateGate =
  | { run: true; url: string }
  | { run: false; reason: "no_url" | "not_production" };

export function migrateGate(env: Env = process.env): MigrateGate {
  const url = migrationUrl(env);
  if (!url) return { run: false, reason: "no_url" };
  if (!shouldRunMigrations(env)) return { run: false, reason: "not_production" };
  return { run: true, url };
}

export async function runMigrations(url: string, folder: string = MIGRATIONS_FOLDER): Promise<void> {
  await migrate(createDb(url), { migrationsFolder: folder });
}
