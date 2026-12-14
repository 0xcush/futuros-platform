import { afterEach, beforeEach, expect, test } from "bun:test";
import { __resetDbForTests } from "../server/db/client.js";
import { __resetAuthForTests } from "../server/auth/auth.js";
import { GET, POST, authRequestUrl, config } from "./auth-handler.js";

const ENV_KEYS = ["DATABASE_URL", "DATABASE_URL_UNPOOLED", "BETTER_AUTH_SECRET", "AUTH_SECRET", "BETTER_AUTH_URL", "VERCEL_ENV", "VERCEL_URL", "AUTH_WALL_DISABLED"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  __resetAuthForTests();
  __resetDbForTests();
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  __resetAuthForTests();
  __resetDbForTests();
});

test("config caps the function at 15 s", () => {
  expect(config).toEqual({ maxDuration: 15 });
});

test("503 auth_not_configured when DATABASE_URL / secret are missing (review focus 4)", async () => {
  const res = await GET(new Request("https://futuros.xyz/api/auth/ok"));
  expect(res.status).toBe(503);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(await res.json()).toEqual({ error: "auth_not_configured", message: "Accounts are not configured on this deployment." });
});

test("503 when the secret is 31 chars or the url is whitespace", async () => {
  process.env.DATABASE_URL = "   ";
  process.env.BETTER_AUTH_SECRET = "0123456789abcdef0123456789abcde";
  const res = await POST(new Request("https://futuros.xyz/api/auth/sign-out", { method: "POST" }));
  expect(res.status).toBe(503);
});

test("configured: GET /api/auth/ok reaches better-auth", async () => {
  process.env.DATABASE_URL = "postgres://futuros:futuros@localhost:5432/futuros";
  process.env.BETTER_AUTH_SECRET = "0123456789abcdef0123456789abcdef";
  process.env.BETTER_AUTH_URL = "https://futuros.xyz";
  const res = await GET(new Request("https://futuros.xyz/api/auth/ok"));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});

test("configured: an unknown auth path is a 404 from better-auth, not a crash", async () => {
  process.env.DATABASE_URL = "postgres://futuros:futuros@localhost:5432/futuros";
  process.env.BETTER_AUTH_SECRET = "0123456789abcdef0123456789abcdef";
  const res = await GET(new Request("http://localhost:5173/api/auth/does-not-exist"));
  expect(res.status).toBe(404);
});

test("authRequestUrl restores the multi-segment path from the vercel.json rewrite", () => {
  const u = authRequestUrl("https://futuros.xyz/api/auth-handler?__auth_path=sign-in/email-otp&x=1");
  expect(u.pathname).toBe("/api/auth/sign-in/email-otp");
  expect(u.searchParams.get("x")).toBe("1");
  expect(u.searchParams.has("__auth_path")).toBe(false);
  expect(authRequestUrl("https://futuros.xyz/api/auth/get-session?__auth_path=get-session").pathname).toBe("/api/auth/get-session");
  expect(authRequestUrl("https://futuros.xyz/api/auth-handler?__auth_path=magic-link/verify&token=t").toString())
    .toBe("https://futuros.xyz/api/auth/magic-link/verify?token=t");
});
