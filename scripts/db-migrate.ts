// `bun run db:migrate` — apply server/db/migrations to the database named by
// DATABASE_URL_UNPOOLED (or DATABASE_URL). Exits 0 and does nothing when
// neither is set, so a static build (Docker tier-1 mirror, a laptop without
// Neon) keeps working.
//
// Also skips unless VERCEL_ENV=production or DB_MIGRATE=1: preview and
// production share one DATABASE_URL, so a preview build must not migrate
// production. VPS data-refresh jobs run prebuild:full without VERCEL_ENV and
// must skip too. Force a local/CI apply with DB_MIGRATE=1.
//
// Any migration error is a hard failure: the build must not deploy code that
// expects columns the database does not have.
import { MIGRATIONS_FOLDER, migrateGate, runMigrations } from "../server/db/migrate.js";

const gate = migrateGate(process.env);
if (!gate.run) {
  if (gate.reason === "no_url") {
    console.log("[db] DATABASE_URL not set; skipping migrations");
  } else {
    console.log(
      "[db] skipping migrations (VERCEL_ENV is not production and DB_MIGRATE≠1; preview/VPS must not migrate shared prod schema)",
    );
  }
  process.exit(0);
}

const started = Date.now();
try {
  await runMigrations(gate.url);
  console.log(`[db] migrations applied from ${MIGRATIONS_FOLDER} in ${Date.now() - started} ms`);
} catch (e) {
  console.error("[db] migration failed:", e instanceof Error ? e.message : String(e));
  process.exit(1);
}
