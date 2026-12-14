// Pure-function tests for the route-aware starter-question pools: longest-prefix
// route matching, seeded rotation determinism, per-language pool coverage, and
// {country} interpolation. No React, no DOM — suggested.ts's hooks are imported
// but never called. Run with `bun test`.

import { test, expect } from "bun:test";
import type { ChatPageContext } from "@server/chat/types";
import type { Lang } from "@/i18n/I18nProvider";
import { REGIONAL_DEFAULTS, ROUTE_POOLS, normalizeRoute, routePoolKey, sectionScore, seededShuffle, starterQuestions } from "./suggested";

// starterQuestions takes the Catalog interface, not the hook — a plain object
// stands in for the baked catalogs.
const fakeCat = {
  country: (iso: string, lang: Lang) => (iso === "PRY" ? (lang === "en" ? "Paraguay" : "Paraguay") : undefined),
  subRegion: (iso: string) => (iso === "PRY" ? "Cono Sur" : undefined),
  parameter: (_slug: string, lang: Lang) => (lang === "en" ? "Education" : "Educación"),
  defaultParamSlug: "educacion",
};

const LANGS: Lang[] = ["es", "en", "pt"];

/* ── longest-prefix route matching ─────────────────────────────────────── */

test("route matching is longest-prefix on segment boundaries", () => {
  expect(routePoolKey("/mercados")).toBe("/mercados");
  expect(routePoolKey("/mercados/BRA")).toBe("/mercados");
  expect(routePoolKey("/atlas")).toBe("/atlas");
  expect(routePoolKey("/atlas/PRY")).toBe("/atlas");
  expect(routePoolKey("/governance/regulacion")).toBe("/governance/regulacion");
  expect(routePoolKey("/governance/regulacion/detalle")).toBe("/governance/regulacion");
  expect(routePoolKey("/governance/observatorio")).toBe("/governance/observatorio");
  // A shared prefix that is NOT a full segment must not match ("/mercadosx").
  expect(routePoolKey("/mercadosx")).toBe("/");
  expect(routePoolKey("/desconocido")).toBe("/");
  expect(routePoolKey(undefined)).toBe("/");
});

test("trailing slashes are normalized before matching", () => {
  expect(normalizeRoute("/mercados/")).toBe("/mercados");
  expect(normalizeRoute("/")).toBe("/");
  expect(normalizeRoute(undefined)).toBe("/");
  expect(routePoolKey("/mercados/")).toBe("/mercados");
  expect(routePoolKey("/pulso//")).toBe("/pulso");
});

/* ── pool coverage ─────────────────────────────────────────────────────── */

test("every pool carries ≥6 non-empty questions in every language", () => {
  const keys = Object.keys(ROUTE_POOLS);
  expect(keys.length).toBeGreaterThanOrEqual(21); // 20 surfaces + root default
  for (const key of keys) {
    for (const lang of LANGS) {
      const pool = ROUTE_POOLS[key][lang];
      expect(pool.length).toBeGreaterThanOrEqual(6);
      for (const q of pool) expect(q.trim().length).toBeGreaterThan(0);
    }
  }
});

// The no-dash rule covers EVERY user-visible chat string: a clicked starter is
// submitted verbatim as the user's turn, so the pools are as user-visible as
// CHAT_STRINGS (whose sweep lives in confidence.test.ts and does not see these).
test("no starter question carries an em/en dash, any route, any language", () => {
  for (const [key, pools] of Object.entries(ROUTE_POOLS)) {
    for (const lang of LANGS) {
      for (const q of pools[lang]) {
        expect(q.includes("—") || q.includes("–"), `dash in ROUTE_POOLS[${key}].${lang}: ${q}`).toBe(false);
      }
    }
  }
  // REGIONAL_DEFAULTS is module-private; sweep it through the generated sets
  // (country context pulls the regional defaults into the mix).
  for (const lang of LANGS) {
    for (const seed of [0.1, 0.42, 0.9]) {
      const ctx: ChatPageContext = { route: "/", country: "PRY" };
      for (const q of starterQuestions(ctx, lang, fakeCat, seed)) {
        expect(q.includes("—") || q.includes("–"), `dash in generated starter (${lang}): ${q}`).toBe(false);
      }
    }
  }
});

test("starterQuestions returns 6 questions with no duplicates, every route/lang", () => {
  for (const key of Object.keys(ROUTE_POOLS)) {
    for (const lang of LANGS) {
      const out = starterQuestions({ route: key }, lang, fakeCat, 0.42);
      expect(out.length).toBe(6);
      expect(new Set(out).size).toBe(out.length);
    }
  }
});

// The pools are merged and deduped by exact string, so two questions a single
// function word apart ("brechas de desarrollo **en** la región" vs "**de** la
// región") both survive and the visitor sees the same chip twice — which is
// what /atlas shipped. Compare on content words only.
const contentWords = (q: string) =>
  q
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9{} ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .join(" ");

test("no two starter questions differ only by function words", () => {
  // Check the pools a route actually draws from, not one seeded sample of six:
  // the duplicated /atlas chip only surfaced for some seeds.
  for (const key of Object.keys(ROUTE_POOLS)) {
    for (const lang of LANGS) {
      const pool = [...ROUTE_POOLS[key][lang], ...REGIONAL_DEFAULTS[lang]];
      const byFold = new Map<string, string>();
      for (const q of pool) {
        const fold = contentWords(q);
        const seen = byFold.get(fold);
        if (seen && seen !== q) {
          throw new Error(`${key} (${lang}): near-duplicate starters\n  ${seen}\n  ${q}`);
        }
        byFold.set(fold, q);
      }
    }
  }
});

/* ── seeded rotation ───────────────────────────────────────────────────── */

