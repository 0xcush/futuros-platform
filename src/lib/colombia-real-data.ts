/**
 * colombia-real-data.ts — the real-data registry for the Colombia crisis suite.
 *
 * The eight UI streams launched against synthetic fixtures under
 * `public/data/colombia/fixtures/`. This module is the other half of that
 * contract: the shapes and loaders for the files under
 * `public/data/colombia/real/`, which hold data actually pulled from public
 * Colombian and multilateral APIs by `scripts/colombia/ingest-*.ts`.
 *
 * ## What "real" means here, precisely
 *
 * Every row in every file this module loads came out of an upstream API
 * response, or (for `situation-reports.json`) was transcribed from a named
 * official statement and carries its citation id. Nothing is interpolated,
 * smoothed, or filled. When a source had nothing to give, the file ships with
 * zero rows and an {@link RealIngestOutcome} explaining why — an empty result
 * is a finding, and inventing rows to cover it would destroy the only thing
 * this platform actually sells.
 *
 * That is the difference from the fixture data, and it is why the two data sets are
 * separate directories rather than one directory with a flag: a fixture file
 * says `synthetic: true` and renders behind a `DATOS DE DEMOSTRACIÓN` banner; a
 * real file says `synthetic: false` and every figure it feeds must render
 * through `<Traced/>` against `citations-real.json`.
 *
 * ## The swap map
 *
 * `useColombiaData` keys its cache by path, so a stream migrates from fixture
 * to real by changing the path it asks for and nothing else — where the two
 * data sets overlap, the envelope and row shape are identical. `situation-reports`
 * is the one file that exists in both data sets with the same shape
 * ({@link SituationReport}); the rest of the real data is new context the
 * fixtures never had (seismic ground truth, demographic denominators, facility
 * registries, live procurement, humanitarian reporting, fiscal series).
 * `public/data/colombia/real/MANIFEST.md` carries the full table.
 */

import type { SituationReport } from "@/types/colombia";

/* ─── Envelope ───────────────────────────────────────────────────────────── */

/**
 * How a baked file's rows were obtained, recorded inside the file itself.
 *
 * This travels with the data rather than living only in the MANIFEST, because
 * the UI needs it: a `fallback_window` procurement file must not be presented
 * as emergency contracting, and an `unavailable` file must render as a gap
 * rather than as a zero.
 */
export interface RealIngestOutcome {
  /**
   * `live` — the query ran and returned rows for the intended window.
   * `live_empty` — it ran and legitimately returned nothing.
   * `fallback_window` — the intended window was empty, so a comparable window
   *   was baked to prove the pipeline. Never present this as event data.
   * `manual_cited` — transcribed from an official statement, not an API.
   * `unavailable` — the source could not be reached. Zero rows.
   */
  status: "live" | "live_empty" | "fallback_window" | "manual_cited" | "unavailable";
  endpoints: string[];
  retrieved_at: string;
  note: string;
}

/** The envelope shared by every real file. Mirrors `ColombiaFixtureMeta`. */
export interface RealFileMeta {
  synthetic: false;
  generated_at: string;
  source_note: string;
  count: number;
  /** Ids into `citations-real.json` backing this file. */
  citations: string[];
  ingest: RealIngestOutcome;
}

export type RealFile<K extends string, T> = RealFileMeta & Record<K, T[]>;

/** A source record backing a real figure, with upstream licence terms. */
export interface RealCitation {
  id: string;
  source: string;
  title: string;
  url?: string;
  year: number;
  retrieved_at: string;
  note?: string;
  license?: string;
  covers?: string[];
}

/* ─── 1 · Seismic ────────────────────────────────────────────────────────── */

/**
 * One catalogued earthquake.
 *
 * Straight from the USGS FDSN event service, which is the authoritative
 * teleseismic record for an event this size. Magnitudes carry their
 * {@link magnitude_type} because they are not interchangeable — `mww` (moment
 * tensor) is the reportable magnitude for a great earthquake, `mb` saturates
 * and reads low.
 */
