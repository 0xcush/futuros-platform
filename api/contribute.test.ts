// POST /api/contribute per-contributor cap. The endpoint writes the DURABLE trust
// ledger and pages the operator by email, and its only cap was per-IP — which an
// attacker rotates for free, while the (contributor, title, description) dedupe key
// is defeated by one character of drift in the title. The second axis is the
// contributor themself, keyed on the PSEUDONYMOUS contributor id so no address ever
// reaches a Redis rate-limit key.

import { test, expect, beforeEach, afterEach } from "bun:test";
import { POST } from "./contribute.js";
import { resetDefaultLimiter } from "../server/http/rate-limit.js";
import { contributorId } from "../server/trust/ledger.js";

const SALT = "test-salt-contribute";

const ENV_KEYS = [
  "VERCEL",
  "TRUST_ID_SALT",
  "TRUST_PROXY_HEADERS",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
  "MAILGUN_API_KEY",
  "MAILGUN_DOMAIN",
  "MAILGUN_FROM",
] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  // No store and no mailer configured → the handler makes zero network calls and
  // still returns a receipt (persisted:false), which is exactly the path we want to
  // exercise: the cap must bite before that work, not after it.
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.TRUST_ID_SALT = SALT;
  process.env.TRUST_PROXY_HEADERS = "1"; // so x-real-ip picks the per-IP bucket
  resetDefaultLimiter();
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k]!;
  }
  resetDefaultLimiter();
});

let n = 0;
const pledge = (email: string, overrides: Record<string, unknown> = {}) => ({
  contributor_name: "Instituto de Datos",
  email,
  tier: "institution",
  dataset_title: `Serie municipal ${(n += 1)}`, // drifting title: the dedupe key never fires
  dataset_description: "Serie municipal de indicadores de salud, 2015-2024.",
  license: "cc-by",
  privacy: "open",
  consent: true,
  ...overrides,
});

// Each call from a FRESH IP, so nothing here can be attributed to the per-IP limit.
let ip = 0;
const post = (email: string, overrides: Record<string, unknown> = {}) =>
  POST(
    new Request("https://futuros.xyz/api/contribute", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-real-ip": `10.0.${(ip += 1) % 250}.7` },
      body: JSON.stringify(pledge(email, overrides)),
    }),
  );

test("a contributor is capped per hour even when every request comes from a new IP", async () => {
  for (let i = 0; i < 8; i++) {
    const ok = await post("datos@instituto.edu.mx");
    expect(ok.status).toBe(200);
  }
  const limited = await post("datos@instituto.edu.mx");
  expect(limited.status).toBe(429);
  const body = (await limited.json()) as { ok: boolean; error: string; retry_after: number };
  expect(body.ok).toBe(false);
  expect(body.error).toBe("rate_limited");
  expect(body.retry_after).toBeGreaterThan(0);
});

test("the cap is generous enough for an institution pledging several datasets in one sitting", async () => {
  // Five distinct datasets back-to-back from one address must all be accepted.
  for (let i = 0; i < 5; i++) {
    expect((await post("catalogo@ine.gob.cl")).status).toBe(200);
  }
});

test("one capped contributor never blocks another", async () => {
  for (let i = 0; i < 9; i++) await post("flood@example.org");
  expect((await post("flood@example.org")).status).toBe(429);
  expect((await post("otro@example.org")).status).toBe(200);
});

test("the cap keys on the pseudonymous contributor id, never the raw email", async () => {
  // A rate-limit key is written to a third-party Redis and shows up in error paths;
  // an address there would leak exactly what the trust promises never to store.
  const seen: string[] = [];
  process.env.KV_REST_API_URL = "https://kv.test";
  process.env.KV_REST_API_TOKEN = "t";
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: { body?: string }) => {
    seen.push(String(init?.body ?? ""));
    // Force the store path to fail so the handler falls back to the memory limiter.
    return new Response("nope", { status: 500 });
  }) as typeof fetch;
  try {
    expect((await post("Nombre.Apellido@ministerio.gob.pe")).status).toBe(200);
  } finally {
    globalThis.fetch = realFetch;
  }
  const keys = seen.join(" ");
  expect(keys).toContain(`contribute-addr:${contributorId("nombre.apellido@ministerio.gob.pe", SALT)}`);
  expect(keys).not.toContain("ministerio.gob.pe");
  expect(keys).not.toContain("Nombre.Apellido");
});

test("an invalid pledge is rejected before it can consume the contributor's budget", async () => {
  // Validation runs first, so a malformed body neither writes nor spends the cap.
  const bad = await POST(
    new Request("https://futuros.xyz/api/contribute", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-real-ip": "10.9.9.9" },
      body: JSON.stringify(pledge("gestion@datos.gov.co", { consent: false })),
    }),
  );
  expect(bad.status).toBe(400);
  for (let i = 0; i < 8; i++) expect((await post("gestion@datos.gov.co")).status).toBe(200);
});
