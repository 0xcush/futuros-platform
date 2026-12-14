import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { APIError } from "better-auth/api";
import { getCookies } from "better-auth/cookies";
import { __resetDbForTests, createDb } from "../db/client.js";
import {
  __resetAuthForTests,
  assertAuthLocale,
  COOKIE_NAME,
  SESSION_MAX_AGE_SEC,
  SESSION_UPDATE_AGE_SEC,
  createAuth,
  getAuth,
} from "./auth.js";
import type { AuthEmailMessage } from "./email.js";
import { AuthConfigError } from "./env.js";
import { fakeRedis } from "./testing/fake-redis.js";

const SECRET = "0123456789abcdef0123456789abcdef";
const DB_URL = "postgres://futuros:futuros@localhost:5432/futuros";

function build(extraEnv: Record<string, string> = {}, isUserDeleted?: (id: string) => Promise<boolean>) {
  const r = fakeRedis();
  const sent: AuthEmailMessage[] = [];
  const auth = createAuth({
    env: { ...r.env, DATABASE_URL: DB_URL, BETTER_AUTH_SECRET: SECRET, ...extraEnv },
    db: createDb(DB_URL),
    sendEmail: async (m) => {
      sent.push(m);
      return { ok: true, id: "em_1" };
    },
    fetchImpl: r.fetchImpl,
    isUserDeleted,
  });
  return { auth, sent, r };
}

beforeEach(() => {
  __resetAuthForTests();
  __resetDbForTests();
});
afterEach(() => {
  __resetAuthForTests();
  __resetDbForTests();
});

describe("createAuth", () => {
  test("constants match the spec", () => {
    expect(COOKIE_NAME).toBe("futuros.session_token");
    expect(SESSION_MAX_AGE_SEC).toBe(30 * 24 * 60 * 60);
    expect(SESSION_UPDATE_AGE_SEC).toBe(24 * 60 * 60);
  });

  test("GET /api/auth/ok answers without touching the database", async () => {
    const { auth } = build();
    const res = await auth.handler(new Request("http://localhost:5173/api/auth/ok"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  test("session cookie is futuros.session_token via Better Auth default prefix naming (no name override)", () => {
    const { auth } = build();
    const o = auth.options;
    expect(o.advanced?.cookiePrefix).toBe("futuros");
    expect(o.advanced?.cookies?.session_token?.name).toBeUndefined();
    expect(getCookies(o).sessionToken.name).toBe(COOKIE_NAME);
    expect(getCookies(o).sessionToken.name).toBe("futuros.session_token");
    const secure = getCookies(build({ BETTER_AUTH_URL: "https://futuros.xyz" }).auth.options);
    expect(secure.sessionToken.name).toBe("__Secure-futuros.session_token");
  });

  test("options reflect the spec: session ages, plugins, no built-in rate limit", () => {
    const { auth } = build();
    const o = auth.options;
    expect(o.basePath).toBe("/api/auth");
    expect(o.session?.expiresIn).toBe(SESSION_MAX_AGE_SEC);
    expect(o.session?.updateAge).toBe(SESSION_UPDATE_AGE_SEC);
    expect(o.rateLimit?.enabled).toBe(false);
    expect((o.plugins ?? []).map((p) => p.id).sort()).toEqual(["api-key", "email-otp", "magic-link", "organization"]);
    expect(o.socialProviders?.google).toBeUndefined();
    expect(o.account?.accountLinking?.trustedProviders).toEqual(["google"]);
    expect(o.account?.accountLinking?.allowUnlinkingAll).toBe(true); // email code always remains a way in
    expect(o.user?.additionalFields?.locale?.input).toBe(true);
  });

  test("Google is wired only when both halves exist and the kill switch is off", () => {
    expect(build({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "s" }).auth.options.socialProviders?.google).toBeDefined();
    expect(build({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "s", AUTH_GOOGLE_DISABLED: "1" }).auth.options.socialProviders?.google).toBeUndefined();
  });

  test("secure cookies follow the base URL scheme", () => {
    expect(build({ BETTER_AUTH_URL: "https://futuros.xyz" }).auth.options.advanced?.useSecureCookies).toBe(true);
    expect(build().auth.options.advanced?.useSecureCookies).toBe(false);
  });

  test("assertAuthLocale accepts es|en|pt and rejects xx", () => {
    expect(assertAuthLocale("es")).toBe("es");
    expect(assertAuthLocale("en")).toBe("en");
    expect(assertAuthLocale("pt")).toBe("pt");
    expect(() => assertAuthLocale("xx")).toThrow(APIError);
    expect(() => assertAuthLocale("xx")).toThrow(/locale must be es, en, or pt/);
  });

  test("user.update.before rejects locale xx", async () => {
    const { auth } = build();
    const before = auth.options.databaseHooks?.user?.update?.before;
    expect(before).toBeTypeOf("function");
    await expect(before!({ locale: "xx" } as never, undefined as never)).rejects.toThrow(APIError);
    await expect(before!({ locale: "es" } as never, undefined as never)).resolves.toEqual({
      data: { locale: "es" },
    });
  });
});

describe("soft-deleted accounts", () => {
  test("session.create.before refuses a user whose deleted_at is set", async () => {
    const { auth } = build({}, async (id) => id === "u_gone");
    const before = auth.options.databaseHooks?.session?.create?.before;
    expect(before).toBeTypeOf("function");
    await expect(before!({ userId: "u_gone" } as never, undefined as never)).rejects.toThrow(APIError);
    await expect(before!({ userId: "u_ok" } as never, undefined as never)).resolves.toBeUndefined();
  });
});

describe("getAuth", () => {
  test("throws AuthConfigError when unconfigured, caches when configured", () => {
    expect(() => getAuth({})).toThrow(AuthConfigError);
    const env = { DATABASE_URL: DB_URL, BETTER_AUTH_SECRET: SECRET };
    const a = getAuth(env);
    expect(getAuth(env)).toBe(a);
  });
});
