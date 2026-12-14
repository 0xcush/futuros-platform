// Pins the Governance Engine alias on /pilares (canon: state/FOUR_PILLARS.md).
// Pillar 3's title carries the grant-frame alias in every
// language, and the thesis states the mapping (alias = P3 plus P4's decision
// layer, four-pillar canon intact) so the SPA narrative cannot drift from the
// docs site. check-i18n enforces key parity; this enforces the copy itself.

import { test, expect } from "bun:test";
import es from "@/i18n/es/routes-pilares.json";
import en from "@/i18n/en/routes-pilares.json";
import pt from "@/i18n/pt/routes-pilares.json";

const DICTS: Record<string, Record<string, string>> = { es, en, pt };

const ALIAS: Record<string, string> = {
  es: "Motor de Gobernanza",
  en: "Governance Engine",
  pt: "Motor de Governança",
};

// The canonical name must survive alongside the alias: the alias is a
// presentation frame, never a rename.
const CANON: Record<string, string> = {
  es: "Gobernanza y Democracia",
  en: "Governance & Democracy",
  pt: "Governança e Democracia",
};

for (const lang of ["es", "en", "pt"]) {
  test(`${lang}: pillar 3 title carries the alias without dropping the canonical name`, () => {
    const name = DICTS[lang]["pilares.p3.name"] ?? "";
    expect(name).toContain(CANON[lang]);
    expect(name).toContain(ALIAS[lang]);
  });

  test(`${lang}: the thesis states the grant-frame mapping (alias absorbs pillar 4's decision layer)`, () => {
    const thesis = DICTS[lang]["pilares.p3.thesis"] ?? "";
    expect(thesis).toContain(ALIAS[lang]);
    // The mapping sentence names pillar 4 explicitly; without it the alias
    // reads as a plain rename instead of the three-pillar projection.
    expect(thesis.toLowerCase()).toContain(lang === "en" ? "pillar 4" : "pilar 4");
  });

  test(`${lang}: no em dashes in the new copy (check-emdash-drift gates the build)`, () => {
    const offenders = Object.entries(DICTS[lang])
      .filter(([, v]) => v.includes("—"))
      .map(([k]) => k);
    expect(offenders).toEqual([]);
  });
}

// ── the four pillars and the ten ejes are two taxonomies ──────────────
//
// The audit found six nouns in use for the ten sectoral units. The ruling
// (state/TAXONOMY_GLOSSARY.md) is EJE / AXIS / EIXO for the ten, while the four
// strategic pillars keep "pilar" by deliberate naming decision. /pilares is the
// one page where both appear, so it is the one page where a reader can conclude
// they are the same list. flywheel_hint is what stops that, and it can only do
// so while it (a) names the count of each and (b) uses the post-ruling noun.

const TAXONOMY_HINT: Record<string, { pillars: RegExp; axes: RegExp; retired: RegExp }> = {
  es: {
    pillars: /cuatro pilares/i,
    axes: /10 ejes sectoriales/i,
    retired: /(dimensiones|par[áa]metros) sectoriales/i,
  },
  en: {
    pillars: /four pillars/i,
    axes: /10 sectoral axes/i,
    retired: /sectoral (dimensions|parameters)/i,
  },
  pt: {
    pillars: /quatro pilares/i,
    axes: /10 eixos setoriais/i,
    retired: /(dimensões|parâmetros) setoriais/i,
  },
};

for (const lang of ["es", "en", "pt"]) {
  test(`${lang}: the flywheel hint separates the four pillars from the ten ejes`, () => {
    const hint = DICTS[lang]["pilares.flywheel_hint"] ?? "";
    expect(hint).toMatch(TAXONOMY_HINT[lang].pillars);
    expect(hint).toMatch(TAXONOMY_HINT[lang].axes);
    expect(hint).not.toMatch(TAXONOMY_HINT[lang].retired);
  });
}
