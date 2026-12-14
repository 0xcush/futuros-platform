import { countryByIso } from "@/data/geographies";
import type { ParameterSlug } from "@futuros/shared";

/**
 * External legal-database references for a (pillar × country).
 *
 * These are NOT instruments — they are deep-links into credible, cite-only legal
 * registries (we never re-host their content; honesty contract). Each pattern
 * below was probe-verified (2026-06-14) to return a real, country-filtered page
 * for at least two countries, so the link is authoritative rather than a
 * fabricated record. Computed client-side from (pillar, iso3) so the references
 * surface on every country cell — including those with zero tracked instruments,
 * where pointing at the source registry is exactly the honest thing to do.
 *
 * Sources whose per-country pattern could not be verified (FAOLEX/NATLEX/RISE are
 * bot-gated; OECD.AI/UNESCO had no stable country path; WHO MiNDbank's domain is
 * parked) are deliberately omitted rather than shipped as guessed/dead links.
 */
export interface RegExternalRef {
  key: string;
  name: string;
  note: string;
  url: string;
}

function slug(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

interface RefPattern {
  key: string;
  name: string;
  note: string;
  pillars: ParameterSlug[];
  url: (c: { iso2: string; name_en: string }) => string;
}

const PATTERNS: RefPattern[] = [
  {
    key: "ECOLEX",
    name: "ECOLEX",
    note: "Legislación ambiental (FAO · IUCN · UNEP)",
    pillars: ["medio-ambiente-clima"],
    url: (c) => `https://www.ecolex.org/result/?type=legislation&xcountry=${encodeURIComponent(c.name_en)}`,
  },
  {
    key: "CLIMATE_LAWS",
    name: "Climate Change Laws of the World",
    note: "Leyes y políticas climáticas (Climate Policy Radar, CC-BY)",
    pillars: ["medio-ambiente-clima", "infraestructura", "gobernanza-democratica"],
    url: (c) => `https://climate-laws.org/geographies/${slug(c.name_en)}`,
  },
  {
    key: "DLA_DP",
    name: "DLA Piper · Protección de Datos",
    note: "Marco de protección de datos por jurisdicción",
    pillars: ["justicia-estado-derecho", "innovacion-soberania-tecnologica"],
    url: (c) => `https://www.dlapiperdataprotection.com/index.html?t=law&c=${c.iso2}`,
  },
];

/** Verified external legal-DB deep-links for a (pillar × country). */
export function externalReferences(pillar: string, iso3: string): RegExternalRef[] {
  const c = countryByIso(iso3);
  if (!c) return [];
  const ctx = { iso2: c.iso2, name_en: c.name_en ?? c.name };
  return PATTERNS.filter((p) => p.pillars.includes(pillar as ParameterSlug)).map((p) => ({
    key: p.key,
    name: p.name,
    note: p.note,
    url: p.url(ctx),
  }));
}
