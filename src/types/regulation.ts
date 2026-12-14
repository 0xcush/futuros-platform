/**
 * Regulatory Observatory schema.
 *
 * The unified model for "all regulation, every country, every pillar". It
 * generalises the AI-governance per-country schema (src/types/governance.ts)
 * from the digital/AI beat to the full 10-pillar × 25-country matrix, and
 * folds in the existing bill tracker (legislation/bills.json) and
 * constitutional processes (constitutional/*.json).
 *
 * Two grains:
 *   1. RegulationInstrument — one statute / decree / regulation / strategy /
 *      bill / constitution. The CATALOG record.
 *   2. RegulationCell — every instrument for one (pillar × country), plus a
 *      roll-up framework_status. The unit baked to
 *      public/data/regulation/<pillar>__<ISO3>.json and embedded on the
 *      country×pillar parameter page.
 *
 * RegulationIndex (public/data/regulation/_index.json) is the cross-cutting
 * MATRIX: one lightweight row per (pillar × country) for the observatory grid,
 * plus the registry of credible legal sources feeding the system.
 *
 * Honesty contract (CLAUDE.md): every instrument carries a real `url` to its
 * source record, or is flagged `synthetic: true`. Coverage gaps are reported
 * as `framework_status: "none"`, never fabricated.
 */

import type { ParameterSlug } from "@futuros/shared";

/**
 * Re-exported so the bake scripts that import the regulation model
 * (`scripts/sources/registry/regulation-sources.ts`) can take the eje slug type
 * from the same module as the records it types, instead of a second import path.
 */
export type { ParameterSlug };

/** Effective legal status of an instrument or, rolled up, of a framework. */
export type RegStatus =
  | "in-effect" // enacted and in force
  | "partial" // in force but incomplete / sectoral / not fully implemented
  | "proposed" // formally introduced (bill, draft strategy) but not adopted
  | "draft" // pre-introduction draft / consultation
  | "repealed" // formerly in force, now superseded
  | "none"; // no instrument tracked yet for this cell

/** What kind of legal instrument this is. */
export type RegInstrumentType =
  | "constitution" // constitution or constitutional amendment
  | "law" // statute / act / código / ley
  | "code" // consolidated code (penal, labour, environmental…)
  | "decree" // executive decree / decreto / reglamento with force of law
  | "regulation" // subordinate regulation / resolution / norm
  | "resolution" // agency resolution / administrative act
  | "strategy" // national strategy / plan / policy (soft-law)
  | "treaty" // ratified international treaty / convention (supranational)
  | "standard" // technical standard adopted as binding
  | "bill"; // pending legislative bill (tracked, not yet law)

/** Jurisdictional level of the instrument. */
export type RegLevel = "supranational" | "national" | "subnational";

/** Reference to a credible legal data source that surfaced an instrument. */
export interface RegSourceRef {
  /** UPPER_SNAKE key matching REGULATION_SOURCES in the registry. */
  key: string;
  name: string;
  url?: string;
}

/** A regulator / ministry / oversight body governing a (pillar × country). */
export interface RegAuthority {
  name: string;
  role: "ministry" | "regulator" | "oversight" | "judicial" | "other";
  url?: string;
  /** True when the authority is constituted/designated; false when pending. */
  exists?: boolean;
  summary?: string;
}

/** One legal instrument — the catalog record. */
export interface RegulationInstrument {
  /** Stable id: `<ISO3>-<pillar>-<slug-or-ref>`. */
  id: string;
  title: string;
  title_en?: string;
  type: RegInstrumentType;
  status: RegStatus;
  level: RegLevel;
  /** Official citation / number, e.g. "Ley 26.657", "Decreto 1377/2013". */
  reference?: string;
  /** Issuing / responsible authority. */
  authority?: string;
  /** ISO date (yyyy-mm-dd) or year string; null when unknown. */
  enacted?: string | null;
  /** 1–3 sentence plain-language summary. */
  summary?: string;
  /** Where this record came from (legal DB or internal consolidation). */
  source_key: string;
  source_name: string;
  /** Deep-link to the specific source record (the citation). */
  url?: string;
  /** Cross-link to a tracked bill id in legislation/bills.json. */
  linked_bill_ref?: string;
  /** Persona ids who sponsor / champion / oppose. */
  linked_personas?: string[];
  /** Free-form classification tags. */
  tags?: string[];
  /**
   * True when the record is a placeholder / illustrative and NOT sourced from a
   * verifiable primary record. Surfaced in the UI as [no verificado].
   */
  synthetic?: boolean;
}

/** Every instrument for one (pillar × country) — the baked + embedded unit. */
export interface RegulationCell {
  iso3: string;
  country: string;
  pillar: ParameterSlug;
  pillar_label: string;
  generated_at: string;
  /** Roll-up of the strongest instrument status in the cell. */
  framework_status: RegStatus;
  instrument_count: number;
  /** Most recent enacted year across instruments (for the matrix). */
  latest_year?: number | null;
  /** 1–2 sentence regulatory-landscape summary for the cell. */
  summary?: string;
  instruments: RegulationInstrument[];
  authorities: RegAuthority[];
  /** Which legal sources contributed instruments to this cell. */
  sources: RegSourceRef[];
}

