// Entry point for `bunx auth@1.7.8 generate --config server/auth/auth.cli.ts`
// (schema reconciliation). Never imported by runtime code: it builds
// the instance with placeholder credentials so the CLI can read `auth.options`
// (plugins, additionalFields) without a database or a secret in the shell.
import { createDb } from "../db/client.js";
import { createAuth } from "./auth.js";

const PLACEHOLDER_DB = "postgres://futuros:futuros@localhost:5432/futuros";

export const auth = createAuth({
  env: {
    DATABASE_URL: PLACEHOLDER_DB,
    BETTER_AUTH_SECRET: "cli-only-placeholder-secret-0123456789abcdef",
    BETTER_AUTH_URL: "http://localhost:5173",
  },
  db: createDb(PLACEHOLDER_DB),
  sendEmail: async () => ({ ok: true, id: null }),
});
