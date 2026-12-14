import { test, expect } from "bun:test";
import {
  clientOutreachCookie,
  consumeOutreachIdentity,
  identifyOutreach,
  isOpaqueOutreachToken,
  OUTREACH_COOKIE_MAX_AGE_SECONDS,
  readOutreachTokenFromCookie,
  readOutreachTokenFromSearch,
} from "./outreach";

const UUID = "550e8400-e29b-41d4-a716-446655440000";

function mockAnalytics() {
  const calls: { fn: string; args: unknown[] }[] = [];
  return {
    calls,
    analytics: {
      identify: (id: string) => calls.push({ fn: "identify", args: [id] }),
      register_once: (props: Record<string, string>) => calls.push({ fn: "register_once", args: [props] }),
      setPersonProperties: (props: Record<string, string>) =>
        calls.push({ fn: "setPersonProperties", args: [props] }),
    },
  };
}

test("identify/register_once called with token only", () => {
  const { calls, analytics } = mockAnalytics();
  identifyOutreach(analytics, UUID);
  expect(calls).toEqual([
    { fn: "identify", args: [UUID] },
    { fn: "register_once", args: [{ outreach_token: UUID }] },
    {
      fn: "setPersonProperties",
      args: [{ outreach_token: UUID, identify_reason: "client_session", has_client_session: true }],
    },
  ]);
  for (const c of calls) {
    expect(JSON.stringify(c.args)).not.toMatch(/@example|Ada |Universidad/);
  }
});

test("identify refuses a non-opaque token (never forwards PII)", () => {
  const { calls, analytics } = mockAnalytics();
  identifyOutreach(analytics, "ada@example.com");
  identifyOutreach(analytics, "Ada Lovelace");
  expect(calls).toEqual([]);
});

test("cookie + ?o= read only opaque tokens and strip query after identify", () => {
  expect(readOutreachTokenFromCookie(`a=1; futuros_o=${UUID}; b=2`)).toBe(UUID);
  expect(readOutreachTokenFromCookie("futuros_o=ada@example.com")).toBeNull();
  expect(readOutreachTokenFromSearch(`?lang=es&o=${UUID}`)).toBe(UUID);
  expect(readOutreachTokenFromSearch("?o=ada@example.com")).toBeNull();
  expect(isOpaqueOutreachToken(UUID)).toBe(true);

  const { calls, analytics } = mockAnalytics();
  const persisted: string[] = [];
  const replaced: string[] = [];
  const token = consumeOutreachIdentity(analytics, {
    cookie: "",
    search: `?o=${UUID}&lang=es`,
    href: `https://futuros.xyz/atlas?o=${UUID}&lang=es`,
    persist: (t) => persisted.push(t),
    replaceUrl: (href) => replaced.push(href),
  });
  expect(token).toBe(UUID);
  expect(persisted).toEqual([UUID]);
  expect(replaced).toEqual(["/atlas?lang=es"]);
  expect(calls[0]).toEqual({ fn: "identify", args: [UUID] });
  expect(calls[1]).toEqual({ fn: "register_once", args: [{ outreach_token: UUID }] });
});

test("cookie-only visit re-identifies without touching the URL", () => {
  const { calls, analytics } = mockAnalytics();
  const persisted: string[] = [];
  const replaced: string[] = [];
  consumeOutreachIdentity(analytics, {
    cookie: `futuros_o=${UUID}`,
    search: "",
    href: "https://futuros.xyz/atlas",
    persist: (t) => persisted.push(t),
    replaceUrl: (href) => replaced.push(href),
  });
  expect(persisted).toEqual([]);
  expect(replaced).toEqual([]);
  expect(calls[0]).toEqual({ fn: "identify", args: [UUID] });
});

test("client cookie matches the server writer: host-only, 90 days, escaped value", () => {
  const c = clientOutreachCookie(UUID);
  expect(c).toContain(`futuros_o=${UUID}`);
  expect(c).toContain(`Max-Age=${OUTREACH_COOKIE_MAX_AGE_SECONDS}`);
  expect(OUTREACH_COOKIE_MAX_AGE_SECONDS).toBe(7_776_000);
  expect(c).toContain("SameSite=Lax");
  expect(c).toContain("Secure");
  // Host-only on both writers, so the two can never coexist as two same-named
  // cookies at different scopes with an arbitrary read order.
  expect(c).not.toContain("Domain=");
  // document.cookie is an assignment, not a header — but a value carrying a ';'
  // would still truncate the attributes that follow it.
  expect(clientOutreachCookie(`${UUID}; Domain=.evil.example`)).not.toContain("Domain=.evil");
});
