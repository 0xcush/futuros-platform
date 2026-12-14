// Neon HTTP driver + Drizzle. HTTP (not WebSocket) because every call site is a
// short-lived Vercel function: one fetch per query, no pool to warm or leak.
// Construction is lazy and cached per URL so importing this module never needs
// DATABASE_URL (the auth handler decides, via authConfigured(), whether to
// answer 503 before anything here runs).
import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { AuthConfigError, databaseUrl, type Env } from "../auth/env.js";
import * as schema from "./schema/index.js";

export type Db = NeonHttpDatabase<typeof schema>;

export function createDb(url: string): Db {
  return drizzle({ client: neon(url), schema });
}

let cached: { url: string; db: Db } | null = null;

/** The process-wide Db for the pooled runtime URL. Throws AuthConfigError (503)
 *  when DATABASE_URL is unset; never connects until the first query. */
export function getDb(env: Env = process.env): Db {
  const url = databaseUrl(env);
  if (!url) throw new AuthConfigError("DATABASE_URL is not set");
  if (!cached || cached.url !== url) cached = { url, db: createDb(url) };
  return cached.db;
}

/** Test hook: drop the cached instance. */
export function __resetDbForTests(): void {
  cached = null;
}
