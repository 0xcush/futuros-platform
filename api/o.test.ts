import { test, expect, beforeEach, afterEach } from "bun:test";
import { handleOutreachGet } from "./o.js";
import { hopRedirectProperties, outreachIdentifyPayload } from "../server/outreach/identify.js";
import { resetDefaultLimiter } from "../server/http/rate-limit.js";

const UUID = "550e8400-e29b-41d4-a716-446655440000";
const OTHER = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const ROOT = "3fa85f64-5717-4562-b3fc-2c963f66afa6";
const THIRD = "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8";

const MAP = JSON.stringify({
  [UUID]: "https://docs.futuros.xyz/plataforma/recorrido",
  [OTHER]: "https://futuros.xyz/atlas",
  [ROOT]: "https://futuros.xyz/",
  [THIRD]: "https://v2.futuros.xyz/mercados",
  "bad-open-redirect-token-01": "https://evil.example/phish",
});

// The identify leg is rate-limited through the shared module-level in-memory
// limiter, so every test starts from empty buckets — otherwise one test's hops
// would shed another's analytics writes. Real Redis config is stripped for the
// same reason: these tests must exercise the deterministic memory path.
const STORE_KEYS = [
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
] as const;
const savedStore: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of STORE_KEYS) {
    savedStore[k] = process.env[k];
    delete process.env[k];
  }
  resetDefaultLimiter();
});
afterEach(() => {
  for (const k of STORE_KEYS) {
    if (savedStore[k] === undefined) delete process.env[k];
    else process.env[k] = savedStore[k];
  }
  resetDefaultLimiter();
});

function hop(
  token: string,
  env: Record<string, string | undefined> = {},
  fetchImpl?: typeof fetch,
  headers: Record<string, string> = {},
) {
  return handleOutreachGet(
    new Request(`https://futuros.xyz/o/${token}`, { headers }),
    { OUTREACH_REDIRECTS: MAP, ...env },
    fetchImpl,
  );
}

function bodies(calls: { body: unknown }[]): Array<Record<string, unknown>> {
  return calls.map((c) => c.body as Record<string, unknown>);
}

test("valid token 302s to the stored destination", async () => {
  const res = await hop(UUID);
  expect(res.status).toBe(302);
  expect(res.headers.get("Location")).toBe(
    `https://docs.futuros.xyz/plataforma/recorrido?o=${UUID}`,
  );
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  const cookie = res.headers.get("Set-Cookie") ?? "";
  expect(cookie).toContain(`futuros_o=${UUID}`);
  expect(cookie).not.toMatch(/HttpOnly/i);
});

test("hop cookie is host-only and 90 days — no subdomain may overwrite the identity", async () => {
  const cookie = (await hop(UUID)).headers.get("Set-Cookie") ?? "";
  expect(cookie).not.toContain("Domain=");
  expect(cookie).toContain("Max-Age=7776000");
});

test("a CRLF-shaped token 404s — nothing reaches the Set-Cookie header", async () => {
  // Both entry paths: the decoded `?token=` query (a real CR/LF lands in the
  // string) and the raw path segment. Neither may become a response header.
  const viaQuery = await handleOutreachGet(
    new Request("https://futuros.xyz/api/o?token=abcdefgh%0d%0aX-Injected:%20yes"),
    { OUTREACH_REDIRECTS: MAP },
  );
  expect(viaQuery.status).toBe(404);
  expect(viaQuery.headers.get("Set-Cookie")).toBeNull();
  expect(viaQuery.headers.get("X-Injected")).toBeNull();

  const viaPath = await hop("abcdefgh%0d%0aX-Injected:%20yes");
  expect(viaPath.status).toBe(404);
  expect(viaPath.headers.get("Set-Cookie")).toBeNull();
});

test("product destination 302 includes stripped-after-read ?o= token", async () => {
  const res = await hop(OTHER);
  expect(res.status).toBe(302);
  expect(res.headers.get("Location")).toBe(`https://futuros.xyz/atlas?o=${OTHER}`);
});

