// Structural checks for the bounded ZIP reader used by check-api (no network,
// no full-workbook inflate). Run: bun test scripts/check-api.test.ts
import { test, expect } from "bun:test";
import { writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { writeZip, readZipCentralDirectory, readZipEntryAt } from "./lib/zip-binary.js";

test("readZipCentralDirectory finds workbook + sheet entries without full inflate", async () => {
  const out = join(tmpdir(), `check-api-zip-${process.pid}.xlsx`);
  await writeZip(out, [
    { name: "xl/workbook.xml", data: Buffer.from('<workbook><sheet name="a"/></workbook>') },
    { name: "xl/worksheets/sheet4.xml", data: Buffer.from("<worksheet/>") },
    { name: "[Content_Types].xml", data: Buffer.from("<Types/>") },
  ]);
  const entries = readZipCentralDirectory(out);
  expect(entries.map((e) => e.name)).toEqual([
    "xl/workbook.xml",
    "xl/worksheets/sheet4.xml",
    "[Content_Types].xml",
  ]);
  const wb = entries.find((e) => e.name === "xl/workbook.xml")!;
  expect(wb.uncompSize).toBeGreaterThan(0);
  const xml = readZipEntryAt(out, wb.localOffset, wb.compSize, wb.compressionMethod).toString("utf8");
  expect(xml).toContain("<sheet");
  const s4 = entries.find((e) => e.name === "xl/worksheets/sheet4.xml")!;
  expect(s4.uncompSize).toBeGreaterThan(0);
  try { unlinkSync(out); } catch { /* ignore */ }
});