test("same seed → same set; some other seed → a different rotation", () => {
  const ctx: ChatPageContext = { route: "/mercados", country: "PRY" };
  const a = starterQuestions(ctx, "es", fakeCat, 0.123);
  const b = starterQuestions(ctx, "es", fakeCat, 0.123);
  expect(a).toEqual(b);
  // Over a spread of seeds a big pool must produce more than one ordering.
  const variants = new Set(
    [0, 0.2, 0.4, 0.6, 0.8].map((s) => JSON.stringify(starterQuestions(ctx, "es", fakeCat, s))),
  );
  expect(variants.size).toBeGreaterThan(1);
});

test("seededShuffle is deterministic and order-changing on big arrays", () => {
  const arr = Array.from({ length: 10 }, (_, i) => `q${i}`);
  expect(seededShuffle(arr, 0.5)).toEqual(seededShuffle(arr, 0.5));
  expect(seededShuffle(arr, 0.5)).not.toEqual(seededShuffle(arr, 0.9));
  // Never mutates, never loses entries.
  expect(arr[0]).toBe("q0");
  expect(new Set(seededShuffle(arr, 0.7)).size).toBe(10);
});

/* ── {country} interpolation ───────────────────────────────────────────── */

test("{country} templates interpolate on a country page and never leak the token", () => {
  const seeds = [0, 0.25, 0.5, 0.75, 0.99];
  let sawCountry = false;
  for (const seed of seeds) {
    const out = starterQuestions({ route: "/soberania-computo", country: "PRY" }, "es", fakeCat, seed);
    for (const q of out) expect(q).not.toContain("{country}");
    if (out.some((q) => q.includes("Paraguay"))) sawCountry = true;
  }
  expect(sawCountry).toBe(true);
});

test("without a country, {country} templates are skipped, not rendered raw", () => {
  for (const key of Object.keys(ROUTE_POOLS)) {
    for (const seed of [0, 0.33, 0.66]) {
      const out = starterQuestions({ route: key }, "es", fakeCat, seed);
      for (const q of out) expect(q).not.toContain("{country}");
    }
  }
});

test("no catalog still yields a full route-aware set (labels just can't localize)", () => {
  const out = starterQuestions({ route: "/calendario" }, "pt", undefined, 0.1);
  expect(out.length).toBeGreaterThanOrEqual(6);
  for (const q of out) expect(q).not.toContain("{country}");
});

/* ── the starters follow the section the reader is actually in ───── */

test("sectionScore rewards shared content words and ignores short ones", () => {
  expect(sectionScore("¿Quién lidera el Índice de Cobertura Regulatoria (ICR)?", "Cobertura regulatoria por pilar")).toBeGreaterThan(0);
  // "de", "la", "el" are below the 4-letter floor, so a stopword overlap alone
  // must not lift an unrelated question.
  expect(sectionScore("¿Qué elecciones vienen en los próximos 12 meses?", "La ley de datos")).toBe(0);
  expect(sectionScore("cualquier cosa", undefined)).toBe(0);
});

test("a matching section lifts its question to the front of the route pool", () => {
  const route = "/governance/regulacion";
  const plain = starterQuestions({ route }, "es", fakeCat, 0.42);
  const scoped = starterQuestions({ route }, "es", fakeCat, 0.42, "Índice de Cobertura Regulatoria");
  expect(scoped[0]).toContain("Cobertura Regulatoria");
  // Ranking only — nothing invented, nothing duplicated, same set size.
  expect(scoped.length).toBe(plain.length);
  expect(new Set(scoped).size).toBe(scoped.length);
  const candidates = new Set([...ROUTE_POOLS[route].es, ...plain]);
  for (const q of scoped) expect(candidates.has(q)).toBe(true);
});

test("a section that matches nothing leaves the seeded order untouched", () => {
  for (const route of ["/pilotos", "/mercados", "/casos"]) {
    const plain = starterQuestions({ route }, "es", fakeCat, 0.7);
    expect(starterQuestions({ route }, "es", fakeCat, 0.7, "zzzz qqqq wwww")).toEqual(plain);
  }
});

test("section ranking is deterministic for a given seed", () => {
  const a = starterQuestions({ route: "/pilotos" }, "en", fakeCat, 0.21, "Investment readiness");
  const b = starterQuestions({ route: "/pilotos" }, "en", fakeCat, 0.21, "Investment readiness");
  expect(a).toEqual(b);
});

test("specific routes prefer their pool over generic country/educación templates", () => {
  const out = starterQuestions({ route: "/governance/regulacion", country: "PRY" }, "es", fakeCat, 0.42);
  expect(out.some((q) => q.includes("educación") || q.includes("Educación"))).toBe(false);
  expect(out.some((q) => q.includes("regulator") || q.includes("ICR") || q.includes("IA"))).toBe(true);
  expect(out.some((q) => q === "¿Qué países ya tienen una ley de IA?")).toBe(false);
});

test("atlas country page uses the atlas pool, not root defaults", () => {
  const out = starterQuestions({ route: "/atlas/PRY" }, "es", fakeCat, 0.5);
  expect(out.some((q) => q.includes("Paraguay"))).toBe(true);
  expect(out.every((q) => q === "¿Qué países ya tienen una ley de IA?" || q === "¿Quién lidera la región en cómputo e IA?")).toBe(false);
});

test("parameter templates only appear when a parameter card is open", () => {
  const without = starterQuestions({ route: "/atlas/PRY" }, "es", fakeCat, 0.33);
  const withParam = starterQuestions({ route: "/atlas/PRY", parameter: "salud" }, "es", fakeCat, 0.33);
  expect(without.some((q) => q.includes("educación"))).toBe(false);
  expect(withParam.some((q) => q.includes("educación"))).toBe(true);
});
