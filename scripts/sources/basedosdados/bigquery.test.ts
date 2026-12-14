/**
 * bigquery.test.ts — offline. Proves the credentialed path stays INERT without
 * GCP: the guard that keeps a scheduled refresh from ever starting a bill.
 */
import { expect, test } from "bun:test";
import {
  resolveBigQueryConfig,
  isBigQueryConfigured,
  bigQueryBlockedReason,
  bqTableId,
  buildMunicipioFiscalSql,
  buildCountSql,
  blockedTableSql,
  parseBigQueryResponse,
  runAggregateQuery,
  BigQueryUnconfiguredError,
} from "./bigquery.ts";
import { BQ_ONLY_TABLES } from "./catalog.ts";

const EMPTY: Record<string, string | undefined> = {};
const FULL = { GCP_PROJECT_ID: "mi-proyecto", GCP_ACCESS_TOKEN: "ya29.token" };

test("no GCP configured ⇒ inert, and the reason names the missing variables", () => {
  expect(resolveBigQueryConfig(EMPTY)).toBeNull();
  expect(isBigQueryConfigured(EMPTY)).toBe(false);
  expect(bigQueryBlockedReason(EMPTY)).toBe("unset: GCP_PROJECT_ID, GCP_ACCESS_TOKEN");
});

test("a billing project WITHOUT a token is still blocked — half-credentials never run", () => {
  const half = { GCP_PROJECT_ID: "mi-proyecto" };
  expect(resolveBigQueryConfig(half)).toBeNull();
  expect(bigQueryBlockedReason(half)).toBe("unset: GCP_ACCESS_TOKEN");
});

test("both variables present ⇒ configured; the alias env name also works", () => {
  expect(resolveBigQueryConfig(FULL)).toEqual({
    billingProject: "mi-proyecto",
    accessToken: "ya29.token",
  });
  expect(bigQueryBlockedReason(FULL)).toBeNull();
  expect(
    resolveBigQueryConfig({ BASEDOSDADOS_BILLING_PROJECT: "otro", GCP_ACCESS_TOKEN: "t" })!
      .billingProject,
  ).toBe("otro");
});

test("runAggregateQuery THROWS when unconfigured — it never returns empty data", async () => {
  await expect(
    runAggregateQuery("SELECT 1", { config: null }),
  ).rejects.toBeInstanceOf(BigQueryUnconfiguredError);
});

test("the unconfigured error tells the reader exactly how to unblock it", async () => {
  const err = await runAggregateQuery("SELECT 1", { config: null }).catch((e) => e as Error);
  expect(err.message).toContain("GCP_PROJECT_ID");
  expect(err.message).toContain("UNBAKED");
});

test("bqTableId points at BD's public project, backtick-quoted", () => {
  expect(bqTableId("br_me_siconfi", "municipio_despesas_funcao")).toBe(
    "`basedosdados.br_me_siconfi.municipio_despesas_funcao`",
  );
});

test("the fiscal SQL aggregates to (municipality, year, account) — never a raw pull", () => {
  const sql = buildMunicipioFiscalSql({
    datasetId: "br_me_siconfi",
    tableId: "municipio_despesas_funcao",
    estagio: "Despesas Empenhadas",
    contas: ["Saúde", "Educação"],
    yearFrom: 2018,
    yearTo: 2023,
  });
  expect(sql).toContain("GROUP BY id_municipio, ano, conta");
  expect(sql).toContain("SUM(valor) AS valor");
  expect(sql).toContain("ano BETWEEN 2018 AND 2023");
  expect(sql).toContain("'Saúde', 'Educação'");
  expect(sql).not.toContain("SELECT *");
});

test("single quotes in an account name are escaped, not interpolated raw", () => {
  const sql = buildMunicipioFiscalSql({
    datasetId: "d", tableId: "t", estagio: "E",
    contas: ["Alvorada D'Oeste"], yearFrom: 2020, yearTo: 2021,
  });
  expect(sql).toContain("'Alvorada D\\'Oeste'");
});

test("every documented BQ-only slice has a runnable existence probe", () => {
  for (const t of BQ_ONLY_TABLES) {
    expect(blockedTableSql(t)).toBe(
      `SELECT COUNT(*) AS n FROM \`basedosdados.${t.datasetId}.${t.tableId}\``,
    );
  }
  expect(buildCountSql("a", "b")).toContain("COUNT(*)");
});

test("parseBigQueryResponse flattens BigQuery's schema/rows envelope", () => {
  const payload = {
    schema: { fields: [{ name: "id_municipio" }, { name: "valor" }] },
    rows: [{ f: [{ v: "3550308" }, { v: "42" }] }, { f: [{ v: "3304557" }, { v: null }] }],
    totalBytesProcessed: "1024",
  };
  const r = parseBigQueryResponse(payload);
  expect(r.rows).toEqual([
    { id_municipio: "3550308", valor: "42" },
    { id_municipio: "3304557", valor: null },
  ]);
  expect(r.totalBytesProcessed).toBe(1024);
});

test("parseBigQueryResponse tolerates an empty result set", () => {
  expect(parseBigQueryResponse({}).rows).toEqual([]);
  expect(parseBigQueryResponse({}).totalBytesProcessed).toBe(0);
});

test("a configured query always sets maximumBytesBilled — no unbounded scan", async () => {
  let body: any = null;
  const spy = (async (_u: string, init: any) => {
    body = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => ({ schema: { fields: [] }, rows: [] }) };
  }) as unknown as typeof fetch;
  await runAggregateQuery("SELECT 1", {
    config: { billingProject: "p", accessToken: "t" },
    fetchImpl: spy,
  });
  expect(Number(body.maximumBytesBilled)).toBeGreaterThan(0);
  expect(body.useLegacySql).toBe(false);
});