/** A single matrix row in the observatory index. */
export interface RegulationMatrixCell {
  iso3: string;
  pillar: ParameterSlug;
  framework_status: RegStatus;
  instrument_count: number;
  latest_year?: number | null;
}

/** Roll-up for a country across all pillars. */
export interface RegulationCountryRollup {
  iso3: string;
  country: string;
  covered_pillars: number; // pillars with ≥1 instrument
  instrument_count: number;
}

/** Roll-up for a pillar across all countries. */
export interface RegulationPillarRollup {
  pillar: ParameterSlug;
  label: string;
  covered_countries: number; // countries with ≥1 instrument
  instrument_count: number;
}

/** A credible legal data source in the registry (UI-facing projection). */
export interface RegulationSourceEntry {
  key: string;
  name: string;
  /** Pillars this source feeds. */
  pillars: ParameterSlug[];
  url: string;
  /** Wiring lifecycle, mirrors scripts/sources registry. */
  status: "wired" | "ready" | "blocked" | "research";
  /** Short description of coverage / method. */
  note?: string;
}

/** public/data/regulation/_index.json */
export interface RegulationIndex {
  generated_at: string;
  pillars: { slug: ParameterSlug; label: string }[];
  countries: { iso3: string; name: string }[];
  instrument_count: number;
  source_count: number;
  /** One row per (pillar × country) — drives the observatory matrix. */
  cells: RegulationMatrixCell[];
  by_country: RegulationCountryRollup[];
  by_pillar: RegulationPillarRollup[];
  /** Registry of credible legal sources powering / queued for the system. */
  sources: RegulationSourceEntry[];
}

/** One country's row in the Regulatory Coverage Index (ICR). */
export interface RegulationICRRow {
  iso3: string;
  country: string;
  icr: number;
  rank: number;
  /** Component scores (0–100). */
  amplitud: number;
  vigencia: number;
  actualidad: number;
  covered_pillars: number;
  inforce_pillars: number;
  recent_pillars: number;
  total_instruments: number;
  latest_year?: number | null;
  /** Pillar slugs with no instrument tracked (the coverage gaps). */
  gaps: ParameterSlug[];
}

/** public/data/regulation/_analytics.json — the ICR + temporal layer. */
export interface RegulationAnalytics {
  generated_at: string;
  title_es: string;
  description_es: string;
  methodology_es: string;
  weights: { key: string; label_es: string; weight: number }[];
  icr: RegulationICRRow[];
  by_year: { year: number; count: number }[];
  by_type: { type: RegInstrumentType | string; count: number }[];
}

/* ─────────────────────────────────────────────────────────────────────────
 * Named-instrument + article-level layer.
 *
 * The matrix above answers "how many instruments regulate this eje here". It
 * cannot answer "WHICH norm applies, and what does its article say". Two files
 * close that, baked by `scripts/bake-regulation-provisions.ts`:
 *
 *   public/data/regulation/_instruments.json   flat catalog, 1 row per
 *                                              instrument across all cells
 *   public/data/regulation/provisions/<ISO3>.json   article text, only where
 *                                              the source publishes it
 *
 * Neither carries human-readable eje or country labels on purpose: `paramName`
 * and `countryName` are the single label authority.
 * ──────────────────────────────────────────────────────────────────────── */

/**
 * One instrument as it appears in the flat catalog — a projection of the
 * `RegulationInstrument`s embedded in the per-cell files, carrying the
 * (pillar × country) coordinates that were implicit in the cell's filename.
 *
 * Deliberately narrower than `RegulationInstrument`: the flat catalog drops
 * `level`, `source_name`, `title_en`, `linked_bill_ref` and `linked_personas`
 * (read the cell file when you need those) and adds the provision pointers.
 */
export interface RegulationInstrumentRow {
  /** Stable id, identical to the `RegulationInstrument.id` in the cell file. */
  id: string;
  iso3: string;
  pillar: ParameterSlug;
  title: string;
  type: RegInstrumentType;
  status: RegStatus;
  /** Official citation / number. Absent on a minority of ingested records. */
  reference?: string;
  /** Issuing / responsible authority, when the source names one. */
  authority?: string;
  /** ISO date (yyyy-mm-dd) or bare year, as printed by the source; null when unknown. */
  enacted: string | null;
  /** Year parsed out of `enacted`; null when the source gives no date. */
  year: number | null;
  summary?: string;
  /** UPPER_SNAKE key of the consolidation or legal DB the record came from. */
  source_key: string;
  /** Deep-link to the specific source record. Absent only on synthetic rows. */
  url?: string;
  tags: string[];
  /**
   * How many article-level provisions we publish for this instrument. `0` means
   * the source does not publish machine-readable article text — never that the
   * norm has no articles.
   */
  provisions: number;
  /** Path under public/data/ to the provisions file, or null when `provisions` is 0. */
  provisions_file: string | null;
  /** True for illustrative records that must never be cited as law in force. */
  synthetic?: boolean;
}

