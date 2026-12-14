import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import {
  LB_SPECS,
  LB_WAVES,
  adapterLatinobarometro,
  lbByCountry,
  lbWaveUrl,
  lbZipUrl,
  readDta,
  readLbCsv,
  sharesFromColumns,
  sharesFromZip,
  unzipMember,
  weightedShares,
  type WaveShares,
} from "./latinobarometro-opinion";
import { SOURCES, PREFIXES } from "./latinobarometro-opinion.meta";

const CSV = readFileSync(join(import.meta.dir, "fixtures/latinobarometro-2024-synthetic.csv"), "utf8");
const W2024 = LB_WAVES.find((w) => w.year === 2024)!;
const W2018 = LB_WAVES.find((w) => w.year === 2018)!;

// ─── minimal Stata 114/115 writer (test-only, synthetic data) ──────────────
type Col = { name: string; type: number; values: Array<number | string>; label?: string };
function writeDta(cols: Col[], labels: Record<string, Array<[number, string]>>, le = true): Buffer {
  const nobs = cols[0].values.length;
  const parts: Buffer[] = [];
  const u16 = (v: number) => { const b = Buffer.alloc(2); le ? b.writeUInt16LE(v) : b.writeUInt16BE(v); return b; };
  const u32 = (v: number) => { const b = Buffer.alloc(4); le ? b.writeUInt32LE(v) : b.writeUInt32BE(v); return b; };
  const i32 = (v: number) => { const b = Buffer.alloc(4); le ? b.writeInt32LE(v) : b.writeInt32BE(v); return b; };
  const fixed = (s: string, n: number) => { const b = Buffer.alloc(n); b.write(s, "latin1"); return b; };
  parts.push(Buffer.from([115, le ? 2 : 1, 1, 0]), u16(cols.length), u32(nobs), Buffer.alloc(81), Buffer.alloc(18));
  parts.push(Buffer.from(cols.map((c) => c.type)));
  for (const c of cols) parts.push(fixed(c.name, 33));
  parts.push(Buffer.alloc(2 * (cols.length + 1)));
  for (const _ of cols) parts.push(fixed("%8.0g", 49));
  for (const c of cols) parts.push(fixed(c.label ?? "", 33));
  for (const _ of cols) parts.push(Buffer.alloc(81));
  parts.push(Buffer.alloc(5)); // end of expansion fields
  for (let r = 0; r < nobs; r++) {
    for (const c of cols) {
      const v = c.values[r];
      if (c.type <= 244) { parts.push(fixed(String(v), c.type)); continue; }
      const n = Number(v);
      switch (c.type) {
        case 251: parts.push(Buffer.from([Number.isNaN(n) ? 101 : n & 0xff])); break;
        case 252: { const b = Buffer.alloc(2); le ? b.writeInt16LE(Number.isNaN(n) ? 32741 : n) : b.writeInt16BE(Number.isNaN(n) ? 32741 : n); parts.push(b); break; }
        default: { const b = Buffer.alloc(8); le ? b.writeDoubleLE(n) : b.writeDoubleBE(n); parts.push(b); }
      }
    }
  }
  for (const [name, entries] of Object.entries(labels)) {
    const txt = Buffer.concat(entries.map(([, t]) => Buffer.from(t + "\0", "latin1")));
    let off = 0;
    const offs: Buffer[] = []; const vals: Buffer[] = [];
    for (const [v, t] of entries) { offs.push(u32(off)); vals.push(i32(v)); off += Buffer.byteLength(t, "latin1") + 1; }
    const table = Buffer.concat([u32(entries.length), u32(txt.length), ...offs, ...vals, txt]);
    parts.push(u32(table.length), fixed(name, 33), Buffer.alloc(3), table);
  }
  return Buffer.concat(parts);
}