test("marketing-root destination lands on the product SPA, not the static shell", async () => {
  // GTM-E hop→session drop: `/` is the static marketing landing (no SPA boot,
  // no client identify, no chat), so a hop 302 there strands the visitor with
  // only server-side events. The hop must land on a real product surface.
  const res = await hop(ROOT);
  expect(res.status).toBe(302);
  expect(res.headers.get("Location")).toBe(`https://futuros.xyz/atlas?o=${ROOT}`);
  expect(res.headers.get("Set-Cookie") ?? "").toContain(`futuros_o=${ROOT}`);
});

test("hop_redirect records the actual landing, not the stored root destination", async () => {
  const calls: { body: unknown }[] = [];
  const fetchImpl = async (_url: string, init?: RequestInit) => {
    calls.push({ body: JSON.parse(String(init?.body ?? "{}")) });
    return { ok: true, status: 200 };
  };
  const res = await hop(ROOT, { VERCEL_ENV: "production" }, fetchImpl);
  expect(res.status).toBe(302);
  const redirect = bodies(calls).find((e) => e.event === "hop_redirect")!;
  expect(redirect.properties).toMatchObject({
    outreach_token: ROOT,
    destination_host: "futuros.xyz",
    destination_path: "/atlas",
  });
});

test("unknown token 404s with a body that does not leak the map", async () => {
  const res = await hop("00000000-0000-4000-8000-000000000000");
  expect(res.status).toBe(404);
  const body = await res.text();
  expect(body).toBe("Not found");
  expect(body).not.toContain(UUID);
  expect(body).not.toContain("OUTREACH");
  expect(body).not.toContain("docs.futuros.xyz");
});

test("allowlist reject is the same 404 as unknown (no open redirect)", async () => {
  const res = await hop("bad-open-redirect-token-01");
  expect(res.status).toBe(404);
  expect(res.headers.get("Location")).toBeNull();
  expect(await res.text()).toBe("Not found");
});

test("email-shaped token 404s even if someone stuffed it in the env", async () => {
  const res = await handleOutreachGet(new Request("https://futuros.xyz/o/ada@example.com"), {
    OUTREACH_REDIRECTS: JSON.stringify({ "ada@example.com": "https://futuros.xyz/" }),
  });
  expect(res.status).toBe(404);
  expect(res.headers.get("Location")).toBeNull();
});

test("production hop $identifies with the token (no roster → no PII) and captures hop_redirect", async () => {
  const calls: { url: string; body: unknown }[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
    return { ok: true, status: 200 };
  };
  const res = await hop(UUID, { VERCEL_ENV: "production" }, fetchImpl);
  expect(res.status).toBe(302);
  expect(calls).toHaveLength(2);
  for (const c of calls) expect(c.url).toBe("https://us.i.posthog.com/capture/");
  const events = bodies(calls);
  const identify = events.find((e) => e.event === "$identify")!;
  const redirect = events.find((e) => e.event === "hop_redirect")!;
  expect(identify).toEqual(outreachIdentifyPayload(UUID));
  expect(identify.distinct_id).toBe(UUID);
  const set = (identify.properties as { $set: Record<string, unknown> }).$set;
  expect(set.outreach_token).toBe(UUID);
  expect(set.identify_reason).toBe("hop_mint");
  expect(set.name).toBeUndefined();
  expect(set.email).toBeUndefined();
  expect(JSON.stringify(identify)).not.toMatch(/@example|Ada |Universidad/);
  expect(redirect.distinct_id).toBe(UUID);
  expect(redirect.properties).toMatchObject({
    outreach_token: UUID,
    destination_host: "docs.futuros.xyz",
    destination_path: "/plataforma/recorrido",
    source: "server",
  });
});

test("roster writes name/institution onto the hop person; distinct_id stays the token", async () => {
  const calls: { body: unknown }[] = [];
  const fetchImpl = async (_url: string, init?: RequestInit) => {
    calls.push({ body: JSON.parse(String(init?.body ?? "{}")) });
    return { ok: true, status: 200 };
  };
  const roster = JSON.stringify({
    [UUID]: { name: "Ada Lovelace", institution: "Universidad de Chile", campaign: "gtm-aug" },
  });
  const res = await hop(UUID, { VERCEL_ENV: "production", OUTREACH_ROSTER: roster }, fetchImpl);
  expect(res.status).toBe(302);
  const identify = bodies(calls).find((e) => e.event === "$identify")!;
  expect(identify.distinct_id).toBe(UUID);
  const set = (identify.properties as { $set: Record<string, unknown> }).$set;
  expect(set.name).toBe("Ada Lovelace");
  expect(set.institution).toBe("Universidad de Chile");
  expect(set.campaign).toBe("gtm-aug");
  expect(identify.distinct_id).not.toContain("@");
  const redirect = bodies(calls).find((e) => e.event === "hop_redirect")!;
  expect(hopRedirectProperties(UUID, "https://docs.futuros.xyz/plataforma/recorrido", { OUTREACH_ROSTER: roster })).toMatchObject({
    campaign: "gtm-aug",
    institution: "Universidad de Chile",
  });
  expect((redirect.properties as { campaign: string }).campaign).toBe("gtm-aug");
});

