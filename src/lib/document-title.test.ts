// Tests for the per-route `<title>` rule and the atlas country
// route it depends on. Both modules are pure by design, so the
// routing rules are checked here rather than through a mounted router.
// Run with `bun test src/lib/document-title.test.ts`.

import { expect, test } from "bun:test";
import { documentTitleFor, sectionKeyFor } from "./document-title";
import { atlasIsoFromPath, atlasPathFor, isAtlasPath } from "./atlas-route";

/** Stand-in dictionary: enough keys to prove resolution, not a real locale. */
const DICT: Record<string, Record<string, string>> = {
  es: {
    "app.name": "Futuros",
    "app.title": "Futuros · atlas regional de América Latina",
    "nav.pilots": "Pilotos",
    "nav.personas": "Personas",
    "nav.comparar": "Comparar",
    "nav.inteligencia": "Inteligencia",
    "nav.governance": "Gobernanza",
    "nav.send_pilot": "Enviar piloto",
    "nav.pilots_portfolio": "Portafolio",
    "nav.indice": "Índice",
    "nav.indices": "Índices y método",
  },
  en: {
    "app.name": "Futuros",
    "app.title": "Futuros · Latin America regional atlas",
    "nav.pilots": "Pilots",
    "nav.personas": "People",
    "nav.comparar": "Compare",
    "nav.inteligencia": "Intelligence",
    "nav.governance": "Governance",
    "nav.send_pilot": "Submit pilot",
    "nav.pilots_portfolio": "Portfolio",
    "nav.indice": "Index",
    "nav.indices": "Indices & method",
  },
  pt: {
    "app.name": "Futuros",
    "app.title": "Futuros · atlas regional da América Latina",
    "nav.pilots": "Pilotos",
    "nav.personas": "Pessoas",
    "nav.comparar": "Comparar",
    "nav.inteligencia": "Inteligência",
    "nav.governance": "Governança",
    "nav.send_pilot": "Enviar piloto",
    "nav.pilots_portfolio": "Portfólio",
    "nav.indice": "Índice",
    "nav.indices": "Índices e método",
  },
};

const tFor = (lang: "es" | "en" | "pt") => (k: string) => DICT[lang][k] ?? k;

/* ── the seven public routes must not share one title ─────────────── */

test("each public route resolves to its own section key", () => {
  const routes = [
    "/atlas",
    "/pilotos",
    "/personas",
    "/comparar",
    "/inteligencia",
    "/governance",
    "/enviar-piloto",
  ];
  const titles = routes.map((r) => documentTitleFor(r, "en", tFor("en")));
  expect(new Set(titles).size).toBe(routes.length);
});

test("the same route reads differently in each language", () => {
  const es = documentTitleFor("/personas", "es", tFor("es"));
  const en = documentTitleFor("/personas", "en", tFor("en"));
  const pt = documentTitleFor("/personas", "pt", tFor("pt"));
  expect(es).toBe("Futuros · Personas");
  expect(en).toBe("Futuros · People");
  expect(pt).toBe("Futuros · Pessoas");
  // PT is its own string, not the Spanish one served through a fallback.
  expect(pt).not.toBe(es);
});

test("/atlas keeps the platform title; unmapped routes fall back to it", () => {
  expect(documentTitleFor("/atlas", "pt", tFor("pt"))).toBe(DICT.pt["app.title"]);
  expect(documentTitleFor("/some/unregistered/thing", "en", tFor("en"))).toBe(DICT.en["app.title"]);
});

test("prefix matching is segment-aware and longest-first", () => {
  expect(sectionKeyFor("/indice")).toBe("nav.indice");
  expect(sectionKeyFor("/indices")).toBe("nav.indices");
  expect(sectionKeyFor("/pilotos/portfolio")).toBe("nav.pilots_portfolio");
  expect(sectionKeyFor("/pilotos/some-slug")).toBe("nav.pilots");
  expect(sectionKeyFor("/biblioteca")).toBe("nav.biblioteca");
  expect(sectionKeyFor("/biblioteca/angulo-cuidados-productividad")).toBe("nav.biblioteca");
  expect(sectionKeyFor("/pilotos/")).toBe("nav.pilots");
  expect(sectionKeyFor("/investigacion/biblioteca")).toBe("nav.investigacion_biblioteca");
  expect(sectionKeyFor("/investigacion")).toBe("nav.investigacion");
  // A route that merely shares a leading substring is not a match.
  expect(sectionKeyFor("/comparar-algo")).toBeNull();
});

test("the /gobernanza alias titles as governance in every language", () => {
  expect(sectionKeyFor("/gobernanza")).toBe("nav.governance");
  expect(sectionKeyFor("/gobernanza/regulacion")).toBe("nav.governance");
  expect(documentTitleFor("/gobernanza", "es", tFor("es"))).toBe(
    documentTitleFor("/governance", "es", tFor("es")),
  );
});

/* ── the country route ──────────────────────────────────────────── */

test("a country page titles with the country's localized name", () => {
  expect(documentTitleFor("/atlas/BRA", "es", tFor("es"))).toBe("Futuros · Brasil");
  expect(documentTitleFor("/atlas/BRA", "en", tFor("en"))).toBe("Futuros · Brazil");
});

test("atlasIsoFromPath normalizes case and rejects codes off the roster", () => {
  expect(atlasIsoFromPath("/atlas/bra")).toBe("BRA");
  expect(atlasIsoFromPath("/atlas/BRA/")).toBe("BRA");
  expect(atlasIsoFromPath("/atlas")).toBeNull();
  expect(atlasIsoFromPath("/atlas/ZZZ")).toBeNull();
  expect(atlasIsoFromPath("/atlas/BRA/extra")).toBeNull();
  expect(atlasIsoFromPath("/pilotos/BRA")).toBeNull();
});

test("atlasPathFor round-trips and degrades to the region view", () => {
  expect(atlasPathFor("BRA")).toBe("/atlas/BRA");
  expect(atlasIsoFromPath(atlasPathFor("mex"))).toBe("MEX");
  expect(atlasPathFor(null)).toBe("/atlas");
  expect(atlasPathFor("ZZZ")).toBe("/atlas");
});

test("isAtlasPath covers the country route without matching lookalikes", () => {
  expect(isAtlasPath("/atlas")).toBe(true);
  expect(isAtlasPath("/atlas/BRA")).toBe(true);
  expect(isAtlasPath("/atlas-algo")).toBe(false);
  expect(isAtlasPath("/pilotos")).toBe(false);
});
