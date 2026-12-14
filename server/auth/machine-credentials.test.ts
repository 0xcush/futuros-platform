// Machine credentials (API keys, embed tokens) as the wall sees them.
// Run with `bun test server/auth/machine-credentials.test.ts`.
import { expect, test } from "bun:test";
import { mintPlaintextKey } from "../access/keys.js";
import {
  internalVerifyOrigin,
  EMBED_TOKEN_RE,
  extractMachineCredential,
  verifyMachineCredential,
} from "./machine-credentials.js";

const KEY = mintPlaintextKey();
const ET = "ft_embed_" + "a".repeat(43);

test("Bearer ft_live_ and X-Api-Key are api_key credentials", () => {
  expect(
    extractMachineCredential(new Request("https://futuros.xyz/api/v1/index.json", { headers: { Authorization: `Bearer ${KEY}` } })),
  ).toEqual({ kind: "api_key", value: KEY });
  expect(
    extractMachineCredential(new Request("https://futuros.xyz/api/mcp", { headers: { "X-Api-Key": KEY } })),
  ).toEqual({ kind: "api_key", value: KEY });
});

test("?et= and X-Embed-Token are embed_token credentials; malformed values are ignored", () => {
  expect(extractMachineCredential(new Request(`https://futuros.xyz/embed/stat?param=salud&et=${ET}`))).toEqual({
    kind: "embed_token",
    value: ET,
  });
  expect(
    extractMachineCredential(new Request("https://futuros.xyz/embed/chart", { headers: { "X-Embed-Token": ET } })),
  ).toEqual({ kind: "embed_token", value: ET });
  expect(extractMachineCredential(new Request("https://futuros.xyz/embed/chart?et=short"))).toBeNull();
  expect(extractMachineCredential(new Request("https://futuros.xyz/embed/chart?et=has%20space%20in%20it%20x"))).toBeNull();
  expect(EMBED_TOKEN_RE.test("a".repeat(129))).toBe(false);
});

test("a Bearer that is not a Futuros key is not a credential (a session cookie is not either)", () => {
  expect(
    extractMachineCredential(new Request("https://futuros.xyz/api/v1/x", { headers: { Authorization: "Bearer sk-not-ours" } })),
  ).toBeNull();
  expect(
    extractMachineCredential(new Request("https://futuros.xyz/api/v1/x", { headers: { cookie: "futuros.session_token=abc.def" } })),
  ).toBeNull();
});

test("internalVerifyOrigin: a preview verifies against itself, production against its domain", () => {
  const prev = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  process.env.VERCEL_PROJECT_PRODUCTION_URL = "futuros.xyz";
  try {
    expect(internalVerifyOrigin({ VERCEL_ENV: "preview", VERCEL_URL: "futuros-abc-0disea.vercel.app" })).toBe("https://futuros-abc-0disea.vercel.app");
    expect(internalVerifyOrigin({ VERCEL_ENV: "production", VERCEL_URL: "futuros-abc-0disea.vercel.app" })).toBe("https://futuros.xyz");
  } finally {
    if (prev === undefined) delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    else process.env.VERCEL_PROJECT_PRODUCTION_URL = prev;
  }
});
