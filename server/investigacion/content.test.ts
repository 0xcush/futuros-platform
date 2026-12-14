// /api/investigacion/content and the three content JSON files.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { handleAccess, handleContent } from "./handler.js";
import { cookieFrom, ENV, fakes, PASSWORD, req } from "./test-fixtures.js";

async function cookie(f = fakes()): Promise<string> {
  return cookieFrom(await handleAccess(req("/api/investigacion/access", { method: "POST", body: { password: PASSWORD } }), ENV, f.deps));
}

test("no cookie → 401 locked, with Vary: Cookie and no-store", async () => {
  const res = await handleContent(req("/api/investigacion/content?lang=es"), ENV, fakes().deps);
  expect(res.status).toBe(401);
  expect(await res.json()).toEqual({ error: "locked" });
  expect(res.headers.get("vary")).toBe("Cookie");
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
});

test("cookie → 200 with the requested language and Vary: Cookie", async () => {
  const f = fakes();
  const c = await cookie(f);
  for (const lang of ["es", "en", "pt"] as const) {
    const res = await handleContent(req(`/api/investigacion/content?lang=${lang}`, { cookie: c }), ENV, f.deps);
    expect(res.status).toBe(200);
    expect(res.headers.get("vary")).toBe("Cookie");
    expect(res.headers.get("content-type")).toContain("application/json");
    const body = (await res.json()) as { lang: string; version: number };
    expect(body.lang).toBe(lang);
    expect(body.version).toBe(1);
  }
});

test("bad or missing lang falls back to es", async () => {
  const f = fakes();
  const c = await cookie(f);
  for (const q of ["?lang=fr", "?lang=", "", "?lang=ES"]) {
    const res = await handleContent(req(`/api/investigacion/content${q}`, { cookie: c }), ENV, f.deps);
    expect(((await res.json()) as { lang: string }).lang).toBe("es");
  }
});

test("rate limit → 429; missing env on Vercel → 503; POST → 405", async () => {
  const f = fakes();
  const c = await cookie(f);
  f.limit.add("inv-content:");
  const rl = await handleContent(req("/api/investigacion/content", { cookie: c }), ENV, f.deps);
  expect(rl.status).toBe(429);
  expect(rl.headers.get("retry-after")).toBe("42");
  expect(rl.headers.get("vary")).toBe("Cookie");
  const mis = await handleContent(req("/api/investigacion/content", { cookie: c }), { VERCEL: "1" }, fakes().deps);
  expect(mis.status).toBe(503);
  expect((await handleContent(req("/api/investigacion/content", { method: "POST", cookie: c }), ENV, fakes().deps)).status).toBe(405);
});

// ── the JSON files themselves ──────────────────────────────────────────────

const DIR = path.join(import.meta.dir, "content");
const raw = (lang: string) => readFileSync(path.join(DIR, `${lang}.json`), "utf8");
const load = (lang: string) => JSON.parse(raw(lang)) as Record<string, any>;

/** Key paths plus array lengths: two documents with the same shape give the same list. */
function shape(v: unknown, at = "$"): string[] {
  if (Array.isArray(v)) return [`${at}[${v.length}]`, ...v.flatMap((x, i) => shape(x, `${at}[${i}]`))];
  if (v && typeof v === "object") {
    return Object.keys(v as object)
      .sort()
      .flatMap((k) => [`${at}.${k}`, ...shape((v as Record<string, unknown>)[k], `${at}.${k}`)]);
  }
  return [`${at}:${typeof v}`];
}

test("es, en and pt have the identical key shape and array lengths", () => {
  const es = shape(load("es"));
  expect(shape(load("en"))).toEqual(es);
  expect(shape(load("pt"))).toEqual(es);
});

test("10 themes, 5 flywheel steps, 5 cycle items, 4 phases, no team", () => {
  for (const lang of ["es", "en", "pt"]) {
    const c = load(lang);
    expect(c.lang).toBe(lang);
    expect(c.version).toBe(1);
    expect(c.themes.items).toHaveLength(10);
    expect(c.themes.items.map((t: { n: number }) => t.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const t of c.themes.items) expect(t.questions).toHaveLength(2);
    expect(c.flywheel.steps).toHaveLength(5);
    expect(c.cycle.items).toHaveLength(5);
    expect("team" in c).toBe(false);
    expect(c.timeline.phases.map((p: { id: string }) => p.id)).toEqual(["kickoff", "papers", "synthesis", "followthrough"]);
    expect(c.gap.threshold).toBe(60);
    expect(c.gap.max).toBe(100);
    expect(c.gap.leaders.map((l: { country: string; value: number }) => [l.country, l.value])).toEqual([
      ["CL", 71.4],
      ["BR", 68.4],
      ["UY", 67.0],
    ]);
  }
});

test("no em-dash anywhere; source.url is empty or https", () => {
  for (const lang of ["es", "en", "pt"]) {
    expect(raw(lang).includes("\u2014")).toBe(false);
    const url = load(lang).gap.source.url as string;
    expect(url === "" || url.startsWith("https://")).toBe(true);
  }
});

test("the program title develops the agenda; the join kicker is section VII", () => {
  expect(load("es").program.title).toBe("Desarrollar la agenda de la IA soberana en América Latina");
  expect(load("en").program.title).toBe("Developing the agenda for sovereign AI in Latin America");
  expect(load("pt").program.title).toBe("Desenvolver a agenda da IA soberana na América Latina");
  for (const lang of ["es", "en", "pt"]) {
    expect(load(lang).program.titleEmphasis.length).toBeGreaterThan(0);
    expect(load(lang).program.title.toLowerCase()).toContain(load(lang).program.titleEmphasis.toLowerCase());
    expect(load(lang).join.kicker.startsWith("VII · ")).toBe(true);
  }
});

test("ceremony phrasing: EN Welcome., PT Boas-vindas.", () => {
  expect(load("en").join.closingTitle).toBe("Welcome.");
  expect(load("pt").join.closingTitle).toBe("Boas-vindas.");
  expect(load("es").join.closingTitle).toBe("Ya eres parte.");
});
