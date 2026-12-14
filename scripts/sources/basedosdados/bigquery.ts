/**
 * bigquery.ts — the OPTIONAL, credentialed path into Base dos Dados.
 *
 * BD's full lake lives in the public `basedosdados` BigQuery project. Reading it
 * is free of charge to BD but NOT free to the reader: BigQuery bills the query
 * to the *caller's* project, so every request needs a billing project. That is
 * the one thing this repo cannot assume — no GCP is configured on the build host
 * and none is configured in CI.
 *
 * So the contract here is strict and deliberately boring:
 *
 *   • Nothing in this module runs without `GCP_PROJECT_ID` (or
 *     `BASEDOSDADOS_BILLING_PROJECT`) AND an access token. `runAggregateQuery()`
 *     throws `BigQueryUnconfiguredError` rather than silently returning nothing.
 *   • `ingest-basedosdados.ts` NEVER calls it on a default run. It is opt-in via
 *     `--with-bigquery`, so a scheduled refresh can never start billing.
 *   • The SQL builders are PURE and unit-tested against fixtures, so the blocked
 *     slices ship as reviewable code plus documentation instead of as a promise.
 *
 * Everything the platform actually bakes today comes from `storage.ts`, the
 * keyless path. This module exists for `BQ_ONLY_TABLES` — the municipal-fiscal
 * and Censo Escolar slices with no open download object.
 */

import type { BdBlockedTable } from "./catalog.ts";

export const BD_BQ_PROJECT = "basedosdados";
const BQ_API = "https://bigquery.googleapis.com/bigquery/v2/projects";

export class BigQueryUnconfiguredError extends Error {
  constructor(missing: string) {
    super(
      `Base dos Dados BigQuery path is not configured: ${missing} is unset. ` +
        `This slice stays UNBAKED by design — see scripts/sources/basedosdados/README.md. ` +
        `Set GCP_PROJECT_ID (billing project) + GCP_ACCESS_TOKEN to enable it.`,
    );
    this.name = "BigQueryUnconfiguredError";
  }
}

export interface BigQueryConfig {
  /** The CALLER's project — BigQuery bills scanned bytes here, not to BD. */
  billingProject: string;
  accessToken: string;
}

/**
 * Resolve credentials from the environment. Returns `null` — never throws and
 * never prompts — when GCP is absent, which is the normal case for CI and for
 * the local bake.
 */
export function resolveBigQueryConfig(
  env: Record<string, string | undefined> = process.env,
): BigQueryConfig | null {
  const billingProject = env.GCP_PROJECT_ID || env.BASEDOSDADOS_BILLING_PROJECT || "";
  const accessToken = env.GCP_ACCESS_TOKEN || env.GOOGLE_OAUTH_ACCESS_TOKEN || "";
  if (!billingProject || !accessToken) return null;
  return { billingProject, accessToken };
}

export function isBigQueryConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return resolveBigQueryConfig(env) !== null;
}

/** Human-readable reason, for the honest "blocked" note in the manifest. */
export function bigQueryBlockedReason(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const billingProject = env.GCP_PROJECT_ID || env.BASEDOSDADOS_BILLING_PROJECT;
  const accessToken = env.GCP_ACCESS_TOKEN || env.GOOGLE_OAUTH_ACCESS_TOKEN;
  if (billingProject && accessToken) return null;
  const missing = [
    !billingProject ? "GCP_PROJECT_ID" : null,
    !accessToken ? "GCP_ACCESS_TOKEN" : null,
  ].filter(Boolean);
  return `unset: ${missing.join(", ")}`;
}

// ── SQL builders (pure — this is what the unit tests exercise) ───────────────

/** Backtick-quoted fully-qualified BD table id. */
export function bqTableId(datasetId: string, tableId: string): string {
  return `\`${BD_BQ_PROJECT}.${datasetId}.${tableId}\``;
}