function synthWave(le: boolean, supportLabel = "La democracia es preferible a cualquier otra forma de gobierno") {
  const idenpa: number[] = []; const wt: number[] = []; const sup: number[] = []; const sat: number[] = []; const city: string[] = [];
  for (const [c, k] of [[32, 800], [484, 800], [724, 800]] as const) {
    for (let i = 0; i < k; i++) {
      idenpa.push(c); wt.push(i % 2 === 0 ? 1.5 : 0.5); city.push("x");
      sup.push([1, 2, 3, -1][i % 4]); // yes w=1.5, base all four
      sat.push([2, 3, -3, NaN][i % 4]); // -3 not applicable, NaN = Stata missing
    }
  }
  return writeDta(
    [
      { name: "CIUDAD", type: 5, values: city },
      { name: "IDENPA", type: 252, values: idenpa, label: "IDENPA" },
      { name: "P12STGBS", type: 251, values: sup, label: "P12STGBS" },
      { name: "P13STGBS.A", type: 251, values: sat, label: "P13STGBS.A" },
      { name: "WT", type: 255, values: wt },
    ],
    {
      P12STGBS: [[-1, "No sabe"], [1, supportLabel], [2, "Autoritario"], [3, "Da lo mismo"]],
      "P13STGBS.A": [[1, "Muy satisfecho"], [2, "Mas bien satisfecho"], [3, "No muy"], [4, "Nada"]],
    },
    le,
  );
}

function zipOf(name: string, data: Buffer): Buffer {
  const comp = deflateRawSync(data);
  const nameB = Buffer.from(name);
  const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8);
  lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nameB.length, 26);
  const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10);
  cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(nameB.length, 28); cd.writeUInt32LE(0, 42);
  const cdOff = 30 + nameB.length + comp.length;
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(46 + nameB.length, 12); eocd.writeUInt32LE(cdOff, 16);
  return Buffer.concat([lh, nameB, comp, cd, nameB, eocd]);
}

// ─── wiring ────────────────────────────────────────────────────────────────

test("adapter + specs are well-formed", () => {
  expect(adapterLatinobarometro.name).toBe("Latinobarometro democracy opinion (open bulk microdata)");
  for (const s of Object.values(LB_SPECS)) {
    expect(s.pillars).toEqual(["gobernanza-democratica"]);
    expect(s.source_key).toBe("LATINOBAROMETRO");
    expect(s.good_direction).toBe("up");
    for (const f of [s.label_es, s.label_en, s.source_name]) expect(f).not.toContain("—");
  }
  expect(new Set(Object.values(LB_SPECS).map((s) => s.id)).size).toBe(2);
});

test("LATINOBAROMETRO source meta + prefix rules", () => {
  const meta = SOURCES.LATINOBAROMETRO;
  expect(meta).toBeDefined();
  expect(meta.license).toBe("cite-only");
  for (const m of [meta.methodology, meta.methodology_en ?? "", meta.methodology_pt ?? ""]) {
    expect(m.length).toBeGreaterThan(80);
    expect(m).not.toContain("—");
  }
  for (const s of Object.values(LB_SPECS)) {
    expect(PREFIXES).toContainEqual([`${s.citation_prefix}-`, "LATINOBAROMETRO"]);
  }
});

test("wave URLs are more specific than url_root and point at the provider", () => {
  const root = SOURCES.LATINOBAROMETRO.url_root;
  expect(lbWaveUrl(2024)).toBe("https://www.latinobarometro.org/latinobarometro-2024");
  expect(lbWaveUrl(2024)).not.toBe(root);
  for (const w of LB_WAVES) expect(lbZipUrl(w)).toMatch(new RegExp(`^https://www\\.latinobarometro\\.org/documents/LAT-${w.year}/.+\\.zip$`));
  expect(LB_WAVES.map((w) => w.year)).toEqual([2016, 2017, 2018, 2020, 2023, 2024]);
});

// ─── 2024 CSV path ─────────────────────────────────────────────────────────

test("2024 CSV: BOM + quoted header + float cells parse; shares match hand calc", () => {
  const { nobs, columns } = readLbCsv(CSV, ["idenpa", "wt", "P11STGBS", "P12STGBS.A"]);
  expect(nobs).toBe(1464);
  const s = sharesFromColumns(W2024, columns);
  // ARG: support yes w=3.5 over base 7.5 (code -4 out of base) → 46.7
  expect(s.support.get("ARG")).toBe(46.7);
  // ARG: satisfaction yes (1,2) w=2.0 over base 5.5 (code -5 out) → 36.4
  expect(s.satisfaction.get("ARG")).toBe(36.4);
  expect(s.support.get("URY")).toBe(75);
  expect(s.satisfaction.get("URY")).toBe(75);
  expect(s.support.has("ESP")).toBe(false); // Spain 724 is out of scope
  expect(s.support.has("BOL")).toBe(false); // 24 respondents < 300: never a national sample
  expect([...s.support.keys()].sort()).toEqual(["ARG", "URY"]);
});

