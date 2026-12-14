// drizzle-kit configuration. `generate` and `check` are OFFLINE: they read the
// schema files and the committed migrations folder, never the database, so the
// placeholder URL below keeps both runnable on a laptop and in CI with no
// DATABASE_URL at all. Applying migrations goes through scripts/db-migrate.ts
// (drizzle-orm's programmatic migrator over the Neon HTTP driver), which uses
// the direct (unpooled) connection string as Neon requires for DDL.
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./server/db/schema/index.ts",
  out: "./server/db/migrations",
  dbCredentials: {
    url:
      process.env.DATABASE_URL_UNPOOLED ??
      process.env.DATABASE_URL ??
      "postgres://futuros:futuros@localhost:5432/futuros",
  },
  strict: true,
  verbose: true,
});
