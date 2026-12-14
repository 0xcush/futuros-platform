// In-process Postgres (PGlite, WASM) with the real migrations applied, for the
// tests that must prove SQL semantics (last-owner guard, atomic leave, detach).
// No network, no DATABASE_URL: it is injected into the stores, so `bun test`
// stays hermetic whether or not a real DATABASE_URL is set in the environment.
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "../../db/client.js";
import * as schema from "../../db/schema/index.js";

export interface TestPg {
  /** Typed as the production Db: the query-builder surface the stores use is the same. */
  db: Db;
  close(): Promise<void>;
}

export async function createTestPg(): Promise<TestPg> {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: join(dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "migrations") });
  return { db: db as unknown as Db, close: () => client.close() };
}

export async function seedUsers(db: Db, ids: string[]): Promise<void> {
  for (const id of ids) {
    await db.insert(schema.user).values({ id, name: `User ${id}`, email: `${id}@example.org` });
  }
}
