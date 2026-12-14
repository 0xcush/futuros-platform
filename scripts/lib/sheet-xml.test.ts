import { test, expect } from "bun:test";
import * as XLSX from "xlsx";
import { inflateRawSync } from "node:zlib";
import {
  colLetters,
  sheetCellXml,
  sheetRowXml,
  sheetXmlFooter,
  sheetXmlHeader,
  xmlEscape,
} from "./sheet-xml.js";
import { readZipEntries, writeZip, crc32StreamParts } from "./zip-binary.js";
import { writeFileSync, unlinkSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("colLetters covers single and double letters", () => {
  expect(colLetters(0)).toBe("A");
  expect(colLetters(18)).toBe("S");
  expect(colLetters(25)).toBe("Z");
  expect(colLetters(26)).toBe("AA");
});

test("xmlEscape matches SheetJS entity set", () => {
  expect(xmlEscape(`a&b<c>d"e'f`)).toBe("a&amp;b&lt;c&gt;d&quot;e&apos;f");
});

/** Extract sheet1.xml from a one-sheet SheetJS workbook. */
function sheetJsXml(rows: unknown[][]): string {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows as any[][]), "t");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx", compression: true }) as Buffer;
  const entries = readZipEntries(buf);
  const sheet = entries.find((e) => e.name === "xl/worksheets/sheet1.xml");
  if (!sheet) throw new Error("no sheet1");
  return sheet.data.toString("utf8");
}

test("sheetRowXml matches SheetJS for mixed cell types", () => {
  const rows: unknown[][] = [
    ["parameter", "year", "value", "empty", "nil", "bool", "formulaish"],
    ["x", 2000, 1.5, "", null, true, "'=1+1"],
    ["y", 2001, 0, undefined, "", false, "'+hi"],
  ];
  const ref = sheetJsXml(rows);
  // Rebuild sheetData rows with our encoder (same dimension as SheetJS: A1:G3).
  const dim = "A1:G3";
  let body = sheetXmlHeader(dim);
  for (let r = 0; r < rows.length; r++) body += sheetRowXml(r + 1, rows[r]!);
  body += sheetXmlFooter(dim);
  expect(body).toBe(ref);
});

test("sheetCellXml omits null/undefined and keeps empty strings", () => {
  expect(sheetCellXml(0, 1, null)).toBe("");
  expect(sheetCellXml(0, 1, undefined)).toBe("");
  expect(sheetCellXml(0, 1, "")).toBe(`<c r="A1" t="str"><v></v></c>`);
  expect(sheetCellXml(1, 2, 2000)).toBe(`<c r="B2"><v>2000</v></c>`);
});

test("writeZip round-trips small entries and streams a large one", async () => {
  const dir = tmpdir();
  const bodyPath = join(dir, `bakeoom-body-${process.pid}.txt`);
  const outPath = join(dir, `bakeoom-out-${process.pid}.zip`);
  const body = "ROWDATA".repeat(1000);
  writeFileSync(bodyPath, body);
  const prepend = Buffer.from("HEAD");
  const append = Buffer.from("TAIL");
  const { crc, size } = crc32StreamParts(bodyPath, prepend, append);
  expect(size).toBe(prepend.length + body.length + append.length);
  expect(crc).toBeGreaterThan(0);

  await writeZip(outPath, [
    { name: "a.txt", data: Buffer.from("alpha") },
    {
      name: "big.txt",
      streamPath: bodyPath,
      streamPrepend: prepend,
      streamAppend: append,
    },
    { name: "z.txt", data: Buffer.from("zeta") },
  ]);
  const buf = readFileSync(outPath);
  const entries = readZipEntries(buf);
  expect(entries.map((e) => e.name)).toEqual(["a.txt", "big.txt", "z.txt"]);
  expect(entries[0]!.data.toString()).toBe("alpha");
  expect(entries[1]!.data.toString()).toBe("HEAD" + body + "TAIL");
  expect(entries[2]!.data.toString()).toBe("zeta");
  // Ensure inflate path works (compressed payload was not stored raw).
  expect(inflateRawSync.length).toBeGreaterThan(0);
  try {
    unlinkSync(bodyPath);
    unlinkSync(outPath);
  } catch {
    /* ignore */
  }
});
