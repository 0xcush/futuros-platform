/**
 * Regulatory Observatory — credible-source registry.
 *
 * One `SourceRecord` per legal database that feeds the regulation matrix, mapped
 * to the 10 Futuros pillars. This is the catalog of WHERE the law records come
 * from; the bake (scripts/bake-regulation.ts) consolidates the already-real
 * internal seeds, and scripts/sources/regulation.ts attempts live ingestion from
 * the CC-BY machine-readable sources (Constitute, Climate Change Laws).
 *
 * Honesty / license gate (scripts/sources/registry/schema.ts): a source whose
 * license forbids redistribution (`redistribute:false`, i.e. cite-only) may only
 * ever be a CITATION REFERENCE — never wired to a value-producing engine. That's
 * why the cite-only external legal DBs are `status:"ready"` (queued, not wired):
 * we surface the instrument's title + deep-link to the source record, we never
 * re-host the legal text. The CC-BY sources that ARE ingested as records
 * (CONSTITUTE, CLIMATE_LAWS → public/data/regulation-raw/) are `status:"wired"`,
 * as are the first-party consolidations (AI_GOV, BILLS, CONST, CURATED_LAW).
 */

import { type SourceRecord, assertRegistryValid } from "./schema";
import type { ParameterSlug } from "../../../src/types/regulation";
import type { RegulationSourceEntry } from "../../../src/types/regulation";

// ─── shared helpers (mirror scripts/sources/registry/sources.ts) ─────────────
/** External legal DBs are surfaced live; we only check the endpoint is alive. */
const LIVE = (sample_n: number): SourceRecord["verify"] => ({ sample_n, method: "liveness-only" });
const REFETCH = (sample_n: number): SourceRecord["verify"] => ({ sample_n, method: "refetch-compare" });
const CITE_ONLY: SourceRecord["license"] = {
  kind: "cite-only",
  redistribute: false,
  note: "Title + deep-link to the source record only; legal text not re-hosted.",
};
const CCBY: SourceRecord["license"] = { kind: "cc-by", redistribute: true, note: "CC-BY — redistributable with attribution." };
const OPEN: SourceRecord["license"] = { kind: "open", redistribute: true };
const INTERNAL: SourceRecord["license"] = { kind: "open", redistribute: true, note: "Internal consolidated public-record data (owned)." };
const NONE: SourceRecord["auth"] = { kind: "none" };