export interface SeismicEvent {
  /** Upstream catalogue id, e.g. `us6000tjl2`. Stable and linkable. */
  event_id: string;
  /** Network that produced the solution, e.g. `us`. */
  network: string;
  /** ISO-8601 origin time, UTC. */
  time: string;
  magnitude: number;
  /** `mww`, `mb`, `ml` — see the note above; never compare across types. */
  magnitude_type: string;
  /** Hypocentral depth in km. Depth is why a 7.4 was survivable here. */
  depth_km: number;
  lat: number;
  lng: number;
  /** USGS place description, e.g. "5 km S of San José del Palmar, Colombia". */
  place: string;
  /** Did-You-Feel-It responses received. */
  felt?: number | null;
  /** Community Decimal Intensity from DYFI reports. */
  cdi?: number | null;
  /** Instrumental ShakeMap maximum intensity (Modified Mercalli). */
  mmi?: number | null;
  /** PAGER alert level: green | yellow | orange | red. */
  alert?: string | null;
  tsunami: boolean;
  /** USGS significance score, 0–1000+. Drives their own event ranking. */
  significance?: number | null;
  /** `reviewed` = a seismologist checked it; `automatic` = solution is raw. */
  review_status: string;
  /** Canonical USGS event page. */
  url: string;
  /** True for the largest event in the sequence. Exactly one row has it. */
  is_mainshock: boolean;
  /** Distance from the mainshock epicenter, km. Zero on the mainshock itself. */
  epicenter_distance_km: number;
  /** Hours after the mainshock. Negative for foreshocks. */
  hours_after_mainshock: number;
}

export type SeismicEventsFile = RealFile<"events", SeismicEvent>;

/* ─── 2 · Demographics ───────────────────────────────────────────────────── */

/**
 * The per-municipality denominator layer, keyed by DIVIPOLA code.
 *
 * Read the population field name carefully: it is **school-age population
 * (5–16)**, not total population. DANE's total municipal projections are
 * published as spreadsheet downloads, not as an open API, so the largest real
 * per-municipality population figure reachable programmatically is MinEducación's
 * DANE-projection-derived 5–16 cohort. Baking that under an honest name beats
 * grossing it up to a "total" the source never stated. The MANIFEST records
 * this; see also {@link REAL_DATA_GAPS}.
 */
export interface MunicipalityDemographics {
  /** Full 5-digit DIVIPOLA municipality code. The join key for every layer. */
  divipola: string;
  municipality: string;
  dept_code: string;
  dept_name: string;
  /** Municipal seat coordinates, from the DIVIPOLA geolocated table. */
  lat?: number | null;
  lng?: number | null;
  /** DIVIPOLA classification: "Municipio", "Isla", "Área no municipalizada". */
  entity_type?: string;
  /** School-age (5–16) population, DANE projection via MinEducación. NOT total. */
  school_age_population_5_16: number | null;
  /** Reference year of the education statistics row. */
  education_stats_year: string | null;
  /** Net enrolment rate, %, same source and year. */
  net_enrolment_pct: number | null;
  /** Great-circle km from the 2026-08-10 mainshock epicenter. */
  epicenter_distance_km: number | null;
}

export type DemographicsFile = RealFile<"municipalities", MunicipalityDemographics>;

/* ─── 3 · Facility registries ────────────────────────────────────────────── */

/**
 * One habilitated health-service site from MinSalud's REPS.
 *
 * The registry counts *sedes* (sites), not institutions: one provider can hold
 * many. That is the right denominator for reconciling "179 health centers
 * affected", but it means a naive count of providers would understate the
 * network by a wide margin.
 */
export interface HealthFacility {
  /** Site habilitation code — unique per sede. */
  sede_code: string;
  /** Provider code. Repeats across the provider's sedes. */
  provider_code: string;
  provider_name: string;
  sede_name: string;
  dept_code: string;
  dept_name: string;
  /** DIVIPOLA code of the sede's municipality. */
  municipality_code: string;
  municipality: string;
  /** "Pública" | "Privada" | "Mixta". */
  legal_nature?: string;
  /** True when the provider is a state social enterprise (ESE). */
  is_public_ese: boolean;
  /** "Instituciones - IPS", "Profesional Independiente", "Transporte Especial". */
  provider_class?: string;
  address?: string;
  /** REPS cut-off date the row was published under. */
  registry_cutoff?: string;
}

export type HealthFacilitiesFile = RealFile<"facilities", HealthFacility>;

/**
 * One school site (sede) from MinEducación's national directory.
 *
 * Same sede-vs-institution distinction as REPS: `est_code` is the
 * establishment, `sede_code` the physical site, and damage is counted in sites.
 */
export interface School {
  sede_code: string;
  sede_name: string;
  est_code: string;
  est_name: string;
  dept_code: string;
  dept_name: string;
  municipality_code: string;
  municipality: string;
  /** "URBANA" | "RURAL" — the real urban/rural signal available at site level. */
  zone?: string;
  /** True when this site is the establishment's principal seat. */
  is_main_site: boolean;
  /** Enrolment at this site, reference year `year`. */
  enrolment: number | null;
  year: string | null;
  lat?: number | null;
  lng?: number | null;
}

export type SchoolsFile = RealFile<"schools", School>;

/* ─── 4 · Procurement ────────────────────────────────────────────────────── */

