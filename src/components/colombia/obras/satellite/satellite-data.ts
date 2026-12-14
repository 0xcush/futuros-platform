/**
 * satellite-data.ts — the shape of `public/data/colombia/real/satellite-damage.json`.
 *
 * One file, two consumers: `scripts/colombia/ingest-satellite.ts` bakes it from
 * the Copernicus EMS Rapid Mapping dashboard API (activation EMSR916), and the
 * `SatellitePanel` on /colombia/reconstruccion renders it. Deliberately
 * dependency-free so the ingest script can import it without dragging React
 * into a bun script, and the UI without dragging node into the bundle.
 *
 * Everything here mirrors what the CEMS dashboard API publishes — nothing is
 * derived beyond renaming camelCase fields. Where the API prints "NA" the baked
 * value is `null`, never zero: a building total the service did not count is
 * not a count of zero buildings.
 */

/** Where the baked file lives, from the browser's point of view. */
export const SATELLITE_DAMAGE_PATH = "/data/colombia/real/satellite-damage.json";

/** The real-data citation registry, needed to resolve `<Traced/>` markers. */
export const CITATIONS_REAL_PATH = "/data/colombia/citations-real.json";

/** Citation ids minted by the ingest. Append-only in citations-real.json. */
export const CIT_COPERNICUS = "col-copernicus-emsr916";
export const CIT_GDACS = "col-gdacs-eq1557236";
export const CIT_UNOSAT = "col-unosat-eq20260810col";

/**
 * Product status, translated from the dashboard API's one-letter codes. The
 * mapping (F/W/I/N) is the viewer's own label map, extracted from the CEMS
 * rm-viewer bundle — not our interpretation.
 */
export type SatelliteProductStatus = "completed" | "in_progress" | "planned" | "not_produced";

/** Product type codes → the viewer's own English labels. */
export const PRODUCT_TYPE_LABELS: Readonly<Record<string, string>> = {
  FEP: "First Estimate",
  REF: "Reference",
  DEL: "Delineation",
  GRA: "Grading",
  GRM: "Ground Movement",
};

export interface SatelliteImage {
  sensor: string;
  acquired_at: string;
}

export interface SatelliteProduct {
  id: number;
  /** Stable product identifier, e.g. "EMSR916 AOI02 GRA v1". */
  name: string;
  /** CEMS product type code: GRA (grading), GRM (ground movement), DEL, FEP, REF. */
  type: string;
  /** The viewer's label for the code, as published. */
  type_label: string;
  monitoring: boolean;
  status: SatelliteProductStatus;
  /** Delivery timestamp when completed; null while planned/in progress. */
  published_at: string | null;
  expected_at: string | null;
  maps_count: number;
  /** Public activation viewer — CEMS has no per-product deep link. */
  url: string;
  /** Vector+raster package (shapefiles inside); recorded, never parsed here. */
  download_url: string | null;
  version: number;
  imagery: SatelliteImage[];
}

/**
 * One published damage figure from a grading product's statistics block,
 * exactly as the API states it: category → item → total/affected. `null`
 * stands for the API's literal "NA".
 */
export interface GradingCount {
  category: string;
  item: string;
  unit: string | null;
  total: number | null;
  affected: number | null;
  /** Citation id backing this figure. Required — the gate test enforces it. */
  citation: string;
}

export interface SatelliteAoi {
  /** AOI name as CEMS publishes it (e.g. "Quibdo Centre" — their spelling). */
  aoi: string;
  aoi_number: number;
  products: SatelliteProduct[];
  /** Present only when at least one grading product has delivered statistics. */
  grading_counts?: GradingCount[];
}

export interface SatelliteActivation {
  code: string;
  name: string;
  category: string;
  sub_category: string;
  /** CEMS's own activation rationale, verbatim. */
  reason: string;
  /** Who requested the activation ("EC Services|DG ECHO"). */
  authority: string;
  event_time: string;
  activated_at: string;
  closed: boolean;
  /** Public activation page on the CEMS mapping portal. */
  activation_url: string;
  /** Situational Reporting product (ArcGIS StoryMap), as linked by CEMS. */
  situational_report_url: string | null;
  /** Whole-activation vector/raster package. */
  products_zip_url: string | null;
  gdacs_id: string | null;
  /** International Charter Space & Major Disasters activation, when triggered. */
  charter_number: string | null;
  charter_url: string | null;
}

export interface SatelliteGdacs {
  event_id: number;
  glide: string;
  alert_level: string;
  severity_text: string;
  event_time: string;
  url: string;
  citation: string;
}

export interface SatelliteUnosat {
  product_id: number;
  title: string;
  glide: string;
  published_at: string;
  url: string;
  citation: string;
}

export interface SatelliteIngest {
  status: "live" | "live_empty" | "fallback_window" | "manual_cited" | "unavailable";
  endpoints: string[];
  retrieved_at: string;
  note: string;
}

export interface SatelliteDamageFile {
  synthetic: false;
  generated_at: string;
  source_note: string;
  /** Number of AOIs. */
  count: number;
  citations: string[];
  ingest: SatelliteIngest;
  /**
   * Legal attribution line for every rendered CEMS figure or map extract.
   * Rendering it is a licence requirement, not a courtesy.
   */
  attribution: string;
  activation: SatelliteActivation | null;
  related: {
    gdacs: SatelliteGdacs | null;
    unosat: SatelliteUnosat | null;
  };
  aois: SatelliteAoi[];
}

/** Minimal citation record shape as read from citations-real.json. */
export interface RealCitationRecord {
  id: string;
  source: string;
  title: string;
  url?: string;
  year: number;
  retrieved_at: string;
  note?: string;
}

export interface CitationsRealFile {
  citations: RealCitationRecord[];
}
