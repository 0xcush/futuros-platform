import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  bakeResearchLibrary,
  buildEntry,
  clipResumen,
  countTableRows,
  countryNameRowsFrom,
  dateFromFilename,
  detectCountries,
  firstParagraph,
  parseFrontmatter,
  slugFromFilename,
  uniqueDois,
  uniqueUrls,
  wordCount,
} from "./bake-research-library";
import type { ResearchTipo } from "../src/types/research-library";

const ROOT = new URL("..", import.meta.url).pathname;

const ROWS = countryNameRowsFrom([
  {
    iso3: "ARG",
    name: "Argentina",
    name_en: "Argentina",
    name_pt: "Argentina",
  },
  {
    iso3: "MEX",
    name: "México",
    name_en: "Mexico",
    name_pt: "México",
  },
  {
    iso3: "PER",
    name: "Perú",
    name_en: "Peru",
    name_pt: "Peru",
  },
]);

const SAMPLE = `---
title: "Cuidados y empleo femenino"
date: "2026-09-16"
type: deep-dive
iso3: ARG
related_pillars: ["1", "2"]
anillo: "0"
---

# Cuidados, productividad y empleo femenino

Las transferencias condicionadas en América Latina elevan asistencia escolar. Eso no resuelve la restricción de tiempo de las mujeres adultas en Argentina.

## 1. Evidencia

| Resultado | Fuente |
|---|---|
| CCT ↑ asistencia | Evaluaciones PATH |
| Ahorro forzado | \`10.1257/app.20170008\` |

Ver CEPAL (2024) [https://www.cepal.org/es] y el DOI 10.1111/jcpp.13499.

## Anexo de verificación

HEAD de URLs, 12 de 12.

## Revisión de pares

Pase adversarial 2026-09-16.

Qué falsaría este informe: un ECA en LAC que muestre empleo materno sin cupos 0–5.
`;

function sampleDoc(tipo: ResearchTipo = "sector") {
  return buildEntry({
    relPath: "research/sectors/2026-09-16-angulo-cuidados-productividad.md",
    filename: "2026-09-16-angulo-cuidados-productividad.md",
    raw: SAMPLE,
    tipo,
    rows: ROWS,
    slug: slugFromFilename("2026-09-16-angulo-cuidados-productividad.md"),
  });
}

test("slug drops the leading date and extension", () => {
  expect(slugFromFilename("2026-09-16-angulo-cuidados-productividad.md")).toBe(
    "angulo-cuidados-productividad",
  );
  expect(dateFromFilename("2026-09-16-dossier-argentina.md")).toBe("2026-09-16");
});

test("frontmatter title beats the first heading", () => {
  const { fields, body } = parseFrontmatter(SAMPLE);
  expect(fields.title).toBe("Cuidados y empleo femenino");
  expect(fields.iso3).toBe("ARG");
  expect(body.startsWith("# Cuidados")).toBe(true);
});

test("resumen is the first prose paragraph, clipped on a word boundary", () => {
  const p = firstParagraph(parseFrontmatter(SAMPLE).body);
  expect(p.startsWith("Las transferencias")).toBe(true);
  expect(p.includes("#")).toBe(false);
  expect(clipResumen("uno dos tres cuatro", 10)).toBe("uno dos…");
});

test("rigor metrics count URLs, DOIs, table rows and words from the file", () => {
  const doc = sampleDoc();
  expect(doc.fuentes).toBeGreaterThanOrEqual(1);
  expect(uniqueUrls(SAMPLE).some((u) => u.includes("cepal.org"))).toBe(true);
  expect(uniqueDois(SAMPLE)).toContain("10.1257/app.20170008");
  expect(uniqueDois(SAMPLE)).toContain("10.1111/jcpp.13499");
  expect(countTableRows(parseFrontmatter(SAMPLE).body)).toBe(3);
  expect(wordCount(parseFrontmatter(SAMPLE).body)).toBeGreaterThan(40);
  expect(doc.tiene_anexo_verificacion).toBe(true);
  expect(doc.tiene_revision_pares).toBe(true);
  expect(doc.tiene_falsadores).toBe(true);
});

test("country detection uses the 25-country name list plus frontmatter iso3", () => {
  const doc = sampleDoc();
  expect(doc.paises).toContain("ARG");
  expect(detectCountries("México y Peru firmaron", ROWS).sort()).toEqual(["MEX", "PER"]);
  expect(detectCountries("mexicanos sin el nombre", ROWS)).toEqual([]);
});

test("prebuild:full and prebuild:fast both run the research-library bake", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const full: string = pkg.scripts["prebuild:full"];
  const fast: string = pkg.scripts["prebuild:fast"];
  expect(full).toContain("scripts/bake-research-library.ts");
  expect(fast).toContain("scripts/bake-research-library.ts");
});

test("bake-all runs the research-library stage", () => {
  const src = readFileSync(join(ROOT, "scripts", "bake-all.ts"), "utf8");
  expect(src).toContain("bakeResearchLibrary");
});

// The research corpus is not part of the public repository; the bake still runs on an empty corpus.
test.skipIf(!existsSync(join(ROOT, "research")))("bakeResearchLibrary writes an index and one JSON per document", () => {
  const { count, skipped } = bakeResearchLibrary(ROOT);
  expect(count).toBeGreaterThan(10);
  expect(skipped.length).toBeGreaterThan(0);
  expect(existsSync(join(ROOT, "public", "data", "research-library.json"))).toBe(true);
  const index = JSON.parse(readFileSync(join(ROOT, "public", "data", "research-library.json"), "utf8"));
  expect(index.count).toBe(count);
  expect(index.documents).toHaveLength(count);
  const first = index.documents[0];
  expect(existsSync(join(ROOT, "public", "research", `${first.slug}.json`))).toBe(true);
  const full = JSON.parse(readFileSync(join(ROOT, "public", "research", `${first.slug}.json`), "utf8"));
  expect(typeof full.markdown).toBe("string");
  expect(full.markdown.length).toBeGreaterThan(200);
  expect(full.titulo).toBe(first.titulo);
});
