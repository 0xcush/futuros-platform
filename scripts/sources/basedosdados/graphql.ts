/**
 * graphql.ts — keyless client for the Base dos Dados public metadata backend.
 *
 * Endpoint: https://backend.basedosdados.org/api/v1/graphql (no auth, no key).
 * It is the ONLY honest way to answer "does this table still exist, how big is
 * it, and is it behind BD Pro?" before spending bandwidth on a download — which
 * is exactly what `ingest-basedosdados.ts` does on every run.
 *
 * Design for testability: every network call goes through an injectable
 * `FetchLike`, and all response-shaping lives in exported pure functions
 * (`parseDatasets`, `parseTableDetail`, …). The unit tests in graphql.test.ts
 * drive those against recorded fixtures in __fixtures__/ and never touch the
 * network — `bun test` runs inside `prebuild`, and an unbudgeted live probe
 * there is the failure mode documented in AGENTS.md §4.
 */

import type { BdDatasetMeta, BdTableMeta } from "./types.ts";

export const BD_GRAPHQL_ENDPOINT = "https://backend.basedosdados.org/api/v1/graphql";
export const BD_SITE = "https://basedosdados.org";

/** Minimal `fetch` shape, so tests can inject a fixture-backed stub. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

/** BD node ids arrive as "TableNode:<uuid>"; the site's URLs want the bare uuid. */
export function bareId(nodeId: string): string {
  const i = nodeId.indexOf(":");
  return i === -1 ? nodeId : nodeId.slice(i + 1);
}

/**
 * Public dataset page for a dataset, optionally focused on one table.
 * Verified 2026-09-04: both forms return HTTP 200.
 */
export function datasetPageUrl(datasetNodeId: string, tableNodeId?: string): string {
  const base = `${BD_SITE}/dataset/${bareId(datasetNodeId)}`;
  return tableNodeId ? `${base}?table=${bareId(tableNodeId)}` : base;
}

// ── Queries ──────────────────────────────────────────────────────────────────

const DATASET_FIELDS = `
  id
  slug
  name
  organizations { edges { node { name } } }
  tables(first: 60) {
    edges { node {
      id slug name numberRows numberColumns uncompressedFileSize isClosed
      cloudTables { edges { node { gcpDatasetId gcpTableId } } }
    } }
  }
`;

export const SEARCH_DATASETS_QUERY = `query Search($q: String!, $n: Int!) {
  allDataset(first: $n, name_Icontains: $q) { edges { node {${DATASET_FIELDS}} } }
}`;

export const DATASET_BY_SLUG_QUERY = `query BySlug($slug: String!) {
  allDataset(first: 20, slug: $slug) { edges { node {${DATASET_FIELDS}} } }
}`;

export const TABLE_DETAIL_QUERY = `query T($id: ID!) {
  allTable(id: $id) { edges { node {
    id slug name numberRows numberColumns uncompressedFileSize isClosed
    dataset { id slug name }
    columns(first: 200) { edges { node { name description bigqueryType { name } } } }
    cloudTables { edges { node { gcpProjectId gcpDatasetId gcpTableId } } }
  } } }
}`;

// ── Response shaping (pure) ──────────────────────────────────────────────────

type Edges<T> = { edges?: Array<{ node?: T } | null> | null } | null | undefined;

/** Unwrap Relay `{ edges: [{ node }] }` into a plain array, tolerating nulls. */
export function nodes<T>(e: Edges<T>): T[] {
  return (e?.edges ?? []).flatMap((x) => (x && x.node ? [x.node] : []));
}

function num(v: unknown): number | null {
  const n = Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n;
}

/**
 * Resolve a table's BigQuery coordinate. BD's `cloudTables` is authoritative;
 * when a table has none (rare, and always a staging artefact) we fall back to
 * the dataset/table slugs, which is how the one-click-download path is keyed.
 */
export function parseTable(raw: any, datasetSlug: string): BdTableMeta {
  const cloud = nodes<any>(raw?.cloudTables)[0];
  return {
    nodeId: String(raw?.id ?? ""),
    slug: String(raw?.slug ?? ""),
    name: String(raw?.name ?? ""),
    numberRows: num(raw?.numberRows),
    numberColumns: num(raw?.numberColumns),
    uncompressedFileSize: num(raw?.uncompressedFileSize),
    isClosed: Boolean(raw?.isClosed),
    datasetId: String(cloud?.gcpDatasetId ?? datasetSlug),
    tableId: String(cloud?.gcpTableId ?? raw?.slug ?? ""),
  };
}

