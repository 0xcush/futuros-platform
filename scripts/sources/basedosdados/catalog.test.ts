/**
 * catalog.test.ts — offline invariants on the pinned table set.
 *
 * These are the rules that stop a careless edit from shipping an unciteable or
 * un-downloadable slice: unique keys, well-formed BD node ids, and — the one the
 * platform's fail-closed `check-source-links` gate cares about — an `originUrl`
 * that is strictly MORE SPECIFIC than the producing agency's landing page.
 */
import { expect, test } from "bun:test";
import { BD_TABLES, BQ_ONLY_TABLES, specByKey, specPageUrl, fqTableName } from "./catalog.ts";
import { oneClickDownloadUrl } from "./storage.ts";

test("every pinned table has a unique key", () => {
  const keys = BD_TABLES.map((t) => t.key);
  expect(new Set(keys).size).toBe(keys.length);
});

test("every pinned table names a unique BigQuery coordinate", () => {
  const fq = BD_TABLES.map(fqTableName);
  expect(new Set(fq).size).toBe(fq.length);
});

test("node ids are Relay-prefixed uuids, so deep-links resolve", () => {
  const re = /^(Dataset|Table)Node:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  for (const t of BD_TABLES) {
    expect(t.datasetNodeId).toMatch(re);
    expect(t.tableNodeId).toMatch(re);
  }
});

test("specPageUrl deep-links to the specific TABLE, never the bare BD landing", () => {
  for (const t of BD_TABLES) {
    const url = specPageUrl(t);
    expect(url.startsWith("https://basedosdados.org/dataset/")).toBe(true);
    expect(url).toContain("?table=");
    expect(url).not.toBe("https://basedosdados.org");
  }
});

test("originUrl is a specific agency record, not a bare landing page", () => {
  const LANDINGS = new Set([
    "https://www.ibge.gov.br", "https://www.ibge.gov.br/",
    "https://www.gov.br/inep/pt-br", "https://www.gov.br/saude/pt-br",
    "https://siconfi.tesouro.gov.br", "https://basedosdados.org",
  ]);
  for (const t of BD_TABLES) {
    expect(t.originUrl.startsWith("https://")).toBe(true);
    expect(LANDINGS.has(t.originUrl)).toBe(false);
    // "specific" = at least one path segment beyond the host.
    expect(new URL(t.originUrl).pathname.replace(/\/$/, "").length).toBeGreaterThan(1);
  }
});

test("every pinned table declares the columns its ingest reads", () => {
  for (const t of BD_TABLES) {
    expect(t.requiredColumns.length).toBeGreaterThan(2);
    expect(new Set(t.requiredColumns).size).toBe(t.requiredColumns.length);
  }
});

test("every pinned table carries a producer distinct from the mirror, plus Spanish copy", () => {
  for (const t of BD_TABLES) {
    expect(t.producer.length).toBeGreaterThan(1);
    expect(t.producerName.length).toBeGreaterThan(5);
    expect(t.titleEs.length).toBeGreaterThan(10);
    expect(t.noteEs.length).toBeGreaterThan(40);
    expect(t.minRows).toBeGreaterThan(0);
  }
});

test("the municipio grain — the reason this integration exists — is actually covered", () => {
  const mun = BD_TABLES.filter((t) => t.grain === "municipio");
  expect(mun.length).toBeGreaterThanOrEqual(4);
  expect(mun.map((t) => t.producer)).toContain("IBGE");
  expect(mun.map((t) => t.producer)).toContain("INEP");
});

test("the join directory is present — without it nothing is joinable", () => {
  const dir = specByKey("bd-diretorio-municipio")!;
  expect(dir.datasetId).toBe("br_bd_diretorios_brasil");
  expect(dir.requiredColumns).toContain("id_municipio");
  expect(dir.requiredColumns).toContain("sigla_uf");
});

test("keyless download URLs are derivable for every pinned table", () => {
  for (const t of BD_TABLES) {
    expect(oneClickDownloadUrl(t)).toBe(
      `https://storage.googleapis.com/basedosdados-public/one-click-download/` +
        `${t.datasetId}/${t.tableId}/${t.tableId}.csv.gz`,
    );
  }
});

test("BQ-only slices are documented with a reason and never overlap the keyless set", () => {
  const keyless = new Set(BD_TABLES.map(fqTableName));
  expect(BQ_ONLY_TABLES.length).toBeGreaterThan(0);
  for (const b of BQ_ONLY_TABLES) {
    expect(keyless.has(`${b.datasetId}.${b.tableId}`)).toBe(false);
    expect(b.whyEs).toContain("GCP_PROJECT_ID");
    expect(b.approxRows).toBeGreaterThan(0);
  }
});

test("specByKey resolves a known key and returns undefined for an unknown one", () => {
  expect(specByKey("ibge-pib-municipio")!.datasetId).toBe("br_ibge_pib");
  expect(specByKey("no-existe")).toBeUndefined();
});