/** public/data/regulation/_instruments.json */
export interface RegulationInstrumentsIndex {
  generated_at: string;
  title_es: string;
  description_es: string;
  method_es: string;
  /** Why the file ships slugs and no labels. */
  labels_note_es: string;
  pillars: ParameterSlug[];
  countries: string[];
  sources: RegulationSourceEntry[];
  instrument_count: number;
  synthetic_instruments: { count: number; note_es: string };
  provision_coverage: {
    instruments_with_provisions: number;
    instruments_total: number;
    /** Share of instruments carrying article text, 0–100, one decimal. */
    pct: number;
    by_source: Record<string, { instruments: number; with_provisions: number }>;
    note_es: string;
  };
  instruments: RegulationInstrumentRow[];
}

/** A source topic tag as printed by the upstream classifier. */
export interface RegProvisionTopic {
  key: string;
  label: string;
}

/** How the source titles the fragment. Preserved verbatim, never normalised. */
export type RegProvisionKind = "article" | "numbered-section" | "section" | "preamble";

/**
 * One article of one instrument, with its literal text and a deep link to that
 * exact section — the record that lets a claim name and quote the applicable
 * article instead of pointing at a congress homepage.
 */
export interface RegulationProvision {
  /** Stable id: `<ISO3>-const-<anchor>`. */
  id: string;
  /** Heading exactly as the source prints it ("Artículo 14bis", "16. Protection from…"). */
  label: string;
  /** Article number extracted from `label`; null for preambles and untitled sections. */
  number: string | null;
  kind: RegProvisionKind;
  /** Ancestor headings, outermost first — the article's place in the document. */
  context: string[];
  /** Literal article text. Truncated only when `truncated` is true. */
  text: string;
  /** Character count of the untruncated text. */
  chars_full: number;
  truncated: boolean;
  /** Source classifier tags, verbatim. */
  topics: RegProvisionTopic[];
  /** Futuros editorial mapping of `topics` onto the 10 ejes; empty when none map. */
  pillars: ParameterSlug[];
  /** Section anchor within the source document. */
  anchor: string;
  /** Deep link to this section (source URL + `#<anchor>`). */
  url: string;
  iso3: string;
  /** Instrument ids this provision belongs to (a constitution spans several cells). */
  instrument_ids: string[];
  instrument_title: string;
  source_key: string;
  source_name: string;
  /** SPDX-style license of the reproduced text, e.g. "CC-BY". */
  license: string;
  /** Language of `text` (ISO 639-1). */
  lang: string;
  /** False when `text` is a translation rather than the official-language original. */
  official_language_text: boolean;
}

/** public/data/regulation/provisions/<ISO3>.json */
export interface RegulationProvisionsFile {
  generated_at: string;
  iso3: string;
  country: string;
  instrument_ids: string[];
  instrument_title: string;
  /** Upstream document key, e.g. "Argentina_1994". */
  constitution_key: string;
  url: string;
  source_key: string;
  source_name: string;
  license: string;
  /** Attribution line that must be rendered wherever the text is reproduced. */
  attribution: string;
  lang: string;
  /** Official language of the jurisdiction, for the translation check. */
  official_language: string;
  is_translation: boolean;
  languages_available: string[];
  provision_count: number;
  provisions_by_pillar: Partial<Record<ParameterSlug, number>>;
  /** Text blocks the parser could not attach to a heading — a parse-quality signal. */
  orphan_text_blocks: number;
  /** HTML entities left undecoded — should be empty; non-empty means extend the decoder. */
  undecoded_entities: string[];
  provisions: RegulationProvision[];
}

/** public/data/regulation/_provisions.json — the coverage manifest. */
export interface RegulationProvisionsIndex {
  generated_at: string;
  title_es: string;
  description_es: string;
  method_es: string;
  coverage: {
    instruments_with_provisions: number;
    instruments_total: number;
    pct_instruments: number;
    countries_with_provisions: number;
    countries_total: number;
    provision_count: number;
    note_es: string;
  };
  /** Why `pillars` on a provision is editorial classification, not source data. */
  pillar_map_note: string;
  labels_note_es: string;
  by_pillar: { pillar: ParameterSlug; provision_count: number; countries: number }[];
  /** Source topic keys with no eje mapping — the backlog for the classifier. */
  unmapped_topics: { key: string; label: string; provisions: number }[];
  countries: {
    iso3: string;
    country: string;
    constitution_key: string;
    instrument_ids: string[];
    url: string;
    lang: string;
    is_translation: boolean;
    provision_count: number;
    provisions_by_pillar: Partial<Record<ParameterSlug, number>>;
    /** Path under public/data/ to the country's provisions file. */
    file: string;
  }[];
}

/** public/data/regulation/provisions/_topics.json — the source topic tree. */
export type RegProvisionTopicTree = Record<
  string,
  { key: string; label: string; parent: string | null }
>;

/** Status display ordering (strongest → weakest) for roll-ups + sorting. */
export const REG_STATUS_RANK: Record<RegStatus, number> = {
  "in-effect": 5,
  partial: 4,
  proposed: 3,
  draft: 2,
  repealed: 1,
  none: 0,
};
