/**
 * storage.test.ts — offline. The GCS listing is a verbatim 2026-09-04 recording;
 * the CSV samples are REAL rows cut from the downloaded tables, including the
 * São Paulo directory row whose `nome_regiao_metropolitana` is a quoted field
 * containing commas — the exact case a naive `split(",")` gets wrong.
 */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  oneClickDownloadUrl,
  listingUrl,
  parseStorageListing,
  openObjects,
  splitCsvRows,
  forEachCsvRow,
  csvHeader,
  numOrNull,
  listDatasetObjects,
  downloadTableCsv,
} from "./storage.ts";
import type { FetchLike } from "./graphql.ts";

const FIX = join(import.meta.dir, "__fixtures__");
const json = (n: string) => JSON.parse(readFileSync(join(FIX, n), "utf8"));
const csv = (n: string) => readFileSync(join(FIX, n), "utf8");

const LISTING = json("gcs-listing-br_ibge_pib.json");

test("oneClickDownloadUrl matches the verified public object path", () => {
  expect(oneClickDownloadUrl({ datasetId: "br_ibge_pib", tableId: "municipio" })).toBe(
    "https://storage.googleapis.com/basedosdados-public/one-click-download/" +
      "br_ibge_pib/municipio/municipio.csv.gz",
  );
});

test("listingUrl percent-encodes the prefix", () => {
  expect(listingUrl("br_ibge_pib")).toContain("prefix=one-click-download%2Fbr_ibge_pib%2F");
});

test("parseStorageListing types the recorded bucket listing", () => {
  const objs = parseStorageListing(LISTING);
  const mun = objs.find((o) => o.tableId === "municipio" && !o.isPro)!;
  expect(mun.datasetId).toBe("br_ibge_pib");
  expect(mun.size).toBeGreaterThan(1_000_000);
  expect(mun.name).toBe("one-click-download/br_ibge_pib/municipio/municipio.csv.gz");
});

test("openObjects drops the `_bdpro` twins we are not licensed to read", () => {
  const all = parseStorageListing(LISTING);
  expect(all.some((o) => o.isPro)).toBe(true);
  expect(openObjects(all).every((o) => !o.isPro)).toBe(true);
  expect(openObjects(all).length).toBeLessThan(all.length);
});

test("parseStorageListing returns [] for an empty or malformed payload", () => {
  expect(parseStorageListing({})).toEqual([]);
  expect(parseStorageListing({ items: null })).toEqual([]);
  expect(parseStorageListing(null)).toEqual([]);
});

test("splitCsvRows honours quoted fields containing commas (real São Paulo row)", () => {
  const rows = splitCsvRows(csv("diretorio-municipio-sample.csv"));
  const header = rows[0];
  const sp = rows.find((r) => r[0] === "3550308")!;
  expect(sp.length).toBe(header.length);
  const idx = header.indexOf("nome_regiao_metropolitana");
  expect(sp[idx]).toContain("Região Metropolitana de São Paulo,");
  // The columns AFTER the quoted field must not be shifted.
  expect(sp[header.indexOf("sigla_uf")]).toBe("SP");
  expect(sp[header.indexOf("nome_uf")]).toBe("São Paulo");
  expect(sp[header.indexOf("nome_regiao")]).toBe("Sudeste");
});

test("splitCsvRows handles doubled quotes, CRLF and a trailing newline", () => {
  const rows = splitCsvRows('a,b\r\n"x""y",2\r\n');
  expect(rows).toEqual([["a", "b"], ['x"y', "2"]]);
});

test("splitCsvRows keeps an embedded newline inside a quoted field", () => {
  expect(splitCsvRows('a,b\n"line1\nline2",2\n')).toEqual([["a", "b"], ["line1\nline2", "2"]]);
});

test("forEachCsvRow yields keyed records and counts only data rows", () => {
  const seen: Record<string, string>[] = [];
  const n = forEachCsvRow(csv("pib-municipio-sample.csv"), (r) => seen.push(r));
  expect(n).toBe(seen.length);
  const sp = seen.find((r) => r.id_municipio === "3550308" && r.ano === "2021")!;
  // Verified against IBGE's published PIB dos Municípios: R$ 828,980,608 thousand.
  expect(sp.pib).toBe("828980608000");
});

test("csvHeader reads only the first row", () => {
  expect(csvHeader(csv("populacao-municipio-sample.csv"))).toEqual([
    "ano", "sigla_uf", "id_municipio", "populacao",
  ]);
});

test("numOrNull treats BD's empty string as ABSENT, never as zero", () => {
  expect(numOrNull("")).toBeNull();
  expect(numOrNull("   ")).toBeNull();
  expect(numOrNull(undefined)).toBeNull();
  expect(numOrNull("no-es-numero")).toBeNull();
  expect(numOrNull("0")).toBe(0);
  expect(numOrNull("828980608000")).toBe(828980608000);
  expect(numOrNull(" 5.9 ")).toBe(5.9);
});

test("IDEB fixture: an empty `projecao` parses as null, not 0", () => {
  const rows: Record<string, string>[] = [];
  forEachCsvRow(csv("ideb-municipio-sample.csv"), (r) => rows.push(r));
  const sp = rows.find((r) => r.id_municipio === "3550308" && r.anos_escolares === "iniciais (1-5)")!;
  expect(numOrNull(sp.ideb)).toBe(5.9);
  expect(numOrNull(sp.projecao)).toBeNull();
});

test("listDatasetObjects degrades to [] on a failed listing instead of throwing", async () => {
  const bad: FetchLike = async () => ({ ok: false, status: 500, json: async () => ({}) });
  expect(await listDatasetObjects("br_ibge_pib", { fetchImpl: bad })).toEqual([]);
  const boom: FetchLike = async () => { throw new Error("network down"); };
  expect(await listDatasetObjects("br_ibge_pib", { fetchImpl: boom })).toEqual([]);
});

test("downloadTableCsv returns null (skip the slice) rather than a partial vintage", async () => {
  const notFound = (async () => ({
    ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0),
  })) as unknown as typeof fetch;
  expect(await downloadTableCsv({ datasetId: "x", tableId: "y" }, { fetchImpl: notFound })).toBeNull();
  const empty = (async () => ({
    ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0),
  })) as unknown as typeof fetch;
  expect(await downloadTableCsv({ datasetId: "x", tableId: "y" }, { fetchImpl: empty })).toBeNull();
});

test("downloadTableCsv gunzips a real gzip payload", async () => {
  const { gzipSync } = await import("node:zlib");
  const body = gzipSync(Buffer.from("ano,valor\n2021,7\n"));
  const ok = (async () => ({
    ok: true, status: 200,
    arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
  })) as unknown as typeof fetch;
  const text = await downloadTableCsv({ datasetId: "x", tableId: "y" }, { fetchImpl: ok });
  expect(text).toBe("ano,valor\n2021,7\n");
});
