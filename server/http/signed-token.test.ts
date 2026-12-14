import { expect, test } from "bun:test";
import { cookieHeader, readCookie, signToken, verifyToken } from "./signed-token.js";

const SECRET = "s".repeat(32);
const NOW = 1_800_000_000_000;

test("sign → verify round trip returns the expiry", () => {
  const { token, exp } = signToken({ secret: SECRET, scope: "a|b", ttlSec: 60, now: NOW });
  expect(token).toMatch(/^v1\.\d+\.[A-Za-z0-9_-]+$/);
  expect(exp).toBe(NOW / 1000 + 60);
  expect(verifyToken({ token, secret: SECRET, scope: "a|b", now: NOW })).toBe(exp);
});

test("wrong scope, wrong secret, expiry and tampering are rejected", () => {
  const { token } = signToken({ secret: SECRET, scope: "a", ttlSec: 60, now: NOW });
  expect(verifyToken({ token, secret: SECRET, scope: "b", now: NOW })).toBeNull();
  expect(verifyToken({ token, secret: "t".repeat(32), scope: "a", now: NOW })).toBeNull();
  expect(verifyToken({ token, secret: SECRET, scope: "a", now: NOW + 61_000 })).toBeNull();
  const [v, exp, sig] = token.split(".");
  expect(verifyToken({ token: `${v}.${Number(exp) + 1000}.${sig}`, secret: SECRET, scope: "a", now: NOW })).toBeNull();
  expect(verifyToken({ token: `${v}.${exp}.${sig!.slice(0, -1)}A`, secret: SECRET, scope: "a", now: NOW })).toBeNull();
  for (const bad of [null, undefined, "", "v1", "v2.1.x", "v1.abc.x", "v1.1.2.3"]) {
    expect(verifyToken({ token: bad, secret: SECRET, scope: "a", now: NOW })).toBeNull();
  }
});

test("cookieHeader and readCookie", () => {
  expect(cookieHeader("c", "v", { path: "/p", maxAgeSec: 10, secure: true })).toBe(
    "c=v; HttpOnly; Secure; SameSite=Strict; Path=/p; Max-Age=10",
  );
  expect(cookieHeader("c", "", { path: "/", maxAgeSec: 0, secure: false, sameSite: "Lax" })).toBe(
    "c=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
  );
  expect(readCookie("a=1; c=v1.2.x; d=4", "c")).toBe("v1.2.x");
  expect(readCookie("ac=1", "c")).toBeNull();
  expect(readCookie("c=", "c")).toBeNull();
  expect(readCookie(null, "c")).toBeNull();
});