test("CSV guard: missing IDENPA or ragged row throws", () => {
  expect(() => readLbCsv('"A";"B"\n1;2\n', ["A"])).toThrow(/IDENPA/);
  expect(() => readLbCsv('"IDENPA";"WT"\n32.0;1.0\n32.0\n', ["idenpa"])).toThrow(/cells/);
});

test("answer outside the question's domain throws (moved question code)", () => {
  const c = new Float64Array([32, 32]); const w = new Float64Array([1, 1]); const a = new Float64Array([1, 7]);
  expect(() => weightedShares(c, w, a, { yes: [1], domain: [1, 2, 3] }, "t")).toThrow(/outside domain/);
});

// ─── Stata path ────────────────────────────────────────────────────────────

for (const le of [true, false]) {
  test(`Stata 115 reader (${le ? "LOHI" : "HILO"}): columns, missing, value labels`, () => {
    const buf = synthWave(le);
    const d = readDta(buf, ["idenpa", "wt", "P12STGBS", "P13STGBS.A"]);
    expect(d.release).toBe(115);
    expect(d.nobs).toBe(2400);
    expect(d.varnames).toEqual(["CIUDAD", "IDENPA", "P12STGBS", "P13STGBS.A", "WT"]);
    expect(d.columns.idenpa[0]).toBe(32);
    expect(d.columns.wt[1]).toBe(0.5);
    expect(Number.isNaN(d.columns["P13STGBS.A"][3])).toBe(true); // Stata missing byte → NaN
    expect(d.valueLabels.P12STGBS.get(1)).toMatch(/preferible/);
    const s = sharesFromColumns(W2018, d.columns, d);
    // support: yes (code 1) w=1.5 over base 1.5+0.5+1.5+0.5 = 4 → 37.5
    expect(s.support.get("ARG")).toBe(37.5);
    expect(s.support.get("MEX")).toBe(37.5);
    // satisfaction: code 2 (w 1.5) yes, 3 (w .5) no, -3 and missing out of base → 75
    expect(s.satisfaction.get("ARG")).toBe(75);
    expect(s.support.has("ESP")).toBe(false);
  });
}

test("Stata guard: code-1 label that is not the expected answer throws", () => {
  const buf = synthWave(true, "Muy de acuerdo");
  const d = readDta(buf, ["idenpa", "wt", "P12STGBS", "P13STGBS.A"]);
  expect(() => sharesFromColumns(W2018, d.columns, d)).toThrow(/question moved/);
});

test("Stata guard: new-format release (117/118) throws instead of misreading", () => {
  expect(() => readDta(Buffer.from("<stata_dta><header><release>118</release>"), ["x"])).toThrow(/release/);
});

test("zip round-trip: deflated member is found and parsed end to end", () => {
  const zip = zipOf("Latinobarometro_2018_Esp_Stata_v20190303.dta", synthWave(true));
  expect(unzipMember(zip, /Esp.*\.dta$/i)).not.toBeNull();
  expect(unzipMember(zip, /\.csv$/)).toBeNull();
  const s = sharesFromZip(W2018, zip);
  expect(s.support.get("ARG")).toBe(37.5);
  expect(() => sharesFromZip(W2024, zip)).toThrow(/no member/);
});

// ─── series assembly ───────────────────────────────────────────────────────

test("series: ascending, minPoints enforced, stale-latest countries dropped, no imputation", () => {
  const mk = (m: Record<string, number>): WaveShares => ({ support: new Map(Object.entries(m)), satisfaction: new Map() });
  const perWave: Array<[number, WaveShares]> = [
    [2024, mk({ ARG: 74.6, URY: 70.1 })],
    [2020, mk({ ARG: 55.3, NIC: 47.8, URY: 74 })],
    [2018, mk({ NIC: 51.5, CHL: 58.5, ESP: 50 })],
  ];
  const all = lbByCountry(perWave, "support");
  expect(all.get("ARG")).toEqual([{ year: 2020, value: 55.3 }, { year: 2024, value: 74.6 }]);
  expect(all.has("CHL")).toBe(false); // one point < minPoints 2
  expect(all.has("ESP")).toBe(false);
  expect(all.get("NIC")?.length).toBe(2);
  const fresh = lbByCountry(perWave, "support", 2, 2024);
  expect(fresh.has("NIC")).toBe(false); // latest 2020: never carried to 2024
  expect([...fresh.keys()].sort()).toEqual(["ARG", "URY"]);
});
