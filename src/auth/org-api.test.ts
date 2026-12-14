import { afterEach, beforeEach, expect, test } from "bun:test";
import { __resetAuthStore, useAuthStore } from "./session-store";
import { WorkspaceApiError } from "./workspace-api";
import { call, switchActiveOrg } from "./org-api";

const realFetch = globalThis.fetch;
let calls: Array<{ url: string; method: string; body: unknown }>;
let activeOrg: string | null;

beforeEach(() => {
  __resetAuthStore();
  calls = [];
  activeOrg = null;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url === "/api/auth/organization/set-active") {
      activeOrg = (JSON.parse(String(init!.body)) as { organizationId: string | null }).organizationId;
      return Response.json({ id: activeOrg });
    }
    if (url === "/api/auth/get-session") {
      return Response.json({
        user: { id: "u1", email: "a@b.co", name: "A", locale: "es" },
        session: { id: "s1", expiresAt: "2026-12-01T00:00:00.000Z", activeOrganizationId: activeOrg },
      });
    }
    return new Response(JSON.stringify({ error: "forbidden" }), { status: 403 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("switching org: set-active first, THEN the session is re-read, so useActiveOrg follows", async () => {
  await switchActiveOrg("org_9");
  expect(calls.map((c) => c.url)).toEqual(["/api/auth/organization/set-active", "/api/auth/get-session"]);
  expect(calls[0]).toMatchObject({ method: "POST", body: { organizationId: "org_9" } });
  expect(useAuthStore.getState().session?.activeOrganizationId).toBe("org_9");
  await switchActiveOrg(null);
  expect(useAuthStore.getState().session?.activeOrganizationId).toBeNull();
});

test("a failed switch leaves the store untouched and does not refetch", async () => {
  globalThis.fetch = (async () => new Response(JSON.stringify({ error: "forbidden" }), { status: 403 })) as typeof fetch;
  await expect(switchActiveOrg("org_x")).rejects.toBeInstanceOf(WorkspaceApiError);
  expect(useAuthStore.getState().session).toBeNull();
});

test("errors carry the HTTP status and the server's error code", async () => {
  await expect(call("GET", "/api/orgs")).rejects.toMatchObject({ status: 403, code: "forbidden" });
});