/**
 * One SECOP II procurement process in the post-earthquake window.
 *
 * {@link is_urgencia_manifiesta} is the row that matters for oversight: it is
 * the emergency-contracting exception, the mechanism that will move most
 * reconstruction money fastest and with least competition. Counting it from day
 * one is the anticorruption baseline.
 */
export interface ProcurementProcess {
  process_id: string;
  reference: string;
  entity: string;
  entity_nit?: string;
  /** Entity's department as SECOP records it (a name, not a DIVIPOLA code). */
  dept_entity: string;
  city_entity?: string;
  /** Government tier: "Territorial" | "Nacional". */
  entity_order?: string;
  procedure_name: string;
  description?: string;
  /** SECOP lifecycle phase. */
  phase?: string;
  published_at: string;
  base_price_cop: number | null;
  modality?: string;
  /** Legal justification for the modality — where "Urgencia manifiesta" appears. */
  justification?: string;
  /** True when the process invokes the emergency-contracting exception. */
  is_urgencia_manifiesta: boolean;
  status?: string;
  awarded: boolean;
  award_value_cop: number | null;
  supplier?: string;
  supplier_nit?: string;
  contract_type?: string;
  /** Deep link to the process on SECOP II. */
  url?: string;
}

export type ProcurementFile = RealFile<"processes", ProcurementProcess>;

/* ─── 5 · Humanitarian reporting ─────────────────────────────────────────── */

/**
 * One humanitarian record about the emergency — an IFRC appeal, an IFRC event
 * record, or a ReliefWeb report.
 *
 * Heterogeneous by design: these sources answer different questions (how much
 * money is requested vs. what happened vs. who published an assessment) and
 * flattening them into one shape is what lets a single situation-reports feed
 * render them together.
 */
export interface SitrepEntry {
  id: string;
  /**
   * Which upstream produced the row. `ifrc_sitrep` is a report *filed against*
   * the IFRC GO emergency — often by UNGRD or OCHA rather than by the Red
   * Cross, so the publisher is in `org`, not in this field.
   */
  kind: "ifrc_appeal" | "ifrc_event" | "ifrc_sitrep" | "reliefweb_report";
  title: string;
  /** Publishing organisation. */
  org: string;
  /** ISO date the record starts or was published. */
  date: string;
  url?: string;
  /** Appeal/operation code, e.g. `MDRCO036`. */
  code?: string;
  /** People the operation intends to reach. */
  beneficiaries?: number | null;
  /** Funds requested, in the appeal's currency (CHF for IFRC). */
  amount_requested?: number | null;
  amount_funded?: number | null;
  currency?: string;
  /** Free-text status as the source reports it. */
  status?: string;
  summary?: string;
}

export type SitrepsFile = RealFile<"entries", SitrepEntry>;

/* ─── 6 · Fiscal context ─────────────────────────────────────────────────── */

/** One observation in a macro-fiscal series. */
export interface FiscalPoint {
  year: number;
  value: number;
}

/**
 * A World Bank series for Colombia, giving the emergency its fiscal frame.
 *
 * These are the numbers behind any claim about the state's room to borrow for
 * reconstruction. They are annual and lag by roughly eighteen months — the
 * latest point predates the earthquake, which is exactly why it is context and
 * never an impact measure.
 */
export interface FiscalSeries {
  indicator_code: string;
  indicator_name: string;
  unit: string;
  /** Ascending by year. Nulls dropped, never interpolated. */
  points: FiscalPoint[];
  latest_year: number | null;
  latest_value: number | null;
  /** Plain-Spanish note on what the series does and does not say. */
  note_es: string;
}

export type FiscalFile = RealFile<"series", FiscalSeries>;

/* ─── 7 · Situation reports (manual, cited) ──────────────────────────────── */

/**
 * The official UNGRD balance, same shape as the fixture data.
 *
 * This is the one file with no API behind it: the figures were read aloud in
 * the 2026-08-12 presidential address and the corresponding UNGRD bulletin was
 * not published at retrieval time. It ships as `manual_cited` with the address
 * as its citation, and it is the file to replace first once the bulletin exists.
 */
export type RealSituationReportsFile = RealFile<"reports", SituationReport>;

/**
 * The citation registry file.
 *
 * Spelled out rather than built from {@link RealFile}, because its array key is
 * `citations` — the same name the envelope uses for its list of citation *ids*.
 * The intersection would collapse the two into `string[] & RealCitation[]`, so
 * this file drops the envelope's id list (it would be circular here) and keeps
 * the records.
 */
export type CitationsRealFile = Omit<RealFileMeta, "citations" | "ingest"> & {
  citations: RealCitation[];
};

/* ─── Paths + loaders ────────────────────────────────────────────────────── */

