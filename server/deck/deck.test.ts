import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { handleDeckAccess, handleDeckSlide } from "./handler.js";
import {
  DECK_COOKIE,
  DECK_SLIDE_COUNT,
  hashedAnalyticsId,
  parseDeckIdentity,
  readCookie,
  signSession,
  verifySession,
  sessionCookie,
} from "./session.js";
import { appendDeckLead } from "./store.js";
import { readSlide } from "./slides.js";

const SECRET = "test-deck-secret-value";

test("email gate accepts a normal address and drops control characters", () => {
  const ok = parseDeckIdentity({
    email: "  Ada@Example.COM ",
    name: "Ada\nLovelace",
    company: "Analytical\tEngines",
  });
  expect(ok.ok).toBe(true);
  if (!ok.ok) return;
  expect(ok.identity.email).toBe("ada@example.com");
  expect(ok.identity.name).toBe("Ada Lovelace");
  expect(ok.identity.company).toBe("Analytical Engines");
});

test("email gate rejects a missing or malformed address", () => {
  expect(parseDeckIdentity({ email: "not-an-email" }).ok).toBe(false);
  expect(parseDeckIdentity({}).ok).toBe(false);
  expect(parseDeckIdentity(null).ok).toBe(false);
});

test("the analytics id matches the client sha-256 prefix", () => {
  expect(hashedAnalyticsId("Ada@Example.com")).toBe(hashedAnalyticsId("ada@example.com"));
  expect(hashedAnalyticsId("ada@example.com")).toMatch(/^c_[0-9a-f]{24}$/);
});

test("a signed cookie unlocks until it expires, and a flipped byte does not", () => {
  const now = 1_700_000_000_000;
  const token = signSession(SECRET, now);
  expect(verifySession(token, SECRET, now + 1000)).toBe(true);
  expect(verifySession(token, SECRET, now + 15 * 24 * 60 * 60 * 1000)).toBe(false);
  expect(verifySession(token, "other-secret-value!!", now)).toBe(false);
  const flipped = token.slice(0, -1) + (token.endsWith("a") ? "b" : "a");
  expect(verifySession(flipped, SECRET, now)).toBe(false);
  const header = sessionCookie(token, false);
  expect(header).toContain("HttpOnly");
  expect(header).not.toContain("Secure");
  expect(readCookie(header, DECK_COOKIE)).toBe(token);
});

test("append is honest when Upstash is unset and does not call fetch", async () => {
  let called = false;
  const res = await appendDeckLead({} as Record<string, string | undefined>, {
    email: "a@b.co",
    at: "2026-09-21T00:00:00.000Z",
  }, async () => {
    called = true;
    return { ok: true, status: 200, json: async () => ({ result: 1 }) };
  });
  expect(res).toEqual({ ok: false, error: "store_not_configured" });
  expect(called).toBe(false);
});

function stubFetch() {
  const urls: string[] = [];
  const fetchImpl = (async (url: string) => {
    urls.push(String(url));
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  return { urls, fetchImpl };
}

describe("deck http", () => {
  test("POST sets an unlock cookie and captures without a store", async () => {
    const { urls, fetchImpl } = stubFetch();
    const res = await handleDeckAccess(
      new Request("http://localhost/api/deck-access", {
        method: "POST",
        headers: { "Content-Type": "application/json", "user-agent": "deck-test" },
        body: JSON.stringify({ email: "investor@fund.example", name: "Ada", referrer: "https://example.com/intro" }),
      }),
      { VERCEL_ENV: "production" },
      fetchImpl,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; persisted: boolean };
    expect(body.ok).toBe(true);
    expect(body.persisted).toBe(false);
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${DECK_COOKIE}=`);
    expect(urls.some((u) => u.includes("posthog.com"))).toBe(true);
  });

  test("a slide request without the cookie is locked", async () => {
    const res = await handleDeckSlide(new Request("http://localhost/api/deck-slide?n=1"), {});
    expect(res.status).toBe(401);
  });

  test("an out-of-range slide is not found, and committed webps are served", async () => {
    const token = signSession("futuros-deck-dev-only-not-for-production");
    const headers = { cookie: `${DECK_COOKIE}=${token}` };
    const outside = await handleDeckSlide(new Request("http://localhost/api/deck-slide?n=99", { headers }), {});
    expect(outside.status).toBe(404);
    const dir = path.resolve(import.meta.dir, "../../deck-slides");
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => /^\d+\.webp$/.test(f)).sort() : [];
    const res = await handleDeckSlide(new Request("http://localhost/api/deck-slide?n=1", { headers }), {});
    if (files.length === 0) {
      expect(res.status).toBe(404);
      return;
    }
    expect(files.length).toBe(DECK_SLIDE_COUNT);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toContain("private");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...bytes.slice(8, 12))).toBe("WEBP");
  });

  test("spanish slides match the deck count, lang=es serves them, and other langs fall back", async () => {
    const esDir = path.resolve(import.meta.dir, "../../deck-slides/es");
    const files = existsSync(esDir) ? readdirSync(esDir).filter((f) => /^\d+\.webp$/.test(f)).sort() : [];
    // Slide images are private and not part of the public repository.
    if (files.length === 0) return;
    expect(files.length).toBe(DECK_SLIDE_COUNT);
    const token = signSession("futuros-deck-dev-only-not-for-production");
    const headers = { cookie: `${DECK_COOKIE}=${token}` };
    const locked = await handleDeckSlide(new Request("http://localhost/api/deck-slide?n=1&lang=es"), {});
    expect(locked.status).toBe(401);
    const es = await handleDeckSlide(new Request("http://localhost/api/deck-slide?n=1&lang=es", { headers }), {});
    const en = await handleDeckSlide(new Request("http://localhost/api/deck-slide?n=1", { headers }), {});
    const bad = await handleDeckSlide(new Request("http://localhost/api/deck-slide?n=1&lang=pt", { headers }), {});
    expect(es.status).toBe(200);
    expect(en.status).toBe(200);
    expect(bad.status).toBe(200);
    const esBytes = new Uint8Array(await es.arrayBuffer());
    const enBytes = new Uint8Array(await en.arrayBuffer());
    const badBytes = new Uint8Array(await bad.arrayBuffer());
    expect(es.headers.get("content-disposition")).toContain("es");
    expect(Buffer.from(esBytes).equals(readSlide(1, "es")!)).toBe(true);
    expect(Buffer.from(badBytes).equals(Buffer.from(enBytes))).toBe(true);
    expect(Buffer.from(esBytes).equals(Buffer.from(enBytes))).toBe(false);
    const status = await handleDeckAccess(new Request("http://localhost/api/deck-access"), {});
    const body = (await status.json()) as { languages?: string[] };
    expect(body.languages).toEqual(["en", "es"]);
  });
});
