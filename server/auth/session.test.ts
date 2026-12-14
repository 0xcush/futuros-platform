// requireUser: one call to Better Auth's server getSession, mapped to a
// small stable shape; null for no session, a soft-deleted user, an
// unconfigured deployment or any lookup error. Never throws.
import { expect, test } from "bun:test";
import { parseSessionBody, requireUser } from "./session.js";

const body = { user: { id: "u1", email: "a@b.c", name: "Ana", locale: "pt" }, session: { id: "s1", activeOrganizationId: "org_1" } };

test("parseSessionBody maps Better Auth's get-session shape and applies defaults", () => {
  expect(parseSessionBody(body)).toEqual({ user: { id: "u1", email: "a@b.c", name: "Ana", locale: "pt" }, session: { id: "s1", activeOrganizationId: "org_1" } });
  expect(parseSessionBody({ user: { id: "u2", email: "x@y.z" }, session: { id: "s2" } })).toEqual({ user: { id: "u2", email: "x@y.z", name: null, locale: "es" }, session: { id: "s2", activeOrganizationId: null } });
  expect(parseSessionBody(null)).toBeNull();
  expect(parseSessionBody({ user: {}, session: { id: "s" } })).toBeNull();
  expect(parseSessionBody({ user: { id: "u", email: "e", deletedAt: "2026-10-14T00:00:00.000Z" }, session: { id: "s" } })).toBeNull();
});

test("requireUser returns the parsed session, forwards the request headers, and maps null/throw to null", async () => {
  const req = new Request("https://futuros.xyz/api/conversations", { headers: { cookie: "futuros.session=abc" } });
  let seen: Headers | null = null;
  const ok = await requireUser(req, {
    getSession: async ({ headers }) => {
      seen = headers;
      return body;
    },
  });
  expect(ok?.user.id).toBe("u1");
  expect(seen!.get("cookie")).toBe("futuros.session=abc");
  expect(await requireUser(req, { getSession: async () => null })).toBeNull();
  expect(
    await requireUser(req, {
      getSession: async () => {
        throw new Error("db down");
      },
    }),
  ).toBeNull();
});

test("requireUser without an injected lookup and without auth env → null, never throws", async () => {
  expect(await requireUser(new Request("https://futuros.xyz/x"), { env: {} })).toBeNull();
});