/**
 * BD's municipal fiscal tables are 20-27 M rows; pulling them raw would be both
 * expensive and useless. The only queries this module will ever issue are
 * AGGREGATES that collapse to one row per (municipality, year) — which is the
 * grain the platform stores anyway.
 */
export function buildMunicipioFiscalSql(opts: {
  datasetId: string;
  tableId: string;
  /** SICONFI stage, e.g. "Despesas Empenhadas". */
  estagio: string;
  /** Accounts to keep, e.g. ["Saúde", "Educação"]. */
  contas: string[];
  yearFrom: number;
  yearTo: number;
}): string {
  const contas = opts.contas.map((c) => `'${c.replace(/'/g, "\\'")}'`).join(", ");
  return [
    "SELECT",
    "  id_municipio,",
    "  ano,",
    "  conta,",
    "  SUM(valor) AS valor",
    `FROM ${bqTableId(opts.datasetId, opts.tableId)}`,
    `WHERE ano BETWEEN ${opts.yearFrom} AND ${opts.yearTo}`,
    `  AND estagio = '${opts.estagio.replace(/'/g, "\\'")}'`,
    `  AND conta IN (${contas})`,
    "GROUP BY id_municipio, ano, conta",
    "ORDER BY id_municipio, ano, conta",
  ].join("\n");
}

/** Row-count probe — the cheapest way to confirm a blocked table still exists. */
export function buildCountSql(datasetId: string, tableId: string): string {
  return `SELECT COUNT(*) AS n FROM ${bqTableId(datasetId, tableId)}`;
}

/** The SQL a reader would run for each documented `BQ_ONLY_TABLES` entry. */
export function blockedTableSql(t: BdBlockedTable): string {
  return buildCountSql(t.datasetId, t.tableId);
}

// ── Execution (guarded) ─────────────────────────────────────────────────────

export interface BqQueryResult {
  rows: Array<Record<string, string | null>>;
  totalBytesProcessed: number;
}

/** Pure: flatten BigQuery's `{schema, rows:[{f:[{v}]}]}` into plain objects. */
export function parseBigQueryResponse(payload: unknown): BqQueryResult {
  const p = payload as any;
  const fields: string[] = (p?.schema?.fields ?? []).map((f: any) => String(f?.name ?? ""));
  const rows = (p?.rows ?? []).map((r: any) => {
    const rec: Record<string, string | null> = {};
    (r?.f ?? []).forEach((cell: any, i: number) => {
      rec[fields[i] ?? String(i)] = cell?.v ?? null;
    });
    return rec;
  });
  return { rows, totalBytesProcessed: Number(p?.totalBytesProcessed ?? 0) || 0 };
}

/**
 * Run one aggregate against BD's BigQuery.
 *
 * Throws `BigQueryUnconfiguredError` when GCP is absent — the caller is expected
 * to catch it and record the slice as blocked, never to substitute a value.
 * `maximumBytesBilled` is always set: an unbounded scan of a 27 M-row table is a
 * real bill, and an ingest script must not be able to run one by accident.
 */
export async function runAggregateQuery(
  sql: string,
  opts: {
    config?: BigQueryConfig | null;
    maximumBytesBilled?: number;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<BqQueryResult> {
  const cfg = opts.config ?? resolveBigQueryConfig();
  if (!cfg) throw new BigQueryUnconfiguredError(bigQueryBlockedReason() ?? "GCP_PROJECT_ID");
  const f = opts.fetchImpl ?? globalThis.fetch;
  const res = await f(`${BQ_API}/${encodeURIComponent(cfg.billingProject)}/queries`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: sql,
      useLegacySql: false,
      // 8 GiB ceiling: enough for the aggregates above, far below a runaway scan.
      maximumBytesBilled: String(opts.maximumBytesBilled ?? 8 * 1024 ** 3),
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
  });
  if (!res.ok) {
    throw new Error(`BD BigQuery HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  return parseBigQueryResponse(await res.json());
}
