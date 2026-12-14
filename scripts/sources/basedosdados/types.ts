/**
 * types.ts — shared shapes for the Base dos Dados (BD) integration.
 *
 * Base dos Dados <https://basedosdados.org> is a Brazilian NGO that curates and
 * republishes public Brazilian administrative data as a single, joinable data
 * lake. It is a MIRROR, never the producer: every table below is IBGE / INEP /
 * DataSUS / Tesouro Nacional output, standardised onto IBGE municipality codes.
 * Citations therefore carry BOTH the BD table page (what we actually read) and
 * the originating agency (who produced the number).
 *
 * Three access paths exist; this integration deliberately prefers the first:
 *   1. one-click-download  — public GCS objects, KEYLESS. See storage.ts.
 *   2. GraphQL metadata    — public, KEYLESS. See graphql.ts.
 *   3. BigQuery            — needs a GCP billing project. See bigquery.ts.
 *      Path 3 is OPTIONAL and never runs without GCP_PROJECT_ID.
 */

/** Grain of an observation, in BD's own vocabulary. */
export type BdGrain = "brasil" | "regiao" | "uf" | "municipio" | "outro";

/** A `basedosdados.<dataset>.<table>` coordinate. */
export interface BdTableRef {
  /** BigQuery dataset id, e.g. "br_ibge_pib". */
  datasetId: string;
  /** BigQuery table id, e.g. "municipio". */
  tableId: string;
}

/** A table as described by the public GraphQL metadata backend. */
export interface BdTableMeta extends BdTableRef {
  /** Backend node id, e.g. "TableNode:83f016c9-…". */
  nodeId: string;
  slug: string;
  name: string;
  /** null when BD has not published a row count for the table. */
  numberRows: number | null;
  numberColumns: number | null;
  uncompressedFileSize: number | null;
  /** `true` ⇒ BD Pro only; the keyless download path will not carry it. */
  isClosed: boolean;
}

/** A dataset as described by the public GraphQL metadata backend. */
export interface BdDatasetMeta {
  nodeId: string;
  slug: string;
  name: string;
  /** Producing agencies as BD records them, e.g. ["Instituto Brasileiro de …"]. */
  organizations: string[];
  tables: BdTableMeta[];
}

/** One object in the public `basedosdados-public` bucket. */
export interface BdStorageObject {
  /** Full object name, e.g. "one-click-download/br_ibge_pib/municipio/municipio.csv.gz". */
  name: string;
  /** Uncompressed-agnostic byte size of the stored (gzipped) object. */
  size: number;
  datasetId: string;
  tableId: string;
  /** BD ships a `<table>_bdpro.csv.gz` twin for Pro tables; we ignore those. */
  isPro: boolean;
}

/**
 * A citation record for a BD-sourced value.
 *
 * Deliberately self-contained (id + both URLs + vintage) so the store under
 * `public/data/basedosdados/` documents its own provenance without depending on
 * the global `public/data/citations.json` catalogue, which several concurrent
 * lanes append to. `check-basedosdados.ts` enforces the same two-click contract
 * the global gate enforces: a citation must deep-link to a SPECIFIC record.
 */
export interface BdCitation {
  id: string;
  /** Human attribution: producing agency first, BD as the distributor. */
  source: string;
  title: string;
  /** Deep link to the BD table page we actually read. */
  url: string;
  /** Deep link to the ORIGINATING agency's own record for the same series. */
  origin_url: string;
  /** Producing agency acronym: IBGE | INEP | MS/DataSUS | STN. */
  producer: string;
  datasetId: string;
  tableId: string;
  /** Newest year present in the slice this citation backs. */
  year: number;
  retrieved_at: string;
}