export function parseDatasets(payload: unknown): BdDatasetMeta[] {
  const root = (payload as any)?.data?.allDataset;
  return nodes<any>(root).map((d) => {
    const slug = String(d?.slug ?? "");
    return {
      nodeId: String(d?.id ?? ""),
      slug,
      name: String(d?.name ?? ""),
      organizations: nodes<any>(d?.organizations).map((o) => String(o?.name ?? "")).filter(Boolean),
      tables: nodes<any>(d?.tables).map((t) => parseTable(t, slug)),
    };
  });
}

export interface BdColumnMeta { name: string; description: string; type: string }

export interface BdTableDetail extends BdTableMeta {
  datasetNodeId: string;
  datasetSlug: string;
  datasetName: string;
  columns: BdColumnMeta[];
}

export function parseTableDetail(payload: unknown): BdTableDetail | null {
  const raw = nodes<any>((payload as any)?.data?.allTable)[0];
  if (!raw) return null;
  const datasetSlug = String(raw?.dataset?.slug ?? "");
  return {
    ...parseTable(raw, datasetSlug),
    datasetNodeId: String(raw?.dataset?.id ?? ""),
    datasetSlug,
    datasetName: String(raw?.dataset?.name ?? ""),
    columns: nodes<any>(raw?.columns).map((c) => ({
      name: String(c?.name ?? ""),
      description: String(c?.description ?? ""),
      type: String(c?.bigqueryType?.name ?? ""),
    })),
  };
}

/**
 * Is this table reachable on the KEYLESS path?
 *
 * `isClosed` marks BD Pro tables, whose only public artefact is the
 * `_bdpro.csv.gz` twin we deliberately do not read. Everything else is a
 * candidate — `storage.ts` then confirms the object actually exists.
 */
export function isKeylessEligible(t: Pick<BdTableMeta, "isClosed">): boolean {
  return !t.isClosed;
}

// ── Transport ────────────────────────────────────────────────────────────────

export class BdGraphQLError extends Error {}

/** POST one query. Bounded timeout: this runs inside ingest, never inside tests. */
export async function bdQuery(
  query: string,
  variables: Record<string, unknown> = {},
  opts: { fetchImpl?: FetchLike; endpoint?: string; timeoutMs?: number } = {},
): Promise<unknown> {
  const f = (opts.fetchImpl ?? (globalThis.fetch as unknown as FetchLike));
  const res = await f(opts.endpoint ?? BD_GRAPHQL_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
  });
  if (!res.ok) throw new BdGraphQLError(`BD GraphQL HTTP ${res.status}`);
  const payload = (await res.json()) as any;
  if (payload?.errors?.length) {
    throw new BdGraphQLError(`BD GraphQL: ${payload.errors.map((e: any) => e?.message).join("; ")}`);
  }
  return payload;
}

export async function searchDatasets(
  q: string,
  n = 10,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<BdDatasetMeta[]> {
  return parseDatasets(await bdQuery(SEARCH_DATASETS_QUERY, { q, n }, opts));
}

export async function datasetBySlug(
  slug: string,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<BdDatasetMeta | null> {
  const found = parseDatasets(await bdQuery(DATASET_BY_SLUG_QUERY, { slug }, opts));
  return found[0] ?? null;
}

export async function tableDetail(
  tableNodeIdOrUuid: string,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<BdTableDetail | null> {
  const id = bareId(tableNodeIdOrUuid);
  return parseTableDetail(await bdQuery(TABLE_DETAIL_QUERY, { id }, opts));
}

/**
 * Verify a pinned `<datasetId>.<tableId>` still exists and stayed open.
 *
 * The ingest contract is SKIP-ON-MISSING, never impute: if BD retires a table
 * or moves it behind Pro, the slice is dropped from that run with a loud note
 * rather than re-emitting a stale value under a fresh timestamp.
 */
export async function verifyTable(
  datasetSlug: string,
  tableId: string,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<{ ok: boolean; reason?: string; table?: BdTableMeta; dataset?: BdDatasetMeta }> {
  const ds = await datasetBySlug(datasetSlug, opts);
  if (!ds) return { ok: false, reason: `dataset '${datasetSlug}' not found in BD metadata` };
  const t = ds.tables.find((x) => x.tableId === tableId || x.slug === tableId);
  if (!t) return { ok: false, reason: `table '${tableId}' not found in dataset '${datasetSlug}'`, dataset: ds };
  if (!isKeylessEligible(t)) {
    return { ok: false, reason: `table '${datasetSlug}.${tableId}' is BD Pro (isClosed) — keyless path unavailable`, table: t, dataset: ds };
  }
  return { ok: true, table: t, dataset: ds };
}
