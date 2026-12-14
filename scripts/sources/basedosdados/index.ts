/**
 * Base dos Dados integration — barrel.
 *
 * Read order for a newcomer: README.md → catalog.ts (what we ingest and why) →
 * storage.ts (the keyless path everything actually uses) → graphql.ts (the
 * pre-flight metadata check) → bigquery.ts (the opt-in, credentialed path).
 */
export * from "./types.ts";
export * from "./graphql.ts";
export * from "./storage.ts";
export * from "./catalog.ts";
export * from "./bigquery.ts";
