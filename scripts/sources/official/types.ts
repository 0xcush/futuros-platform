/**
 * Official HTML/PDF refresh spine — shared types.
 *
 * Goal: pull NSO / central-bank / regional-stats surfaces with first-party
 * HTTP + local parsers (pdftotext / HTML tables). Firecrawl is optional
 * bootstrap only (`FUTUROS_FIRECRAWL_FALLBACK=1`), never required for CI.
 */

export type OfficialKind = "html_table" | "pdf_text" | "json_api" | "xlsx";

export type OfficialParserId =
  | "hti_ipc_dec"
  | "blz_cpi_annual"
  | "guy_gdp_growth"
  | "guy_cpi_dec_yoy"
  | "passthrough_probe";

export interface OfficialSource {
  /** Stable id used in logs and cache keys. */
  id: string;
  iso3: string | "MULTI";
  kind: OfficialKind;
  /** Human label for audits. */
  label: string;
  /** Exact fetch URL (PDF file, HTML page, or API). */
  url: string;
  parser: OfficialParserId;
  /** Indicator id inside scripts/sources/nso/<ISO3>.json to merge into. */
  nso_indicator_id?: string;
  /** Citation deep-link (may equal url). */
  citation_url?: string;
  /** Allow expired/self-signed TLS (e.g. some .gob.cu hosts). */
  insecure_tls?: boolean;
  /** Notes for operators / honesty. */
  note?: string;
  /** If true, discovery-only — do not auto-write NSO JSON. */
  probe_only?: boolean;
}

export interface OfficialPoint {
  year: number;
  value: number;
  /** Optional month label for monthly→annual reductions. */
  month?: string;
}

export interface OfficialParseResult {
  source_id: string;
  points: OfficialPoint[];
  citation_url: string;
  /** Free-form evidence line for the refresh log. */
  evidence: string;
}
