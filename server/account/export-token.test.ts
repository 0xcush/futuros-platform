import { expect, test } from "bun:test";
import { EXPORT_TOKEN_TTL_MS, signExportToken, verifyExportToken } from "./export-token.js";

const SECRET = "s".repeat(40);
const NOW = Date.parse("2026-10-14T12:00:00.000Z");

test("round-trips and expires at 24 h (Review Focus 5)", () => {
  const tok = signExportToken({ uid: "u1", part: 2, exp: NOW + EXPORT_TOKEN_TTL_MS }, SECRET);
  expect(verifyExportToken(tok, SECRET, NOW)).toEqual({ uid: "u1", part: 2, exp: NOW + EXPORT_TOKEN_TTL_MS });
  expect(verifyExportToken(tok, SECRET, NOW + EXPORT_TOKEN_TTL_MS + 1)).toBeNull();
});

test("tampered payload, wrong secret and malformed input are rejected", () => {
  const tok = signExportToken({ uid: "u1", part: 0, exp: NOW + 1000 }, SECRET);
  const [payload, sig] = tok.split(".");
  const forged = Buffer.from(JSON.stringify({ uid: "u2", part: 0, exp: NOW + 1000 })).toString("base64url") + "." + sig;
  expect(verifyExportToken(forged, SECRET, NOW)).toBeNull();
  expect(verifyExportToken(payload + "." + sig.slice(0, -2) + "zz", SECRET, NOW)).toBeNull();
  expect(verifyExportToken(tok, "other".repeat(8), NOW)).toBeNull();
  expect(verifyExportToken("garbage", SECRET, NOW)).toBeNull();
  expect(verifyExportToken("", SECRET, NOW)).toBeNull();
});
