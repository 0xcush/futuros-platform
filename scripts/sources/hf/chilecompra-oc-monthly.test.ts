import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import {
  adapterChilecompraOc,
  CHILECOMPRA_OC_SOURCE,
  chilecompraOcUrl,
  foldOcCsvText,
  foldOcZipStream,
  parseClp,
  periodOf,
  REQUIRED_COLUMNS,
  SemicolonCsvParser,
  trailingCompleteMonths,
} from "./chilecompra-oc-monthly";

// Verbatim 9-item slice of oc-da/2026-8.zip (7 distinct orders, one order with
// three item rows, multi-line quoted descriptions). Supplier columns redacted.
const FIXTURE = path.join(import.meta.dir, "fixtures", "chilecompra-oc-2026-8-sample.zip");
const zipBytes = () => new Uint8Array(fs.readFileSync(FIXTURE));

async function* chunked(buf: Uint8Array, size: number): AsyncIterable<Uint8Array> {
  for (let i = 0; i < buf.length; i += size) yield buf.subarray(i, i + size);
}

function csvFromFixture(): string {
  const b = zipBytes();
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const start = 30 + dv.getUint16(26, true) + dv.getUint16(28, true);
  return new TextDecoder("latin1").decode(inflateRawSync(b.subarray(start)));
}

function zipOf(name: string, text: string, method = 8): Uint8Array {
  const data = method === 8 ? deflateRawSync(Buffer.from(text, "latin1")) : Buffer.from(text, "latin1");
  const nameBuf = Buffer.from(name);
  const h = Buffer.alloc(30);
  h.writeUInt32LE(0x04034b50, 0);
  h.writeUInt16LE(20, 4);
  h.writeUInt16LE(8, 6); // bit 3: data descriptor
  h.writeUInt16LE(method, 8);
  h.writeUInt16LE(nameBuf.length, 26);
  return new Uint8Array(Buffer.concat([h, nameBuf, data]));
}

test("url builder uses unpadded month and the oc-da container", () => {
  expect(chilecompraOcUrl({ year: 2026, month: 8 })).toBe(
    "https://transparenciachc.blob.core.windows.net/oc-da/2026-8.zip",
  );
  expect(periodOf({ year: 2026, month: 8 })).toBe("2026-08");
});

test("trailing months are complete months only, oldest first, across a year boundary", () => {
  expect(trailingCompleteMonths(new Date("2026-09-30T12:00:00Z"), 3)).toEqual([
    { year: 2026, month: 6 },
    { year: 2026, month: 7 },
    { year: 2026, month: 8 },
  ]);
  expect(trailingCompleteMonths(new Date("2026-02-01T00:00:00Z"), 2)).toEqual([
    { year: 2025, month: 12 },
    { year: 2026, month: 1 },
  ]);
});

test("parseClp handles decimal comma and R-style exponent, rejects junk", () => {
  expect(parseClp("589466,5")).toBe(589466.5);
  expect(parseClp("2,8e+07")).toBe(28_000_000);
  expect(parseClp("38556000")).toBe(38_556_000);
  expect(parseClp("NA")).toBeNull();
  expect(parseClp("")).toBeNull();
  expect(parseClp("1.234.567")).toBeNull();
});

test("csv parser survives quoted ; and CRLF and any chunking", () => {
  const text = '"a";"b"\r\n"x;1";"line1\r\nline2"\r\n"he said ""hi""";z\r\n';
  for (const size of [1, 2, 3, 7, 1000]) {
    const rows: string[][] = [];
    const p = new SemicolonCsvParser((r) => rows.push(r));
    for (let i = 0; i < text.length; i += size) p.push(text.slice(i, i + size));
    p.end();
    expect(rows).toEqual([
      ["a", "b"],
      ["x;1", "line1\r\nline2"],
      ['he said "hi"', "z"],
    ]);
  }
});

test("fixture folds to order-level aggregates (dedup by Codigo)", () => {
  const r = foldOcCsvText(csvFromFixture(), "2026-08", { minPoCount: 1 });
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  expect(r.rows).toBe(9);
  expect(r.fields).toEqual({
    po_count: 7,
    po_value_clp_bn: 0.726,
    direct_award_value_share_pct: 6.11,
    direct_award_count_share_pct: 28.57,
    compra_agil_count_share_pct: 28.57,
    framework_value_share_pct: 1.58,
  });
});

test("streamed zip fold equals text fold at any chunk size", async () => {
  const want = foldOcCsvText(csvFromFixture(), "2026-08", { minPoCount: 1 });
  for (const size of [17, 512, 1 << 20]) {
    const got = await foldOcZipStream(chunked(zipBytes(), size), "2026-08", { minPoCount: 1 });
    expect(got).toEqual(want);
  }
});

test("floor rejects a truncated month (real months are ~150k orders)", () => {
  const r = foldOcCsvText(csvFromFixture(), "2026-08");
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toContain("truncated");
});

test("schema drift fails loudly: missing required column", () => {
  const text = csvFromFixture().replace('"EsTratoDirecto"', '"EsTratoDirecto2"');
  const r = foldOcCsvText(text, "2026-08", { minPoCount: 1 });
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toContain("EsTratoDirecto");
});

test("schema drift fails loudly: file no longer keyed on FechaEnvio month", () => {
  const r = foldOcCsvText(csvFromFixture(), "2026-07", { minPoCount: 1 });
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toContain("FechaEnvio");
});

test("unparseable amounts above tolerance reject the month (no imputation)", () => {
  const head = REQUIRED_COLUMNS.join(";");
  const rows = ["A;2026-08-01;SE;No;No;NA", "B;2026-08-02;SE;No;No;100"];
  const r = foldOcCsvText(`${head}\n${rows.join("\n")}\n`, "2026-08", { minPoCount: 1 });
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toContain("unparseable");
});

test("zip guards: bad signature, stored member, byte cap", async () => {
  const csv = `${REQUIRED_COLUMNS.join(";")}\nA;2026-08-01;SE;No;No;100\n`;
  const bad = new Uint8Array(64);
  const r1 = await foldOcZipStream(chunked(bad, 64), "2026-08", { minPoCount: 1 });
  expect(r1).toEqual({ ok: false, error: "not a zip: bad local-header signature" });
  const r2 = await foldOcZipStream(chunked(zipOf("x.csv", csv, 0), 64), "2026-08", { minPoCount: 1 });
  expect(r2.ok).toBe(false);
  const r3 = await foldOcZipStream(chunked(zipBytes(), 100), "2026-08", { minPoCount: 1, maxBytes: 200 });
  expect(r3.ok).toBe(false);
  if (!r3.ok) expect(r3.error).toContain("byte cap");
  const r4 = await foldOcZipStream(chunked(zipOf("x.csv", csv), 5), "2026-08", { minPoCount: 1 });
  expect(r4.ok).toBe(true);
});

test("adapter identity", () => {
  expect(adapterChilecompraOc.source).toBe(CHILECOMPRA_OC_SOURCE);
  expect(adapterChilecompraOc.name).not.toContain("—");
});
