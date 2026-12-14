// Better Auth's own routes that would bypass the account endpoints' rules must answer 404, and
// the organization / apiKey plugins must be registered exactly once.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { __resetDbForTests, createDb } from "../db/client.js";
import { __resetAuthForTests, createAuth } from "./auth.js";
import { DISABLED_AUTH_PATHS } from "./auth-paths.js";
import { fakeRedis } from "./testing/fake-redis.js";

const SECRET = "0123456789abcdef0123456789abcdef";
const DB_URL = "postgres://futuros:futuros@127.0.0.1:1/futuros";
const ORIGIN = "https://futuros.xyz";

function build() {
  const r = fakeRedis();
  return createAuth({
    env: { ...r.env, DATABASE_URL: DB_URL, BETTER_AUTH_SECRET: SECRET, BETTER_AUTH_URL: ORIGIN },
    db: createDb(DB_URL),
    sendEmail: async () => ({ ok: true, id: "em_1" }),
    fetchImpl: r.fetchImpl,
  });
}

beforeEach(() => {
  __resetAuthForTests();
  __resetDbForTests();
});
afterEach(() => {
  __resetAuthForTests();
  __resetDbForTests();
});

describe("library routes replaced by api/keys and api/orgs/*", () => {
  const MUST_BE_DISABLED = [
    "/api-key/create", // key cap, audit row, owner-scoped listing
    "/api-key/delete", // owner-scoped revoke + audit row in api/keys
    "/organization/remove-member", // last-owner protection, detach step, audit
    "/organization/leave",
    "/organization/delete", // owner only, returns shared rows to owners first
    "/organization/update-member-role", // last-owner protection, audit
    "/organization/invite-member", // throttles, 50-pending cap, awaited mail, audit
    "/organization/create", // per-user daily throttle, audit
    "/organization/update", // slug editable once
  ];

  test("every one is in DISABLED_AUTH_PATHS", () => {
    for (const p of MUST_BE_DISABLED) expect(DISABLED_AUTH_PATHS as readonly string[]).toContain(p);
  });

  for (const path of MUST_BE_DISABLED) {
    test(`POST /api/auth${path} → 404 before touching anything`, async () => {
      const auth = build();
      const res = await auth.handler(
        new Request(`${ORIGIN}/api/auth${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN, cookie: "futuros.session_token=whatever.sig" },
          body: JSON.stringify({ name: "x", keyId: "k", memberIdOrEmail: "u", organizationId: "o", email: "a@b.co", role: "owner" }),
        }),
      );
      expect(res.status).toBe(404);
    });
  }

  test("the invitee's own actions and the reads stay enabled (they are not 404)", async () => {
    const auth = build();
    for (const path of ["/organization/accept-invitation", "/organization/reject-invitation", "/organization/set-active"]) {
      expect(DISABLED_AUTH_PATHS as readonly string[]).not.toContain(path);
      const res = await auth.handler(
        new Request(`${ORIGIN}/api/auth${path}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: "{}" }),
      );
      expect(res.status).not.toBe(404);
    }
  });

  test("server-side auth.api calls are NOT blocked by disabledPaths (our handlers use them)", () => {
    const auth = build();
    expect(typeof (auth.api as unknown as Record<string, unknown>).createApiKey).toBe("function");
    expect(typeof (auth.api as unknown as Record<string, unknown>).verifyApiKey).toBe("function");
  });
});

describe("plugin registration", () => {
  test("organization and apiKey are registered exactly once", () => {
    const ids = (build().options.plugins ?? []).map((p) => p.id);
    expect(ids.filter((i) => i === "organization")).toHaveLength(1);
    expect(ids.filter((i) => i === "api-key")).toHaveLength(1);
    expect(ids).toContain("email-otp");
    expect(ids).toContain("magic-link");
  });

  test("the plugin's own limiter is off: the per-key ceiling is charged at the wall on every request", async () => {
    const { API_KEY_PLUGIN_OPTIONS } = await import("./api-key-plugin.js");
    expect(API_KEY_PLUGIN_OPTIONS.rateLimit.enabled).toBe(false);
    expect(API_KEY_PLUGIN_OPTIONS.defaultPrefix).toBe("ft_live_");
    expect(API_KEY_PLUGIN_OPTIONS.maximumNameLength).toBe(60); // = parseCreateKeyBody's limit, else a 33-char name is a 500
  });
});
