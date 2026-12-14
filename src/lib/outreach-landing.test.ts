// Pins the hand-edited outreach snippet in public/landing.html (the static
// marketing shell the SPA never boots on) to the behavior of src/lib/outreach.ts.
// The snippet is extracted from the real artifact between the
// __FUTUROS_OUTREACH_BEGIN__/__END__ markers and executed against stubs, so a
// drift between the two surfaces fails the build instead of silently dropping
// hop→session continuity on the highest-traffic entry page.

import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { clientOutreachCookie, identifyOutreach, type OutreachAnalytics } from "./outreach";

const UUID = "550e8400-e29b-41d4-a716-446655440000";

interface StubWindow {
  location: { search: string; href: string };
  history: { state: unknown; replaceState: (state: unknown, title: string, url: string) => void };
}

type LandingConsume = (
  ph: OutreachAnalytics,
  doc: { cookie: string },
  win: StubWindow,
) => string | null;

function loadSnippet(): LandingConsume {
  const html = readFileSync(
    path.join(import.meta.dir, "..", "..", "public", "landing.html"),
    "utf8",
  );
  const m = html.match(
    /\/\*__FUTUROS_OUTREACH_BEGIN__\*\/([\s\S]*?)\/\*__FUTUROS_OUTREACH_END__\*\//,
  );
  if (!m?.[1]) throw new Error("public/landing.html lost its __FUTUROS_OUTREACH__ snippet");
  // The extracted block declares futurosConsumeOutreach; evaluate and return it.
  return new Function(`${m[1]}; return futurosConsumeOutreach;`)() as LandingConsume;
}

function mockAnalytics() {
  const calls: { fn: string; args: unknown[] }[] = [];
  return {
    calls,
    analytics: {
      identify: (id: string) => calls.push({ fn: "identify", args: [id] }),
      register_once: (props: Record<string, string>) =>
        calls.push({ fn: "register_once", args: [props] }),
      setPersonProperties: (props: Record<string, string | boolean>) =>
        calls.push({ fn: "setPersonProperties", args: [props] }),
    } satisfies OutreachAnalytics,
  };
}

test("landing is called from the prod-gated inline script", () => {
  const html = readFileSync(
    path.join(import.meta.dir, "..", "..", "public", "landing.html"),
    "utf8",
  );
  expect(html).toContain("futurosConsumeOutreach(posthog,document,window);");
});

test("?o= landing identifies, persists the cookie, and strips the query", () => {
  const consume = loadSnippet();
  const { calls, analytics } = mockAnalytics();
  const doc = { cookie: "" };
  const replaced: { state: unknown; url: string }[] = [];
  const win: StubWindow = {
    location: { search: `?o=${UUID}&lang=es`, href: `https://futuros.xyz/?o=${UUID}&lang=es` },
    history: {
      state: { marker: 1 },
      replaceState: (state, _title, url) => replaced.push({ state, url }),
    },
  };

  const token = consume(analytics, doc, win);
  expect(token).toBe(UUID);
  // Byte-for-byte against the SPA writer, not a substring check: the two used to
  // agree only by eye, so when the server cut the cookie from a year to 90 days
  // (OUTREACH_COOKIE_MAX_AGE_SECONDS) this shell kept writing the old lifetime
  // and nothing failed. Every attribute — Path, Max-Age, SameSite, Secure — is
  // part of the contract; a `toContain` on one of them is what hid the drift.
  expect(doc.cookie).toBe(clientOutreachCookie(UUID));
  expect(replaced).toEqual([{ state: { marker: 1 }, url: "/?lang=es" }]);

  // Identify path must be byte-identical to the SPA's identifyOutreach.
  const spa = mockAnalytics();
  identifyOutreach(spa.analytics, UUID);
  expect(calls).toEqual(spa.calls);
});

test("cookie-only return visit re-identifies without touching URL or cookie", () => {
  const consume = loadSnippet();
  const { calls, analytics } = mockAnalytics();
  const doc = { cookie: `a=1; futuros_o=${UUID}; b=2` };
  const replaced: unknown[] = [];
  const win: StubWindow = {
    location: { search: "", href: "https://futuros.xyz/" },
    history: { state: null, replaceState: (...args) => replaced.push(args) },
  };

  expect(consume(analytics, doc, win)).toBe(UUID);
  expect(replaced).toEqual([]);
  expect(doc.cookie).toBe(`a=1; futuros_o=${UUID}; b=2`);
  expect(calls[0]).toEqual({ fn: "identify", args: [UUID] });
});

test("non-opaque tokens never identify (PII stays out of distinct_id)", () => {
  const consume = loadSnippet();
  const { calls, analytics } = mockAnalytics();
  const win: StubWindow = {
    location: { search: "?o=ada@example.com", href: "https://futuros.xyz/?o=ada@example.com" },
    history: { state: null, replaceState: () => {} },
  };
  expect(consume(analytics, { cookie: "futuros_o=Ada%20Lovelace" }, win)).toBeNull();
  expect(calls).toEqual([]);
});

test("no token at all is a clean no-op", () => {
  const consume = loadSnippet();
  const { calls, analytics } = mockAnalytics();
  const win: StubWindow = {
    location: { search: "?lang=pt", href: "https://futuros.xyz/?lang=pt" },
    history: { state: null, replaceState: () => {} },
  };
  expect(consume(analytics, { cookie: "a=1" }, win)).toBeNull();
  expect(calls).toEqual([]);
});
