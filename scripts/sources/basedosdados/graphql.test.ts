/**
 * graphql.test.ts — offline. Every payload below is a VERBATIM recording of the
 * Base dos Dados public backend made on 2026-09-04 (see __fixtures__/). No test
 * in this file touches the network: `bun test` gates `prebuild`, which gates
 * every build and every scheduled refresh (AGENTS.md §4).
 */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  bareId,
  datasetPageUrl,
  parseDatasets,
  parseTableDetail,
  isKeylessEligible,
  nodes,
  verifyTable,
  bdQuery,
  BdGraphQLError,
  type FetchLike,
} from "./graphql.ts";

const FIX = join(import.meta.dir, "__fixtures__");
const fixture = (n: string) => JSON.parse(readFileSync(join(FIX, n), "utf8"));

const PIB = fixture("graphql-dataset-pib.json");
const TABLE_DETAIL = fixture("graphql-table-detail-pib-municipio.json");

/** A `fetch` stub that answers every call with one recorded payload. */
const stub = (payload: unknown, ok = true, status = 200): FetchLike =>
  async () => ({ ok, status, json: async () => payload });

test("bareId strips the Relay node prefix and is idempotent", () => {
  expect(bareId("TableNode:83f016c9-33e5-4d1f-afbd-c066a1651c7b")).toBe(
    "83f016c9-33e5-4d1f-afbd-c066a1651c7b",
  );
  expect(bareId("83f016c9-33e5-4d1f-afbd-c066a1651c7b")).toBe(
    "83f016c9-33e5-4d1f-afbd-c066a1651c7b",
  );
});

test("datasetPageUrl builds the public BD page, optionally focused on a table", () => {
  const ds = "DatasetNode:fcf025ca-8b19-4131-8e2d-5ddb12492347";
  const tb = "TableNode:fbbbe77e-d234-4113-8af5-98724a956943";
  expect(datasetPageUrl(ds)).toBe(
    "https://basedosdados.org/dataset/fcf025ca-8b19-4131-8e2d-5ddb12492347",
  );
  expect(datasetPageUrl(ds, tb)).toBe(
    "https://basedosdados.org/dataset/fcf025ca-8b19-4131-8e2d-5ddb12492347" +
      "?table=fbbbe77e-d234-4113-8af5-98724a956943",
  );
});

test("nodes() unwraps Relay edges and tolerates nulls", () => {
  expect(nodes({ edges: [{ node: 1 }, null, { node: 2 }, {}] })).toEqual([1, 2]);
  expect(nodes(undefined)).toEqual([]);
  expect(nodes({ edges: null })).toEqual([]);
});

test("parseDatasets shapes the recorded PIB dataset, producer included", () => {
  const [ds] = parseDatasets(PIB);
  expect(ds.slug).toBe("pib");
  expect(ds.nodeId).toBe("DatasetNode:fcf025ca-8b19-4131-8e2d-5ddb12492347");
  expect(ds.organizations).toContain("Instituto Brasileiro de Geografia e Estatística (IBGE)");
  expect(ds.tables.length).toBeGreaterThan(5);
});

test("parseTable resolves the BigQuery coordinate from cloudTables", () => {
  const [ds] = parseDatasets(PIB);
  const mun = ds.tables.find((t) => t.tableId === "municipio")!;
  expect(mun.datasetId).toBe("br_ibge_pib");
  expect(mun.tableId).toBe("municipio");
  expect(mun.nodeId).toBe("TableNode:fbbbe77e-d234-4113-8af5-98724a956943");
  expect(mun.isClosed).toBe(false);
  expect(mun.numberRows).toBeGreaterThan(100_000);
});

test("isKeylessEligible rejects BD Pro tables — `gini` is closed, `municipio` is not", () => {
  const [ds] = parseDatasets(PIB);
  const gini = ds.tables.find((t) => t.tableId === "gini")!;
  const mun = ds.tables.find((t) => t.tableId === "municipio")!;
  expect(gini.isClosed).toBe(true);
  expect(isKeylessEligible(gini)).toBe(false);
  expect(isKeylessEligible(mun)).toBe(true);
});

test("parseTableDetail carries the column contract and its parent dataset", () => {
  const d = parseTableDetail(TABLE_DETAIL)!;
  expect(d.datasetSlug).toBe("pib");
  expect(d.tableId).toBe("municipio");
  const names = d.columns.map((c) => c.name);
  for (const c of ["id_municipio", "ano", "pib", "va"]) expect(names).toContain(c);
  expect(d.columns.find((c) => c.name === "pib")!.type).toBe("INT64");
});

test("parseTableDetail returns null on an empty result rather than throwing", () => {
  expect(parseTableDetail({ data: { allTable: { edges: [] } } })).toBeNull();
});

test("verifyTable confirms a pinned open table", async () => {
  const r = await verifyTable("pib", "municipio", { fetchImpl: stub(PIB) });
  expect(r.ok).toBe(true);
  expect(r.table!.datasetId).toBe("br_ibge_pib");
});

test("verifyTable refuses a BD Pro table instead of downloading it", async () => {
  const r = await verifyTable("pib", "gini", { fetchImpl: stub(PIB) });
  expect(r.ok).toBe(false);
  expect(r.reason).toContain("BD Pro");
});

test("verifyTable reports a retired table so the ingest can SKIP, not impute", async () => {
  const r = await verifyTable("pib", "tabela_que_nao_existe", { fetchImpl: stub(PIB) });
  expect(r.ok).toBe(false);
  expect(r.reason).toContain("not found");
});

test("verifyTable reports a retired dataset", async () => {
  const empty = { data: { allDataset: { edges: [] } } };
  const r = await verifyTable("dataset_fantasma", "municipio", { fetchImpl: stub(empty) });
  expect(r.ok).toBe(false);
  expect(r.reason).toContain("not found");
});

test("bdQuery surfaces GraphQL-level errors, not just HTTP ones", async () => {
  const payload = { errors: [{ message: "Unknown argument 'organizations_Slug_Icontains'" }] };
  await expect(bdQuery("{ x }", {}, { fetchImpl: stub(payload) })).rejects.toBeInstanceOf(
    BdGraphQLError,
  );
});

test("bdQuery surfaces a non-200 as a BdGraphQLError", async () => {
  await expect(
    bdQuery("{ x }", {}, { fetchImpl: stub({}, false, 503) }),
  ).rejects.toThrow("HTTP 503");
});