test("this function is GET-only — no mint/create surface", async () => {
  const mod = await import("./o.js");
  expect(typeof mod.GET).toBe("function");
  expect("POST" in mod).toBe(false);
  expect("PUT" in mod).toBe(false);
});

// --- identify-leg rate limiting -------------------------------------------
// A leaked /o/{token} link is otherwise an unlimited lever on two outbound
// PostHog writes per hit: burn the project's capture quota, and bury a named
// recipient's real activity under synthetic rows. The cap sheds the analytics
// write; it must NEVER shed the redirect.

/** Counts outbound PostHog calls while returning a shape identifyOutreachHop accepts. */
function countingFetch() {
  const calls: string[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    calls.push(String((JSON.parse(String(init?.body ?? "{}")) as { event?: string }).event ?? url));
    return { ok: true, status: 200 };
  };
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}

const PROD = { VERCEL_ENV: "production" };

test("per-token budget sheds the analytics write, and the 302 still goes out", async () => {
  const { calls, fetchImpl } = countingFetch();
  // 10 hops per token per 10 minutes: generous for one recipient across devices
  // plus a scanner pre-fetch, far under a link posted somewhere public.
  for (let i = 0; i < 10; i++) {
    const res = await hop(OTHER, PROD, fetchImpl);
    expect(res.status).toBe(302);
  }
  expect(calls).toHaveLength(20); // $identify + hop_redirect per admitted hop

  const over = await hop(OTHER, PROD, fetchImpl);
  expect(calls).toHaveLength(20); // shed
  // The navigation is untouched: same status, same destination, same cookie.
  expect(over.status).toBe(302);
  expect(over.headers.get("Location")).toBe(`https://futuros.xyz/atlas?o=${OTHER}`);
  expect(over.headers.get("Set-Cookie") ?? "").toContain(`futuros_o=${OTHER}`);
});

test("a token over budget does not silence a different recipient's token", async () => {
  const { calls, fetchImpl } = countingFetch();
  for (let i = 0; i < 12; i++) await hop(OTHER, PROD, fetchImpl);
  expect(calls).toHaveLength(20);
  await hop(THIRD, PROD, fetchImpl);
  expect(calls).toHaveLength(22);
});

test("per-IP budget sheds writes from one abusive host; other IPs are unaffected", async () => {
  const { calls, fetchImpl } = countingFetch();
  const env = { ...PROD, TRUST_PROXY_HEADERS: "1" };
  const abusive = { "x-real-ip": "203.0.113.7" };
  // 20 hops/min per IP: two tokens × 10 exhausts it without either token bucket
  // being the thing that trips.
  for (const token of [OTHER, THIRD]) {
    for (let i = 0; i < 10; i++) {
      expect((await hop(token, env, fetchImpl, abusive)).status).toBe(302);
    }
  }
  expect(calls).toHaveLength(40);

  const over = await hop(UUID, env, fetchImpl, abusive);
  expect(over.status).toBe(302);
  expect(calls).toHaveLength(40); // shed on the IP bucket, not the token's

  // A different host with the same fresh token still gets its person created.
  const elsewhere = await hop(UUID, env, fetchImpl, { "x-real-ip": "198.51.100.4" });
  expect(elsewhere.status).toBe(302);
  expect(calls).toHaveLength(42);
});

test("preview / unset VERCEL_ENV does not capture (no analytics pollution)", async () => {
  const calls: unknown[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return { ok: true, status: 200 };
  };
  const res = await hop(UUID, { VERCEL_ENV: "preview" }, fetchImpl);
  expect(res.status).toBe(302);
  expect(calls).toHaveLength(0);
});