/** Public path of every baked real file. The swap-map keys. */
export const REAL_DATA_PATHS = {
  seismicEvents: "/data/colombia/real/seismic-events.json",
  demographics: "/data/colombia/real/demographics.json",
  healthFacilities: "/data/colombia/real/health-facilities.json",
  schools: "/data/colombia/real/schools.json",
  procurement: "/data/colombia/real/procurement.json",
  sitreps: "/data/colombia/real/sitreps.json",
  fiscal: "/data/colombia/real/fiscal.json",
  situationReports: "/data/colombia/real/situation-reports.json",
  citations: "/data/colombia/citations-real.json",
} as const;

export type RealDataKey = keyof typeof REAL_DATA_PATHS;

/**
 * Fixture path → real path, for the files that exist in both data sets.
 *
 * A stream migrates by swapping the path it passes to `useColombiaData`; the
 * row type is unchanged, so nothing else in the component moves. Only
 * `situation-reports` overlaps today — the rest of the fixture data is
 * person-level synthetic data that has no real counterpart and must never
 * acquire one, and the rest of the real data is context the fixtures lack.
 */
export const FIXTURE_TO_REAL: Readonly<Record<string, string>> = {
  "/data/colombia/fixtures/situation-reports.json": REAL_DATA_PATHS.situationReports,
} as const;

/**
 * Known gaps, stated in the code rather than only in a document.
 *
 * A surface that needs one of these must render the gap, not a substitute.
 */
export const REAL_DATA_GAPS: ReadonlyArray<{ what: string; why: string }> = [
  {
    what: "Total municipal population (DANE projections)",
    why: "Published as spreadsheet downloads on dane.gov.co, not as an open API. demographics.json carries the school-age 5–16 cohort instead, under its own name.",
  },
  {
    what: "SGC (Servicio Geológico Colombiano) national seismic catalogue",
    why: "sismologia.sgc.gov.co and its FDSN endpoint did not resolve from the ingest host. Seismic ground truth is USGS-only; SGC would add the sub-M4.5 aftershocks USGS cannot detect teleseismically.",
  },
  {
    what: "ReliefWeb report feed",
    why: "API v1 is decommissioned and v2 requires an appname approved by OCHA. Humanitarian reporting comes from IFRC GO instead; request an appname to restore ReliefWeb coverage.",
  },
  {
    what: "UNGRD damage bulletin as a machine-readable source",
    why: "The Aug-12 balance exists only as figures read in the presidential address. situation-reports.json is manual_cited until the bulletin is published.",
  },
];

async function loadJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) throw new Error(`colombia-real-data: ${path} → HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** Typed loaders, one per baked file. Shapes match what the ingest scripts write. */
export const loadColombiaReal = {
  seismicEvents: (init?: RequestInit) => loadJson<SeismicEventsFile>(REAL_DATA_PATHS.seismicEvents, init),
  demographics: (init?: RequestInit) => loadJson<DemographicsFile>(REAL_DATA_PATHS.demographics, init),
  healthFacilities: (init?: RequestInit) => loadJson<HealthFacilitiesFile>(REAL_DATA_PATHS.healthFacilities, init),
  schools: (init?: RequestInit) => loadJson<SchoolsFile>(REAL_DATA_PATHS.schools, init),
  procurement: (init?: RequestInit) => loadJson<ProcurementFile>(REAL_DATA_PATHS.procurement, init),
  sitreps: (init?: RequestInit) => loadJson<SitrepsFile>(REAL_DATA_PATHS.sitreps, init),
  fiscal: (init?: RequestInit) => loadJson<FiscalFile>(REAL_DATA_PATHS.fiscal, init),
  situationReports: (init?: RequestInit) =>
    loadJson<RealSituationReportsFile>(REAL_DATA_PATHS.situationReports, init),
  citations: (init?: RequestInit) => loadJson<CitationsRealFile>(REAL_DATA_PATHS.citations, init),
} as const;

/**
 * Resolve a citation id against a loaded registry.
 *
 * Returns `undefined` rather than throwing: a missing citation is a data bug
 * that `scripts/colombia/check-real-data.ts` catches at build time, and a
 * runtime surface should degrade to "sin cita" instead of blanking the page.
 */
export function findRealCitation(file: CitationsRealFile, id: string): RealCitation | undefined {
  return file.citations.find((c) => c.id === id);
}

/**
 * Whether a loaded file's numbers may be shown as fact.
 *
 * `fallback_window` and `unavailable` both return false: the first holds real
 * rows from the wrong window, the second holds none. Both are legitimate to
 * *display* — with their `ingest.note` — but neither may be counted as
 * emergency data.
 */
export function isEventTruth(meta: RealFileMeta): boolean {
  return meta.ingest.status === "live" || meta.ingest.status === "live_empty" || meta.ingest.status === "manual_cited";
}