export const REGULATION_SOURCES: SourceRecord[] = [
  // ─── External legal databases — cite-only (reference, never re-hosted) ──────
  {
    key: "NATLEX", name: "NATLEX (ILO — labour & social-security law)", tier: "secondary", priority: "P1", status: "ready",
    engine: "entity", license: CITE_ONLY, auth: NONE,
    endpoint: "https://natlex.ilo.org",
    deep_link: "https://natlex.ilo.org/dyn/natlex2/natlex2/files/{id}",
    cadence_days: 90, geos: "ALL", geo_level: "country",
    pillars: ["trabajo-economia", "cohesion-social-inclusion", "justicia-estado-derecho"],
    expected_volume: 3000, verify: LIVE(10),
    notes: "ILO's national labour, social-security & human-rights legislation DB. ~tens of thousands of records globally; cite-only.",
  },
  {
    key: "ECOLEX", name: "ECOLEX (IUCN/FAO/UNEP — environmental law)", tier: "secondary", priority: "P1", status: "ready",
    engine: "entity", license: CITE_ONLY, auth: NONE,
    endpoint: "https://www.ecolex.org",
    deep_link: "https://www.ecolex.org/details/legislation/{slug}",
    cadence_days: 90, geos: "ALL", geo_level: "country",
    pillars: ["medio-ambiente-clima"],
    expected_volume: 2000, verify: LIVE(10),
    notes: "Gateway to environmental law (IUCN + FAO + UNEP). Legislation, treaties, jurisprudence. Cite-only.",
  },
  {
    key: "FAOLEX", name: "FAOLEX (FAO — food, agriculture & natural-resources law)", tier: "secondary", priority: "P1", status: "ready",
    engine: "entity", license: CITE_ONLY, auth: NONE,
    endpoint: "https://www.fao.org/faolex",
    deep_link: "https://www.fao.org/faolex/results/details/en/c/{id}",
    cadence_days: 90, geos: "ALL", geo_level: "country",
    pillars: ["medio-ambiente-clima", "salud"],
    expected_volume: 2500, verify: LIVE(10),
    notes: "FAO legislative DB: agriculture, water, fisheries, food safety. Cite-only.",
  },
  {
    key: "WIPO_LEX", name: "WIPO Lex (intellectual-property & tech law)", tier: "secondary", priority: "P1", status: "ready",
    engine: "entity", license: CITE_ONLY, auth: NONE,
    endpoint: "https://www.wipo.int/wipolex",
    deep_link: "https://www.wipo.int/wipolex/en/legislation/details/{id}",
    cadence_days: 180, geos: "ALL", geo_level: "country",
    pillars: ["innovacion-soberania-tecnologica"],
    expected_volume: 1500, verify: LIVE(10),
    notes: "IP laws, treaties & related tech/data legislation by jurisdiction. Cite-only.",
  },
  {
    key: "CONSTITUTE", name: "Constitute Project (constitutions)", tier: "secondary", priority: "P0", status: "wired",
    engine: "entity", license: CCBY, auth: NONE,
    endpoint: "https://www.constituteproject.org",
    deep_link: "https://www.constituteproject.org/constitution/{slug}",
    cadence_days: 365, geos: "ALL", geo_level: "country",
    pillars: ["gobernanza-democratica", "justicia-estado-derecho"],
    expected_volume: 50, verify: REFETCH(10),
    notes: "World's constitutions, tagged by topic. CC-BY (redistributable). INGESTED: records live in regulation-raw/CONSTITUTE.json and feed the matrix.",
  },
  {
    key: "CLIMATE_LAWS", name: "Climate Change Laws of the World (Climate Policy Radar)", tier: "secondary", priority: "P0", status: "wired",
    engine: "entity", license: CCBY, auth: NONE,
    endpoint: "https://climate-laws.org",
    deep_link: "https://climate-laws.org/document/{slug}",
    cadence_days: 90, geos: "ALL", geo_level: "country",
    pillars: ["medio-ambiente-clima", "infraestructura", "gobernanza-democratica"],
    expected_volume: 1500, verify: REFETCH(10),
    notes: "Grantham/LSE + Climate Policy Radar. Climate & energy laws/policies by country. CC-BY. INGESTED: records live in regulation-raw/CLIMATE_LAWS.json and feed the matrix.",
  },
  {
    key: "SHERLOC", name: "UNODC SHERLOC (crime & criminal-justice law)", tier: "secondary", priority: "P1", status: "ready",
    engine: "entity", license: CITE_ONLY, auth: NONE,
    endpoint: "https://sherloc.unodc.org",
    deep_link: "https://sherloc.unodc.org/cld/v3/sherloc/legdb/{id}",
    cadence_days: 180, geos: "ALL", geo_level: "country",
    pillars: ["seguridad", "justicia-estado-derecho"],
    expected_volume: 800, verify: LIVE(10),
    notes: "UNODC legislation DB on organized crime, trafficking, cybercrime, terrorism. Cite-only.",
  },
  {
    key: "DIGITAL_POLICY_ALERT_REG", name: "Digital Policy Alert (digital/AI regulation)", tier: "secondary", priority: "P0", status: "wired",
    engine: "entity",
    license: {
      kind: "non-commercial",
      redistribute: true,
      aggregates_only: true,
      note: "CC BY-NC 4.0 (site footer); event metadata / country aggregates",
    },
    auth: NONE,
    endpoint: "https://api.globaltradealert.org/dpa/event/latest_events/",
    deep_link: "https://digitalpolicyalert.org/event/{id}",
    cadence_days: 7, geos: "ALL", geo_level: "country",
    pillars: ["innovacion-soberania-tecnologica", "gobernanza-democratica", "justicia-estado-derecho"],
    expected_volume: 2000, verify: REFETCH(10),
    notes: "CC BY-NC 4.0. Country-series bake uses DIGITAL_POLICY_ALERT / DPALERT in the main registry.",
  },
  {
    key: "OECD_AI", name: "OECD.AI Policy Observatory (national AI policy)", tier: "secondary", priority: "P1", status: "ready",
    engine: "entity", license: CITE_ONLY, auth: NONE,
    endpoint: "https://oecd.ai",
    deep_link: "https://oecd.ai/en/dashboards/policy-initiatives/{id}",
    cadence_days: 90, geos: "ALL", geo_level: "country",
    pillars: ["innovacion-soberania-tecnologica"],
    expected_volume: 500, verify: LIVE(10),
    notes: "National AI strategies & policy initiatives, incl. LAC. Cite-only.",
  },
  {
    key: "UNESCO_RTE", name: "UNESCO — Right to Education / education-law profiles", tier: "secondary", priority: "P2", status: "ready",
    engine: "entity", license: CITE_ONLY, auth: NONE,
    endpoint: "https://education-profiles.org",
    deep_link: "https://education-profiles.org/{slug}",
    cadence_days: 365, geos: "ALL", geo_level: "country",
    pillars: ["educacion"],
    expected_volume: 200, verify: LIVE(10),
    notes: "UNESCO country education-law & policy profiles (PEER). Cite-only.",
  },
  // NB: WHO MiNDbank (mindbank.info) was dropped 2026-06-14 — the domain is now
  // parked/for-sale (discontinued), so it can't honestly back a source card.
  {
    key: "RTI_RATING", name: "RTI Rating (right-to-information / transparency law)", tier: "secondary", priority: "P2", status: "ready",
    engine: "entity", license: CITE_ONLY, auth: NONE,
    endpoint: "https://www.rti-rating.org",
    deep_link: "https://www.rti-rating.org/country-data/{slug}",
    cadence_days: 365, geos: "ALL", geo_level: "country",
    pillars: ["gobernanza-democratica"],
    expected_volume: 25, verify: LIVE(10),
    notes: "Access-to-information legal-framework scores by country (CLD + AIE). Cite-only.",
  },
  {
    key: "DLA_DP", name: "DLA Piper Data Protection Laws of the World", tier: "secondary", priority: "P2", status: "ready",
    engine: "entity", license: CITE_ONLY, auth: NONE,
    endpoint: "https://www.dlapiperdataprotection.com",
    deep_link: "https://www.dlapiperdataprotection.com/index.html?t=law&c={iso2}",
    cadence_days: 180, geos: "ALL", geo_level: "country",
    pillars: ["justicia-estado-derecho", "innovacion-soberania-tecnologica"],
    expected_volume: 50, verify: LIVE(10),
    notes: "Comparative data-protection law by jurisdiction. Cite-only.",
  },
  {
    key: "ITU_GCI", name: "ITU Global Cybersecurity Index (cyber law & strategy)", tier: "secondary", priority: "P2", status: "ready",
    engine: "entity", license: CITE_ONLY, auth: NONE,
    endpoint: "https://www.itu.int/en/ITU-D/Cybersecurity",
    deep_link: "https://www.itu.int/en/ITU-D/Cybersecurity/Pages/global-cybersecurity-index.aspx",
    cadence_days: 365, geos: "ALL", geo_level: "country",
    pillars: ["seguridad", "infraestructura"],
    expected_volume: 25, verify: LIVE(10),
    notes: "ITU GCI: legal/technical/organizational cybersecurity measures by country. Cite-only.",
  },
  {
    key: "RISE_ESMAP", name: "RISE (World Bank ESMAP — energy regulation)", tier: "secondary", priority: "P2", status: "ready",
    engine: "entity", license: OPEN, auth: NONE,
    endpoint: "https://rise.esmap.org",
    deep_link: "https://rise.esmap.org/country/{slug}",
    cadence_days: 365, geos: "ALL", geo_level: "country",
    pillars: ["infraestructura", "medio-ambiente-clima"],
    expected_volume: 25, verify: LIVE(10),
    notes: "Regulatory Indicators for Sustainable Energy — energy-access, efficiency & renewables policy. Open.",
  },

  // ─── Internal seeds — already-real consolidated public-record data ──────────
  {
    key: "AI_GOV", name: "Futuros AI-governance map (internal consolidation)", tier: "curated", priority: "P0", status: "wired",
    engine: "entity", license: INTERNAL, auth: NONE,
    endpoint: "public/data/ai-governance/{iso3}.json",
    cadence_days: 30, geos: "ALL", geo_level: "country",
    pillars: ["innovacion-soberania-tecnologica", "justicia-estado-derecho"],
    expected_volume: 125, verify: REFETCH(10),
    notes: "Per-country data-protection, national AI strategy, AI law, sandbox & authority. Public record; powers /governance/ia.",
  },
  {
    key: "BILLS", name: "Futuros legislative bill tracker (internal)", tier: "curated", priority: "P0", status: "wired",
    engine: "entity", license: INTERNAL, auth: NONE,
    endpoint: "public/data/legislation/bills.json",
    cadence_days: 14, geos: "ALL", geo_level: "country",
    pillars: [
      "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
      "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
      "cohesion-social-inclusion", "gobernanza-democratica",
    ],
    expected_volume: 76, verify: REFETCH(10),
    notes: "Tracked bills across all 10 pillars w/ flag + analysis; powers /governance/propuestas + oracle.",
  },
  {
    key: "CONST", name: "Futuros constitutional-process tracker (internal)", tier: "curated", priority: "P0", status: "wired",
    engine: "entity", license: INTERNAL, auth: NONE,
    endpoint: "public/data/constitutional/{iso3}.json",
    cadence_days: 30, geos: "ALL", geo_level: "country",
    pillars: ["gobernanza-democratica", "justicia-estado-derecho"],
    expected_volume: 12, verify: REFETCH(10),
    notes: "Constitutional reforms/referenda/assemblies; powers /governance/constitucional.",
  },
  {
    key: "CURATED_LAW", name: "Futuros curated legal catalog (web-verified, per country)", tier: "curated", priority: "P0", status: "wired",
    engine: "entity", license: INTERNAL, auth: NONE,
    endpoint: "public/data/regulation-raw/CURATED__{iso3}.json",
    cadence_days: 180, geos: "ALL", geo_level: "country",
    pillars: [
      "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
      "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
      "cohesion-social-inclusion", "gobernanza-democratica",
    ],
    expected_volume: 1200, verify: LIVE(25),
    notes: "Curated principal framework laws + recent reforms per pillar×country, web-researched with a deep link to the official gazette / national legal-information system per instrument (title + citation only; legal text never re-hosted).",
  },
];

/** Public-facing projection for the observatory index (_index.json.sources). */
export function regulationSourceEntries(): RegulationSourceEntry[] {
  return REGULATION_SOURCES.map((r) => ({
    key: r.key,
    name: r.name,
    pillars: r.pillars as ParameterSlug[],
    url: r.endpoint.startsWith("http")
      ? r.endpoint
      : `https://futuros.xyz/${r.endpoint.replace(/^public\//, "")}`,
    status: r.status,
    note: r.notes,
  }));
}

// Self-check: the license gate must hold (run when invoked directly).
if (import.meta.main) {
  assertRegistryValid(REGULATION_SOURCES);
  console.log(`[regulation-sources] ${REGULATION_SOURCES.length} sources, registry valid`);
}
