import { expect, test } from "bun:test";
import {
  chatEnabled,
  mcpEnabled,
  scrapeWriteEnabled,
  leverStatus,
  ENV_LEVERS,
  machineAccessEnabled,
  embedTokensEnabled,
} from "./env-levers.js";

test("unset env fails closed for chat/mcp/scrape-write", () => {
  expect(chatEnabled({})).toBe(false);
  expect(mcpEnabled({})).toBe(false);
  expect(scrapeWriteEnabled({})).toBe(false);
});

test("only the string true opens the lever", () => {
  expect(chatEnabled({ CHAT_ENABLED: "true" })).toBe(true);
  expect(chatEnabled({ CHAT_ENABLED: "1" })).toBe(false);
  expect(mcpEnabled({ MCP_ENABLED: "true" })).toBe(true);
  expect(scrapeWriteEnabled({ SCRAPE_WRITE_ENABLED: "true" })).toBe(true);
});

test("lever catalog lists chat/mcp/scrape flags", () => {
  const ids = new Set(ENV_LEVERS.map((l) => l.id));
  expect(ids.has("chat_flag")).toBe(true);
  expect(ids.has("mcp_flag")).toBe(true);
  expect(ids.has("scrape_write")).toBe(true);
  expect(leverStatus({}).every((l) => l.set === false || l.env.some((e) => process.env[e]))).toBe(true);
  for (const id of ["auth_db", "auth_secret", "auth_email", "google_oauth"]) expect(ids.has(id)).toBe(true);
  expect(ENV_LEVERS.length).toBe(23);
  for (const id of ["auth_internal", "embed_tokens"]) expect(ids.has(id)).toBe(true);
});

test("machine access needs the db, the auth secret and an internal secret of 16+ chars", () => {
  const base = { DATABASE_URL: "postgres://x", BETTER_AUTH_SECRET: "s".repeat(32), AUTH_INTERNAL_SECRET: "i".repeat(16) };
  expect(machineAccessEnabled(base)).toBe(true);
  expect(machineAccessEnabled({})).toBe(false);
  expect(machineAccessEnabled({ ...base, AUTH_INTERNAL_SECRET: "short" })).toBe(false);
  expect(machineAccessEnabled({ ...base, DATABASE_URL: "" })).toBe(false);
});

test("embed tokens additionally need the pepper", () => {
  const base = { DATABASE_URL: "postgres://x", BETTER_AUTH_SECRET: "s".repeat(32), AUTH_INTERNAL_SECRET: "i".repeat(16) };
  expect(embedTokensEnabled(base)).toBe(false);
  expect(embedTokensEnabled({ ...base, EMBED_TOKEN_PEPPER: "p".repeat(32) })).toBe(true);
});

test("auth_email is set by either provider key, not only both", () => {
  const set = (env: Record<string, string>) => leverStatus(env).find((l) => l.id === "auth_email")!.set;
  expect(set({ AGENTMAIL_API_KEY: "am_x" })).toBe(true);
  expect(set({ RESEND_API_KEY: "re_x" })).toBe(true);
  expect(set({})).toBe(false);
});
