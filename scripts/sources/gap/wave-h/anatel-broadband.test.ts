import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import {
  AcessosAggregator,
  ANATEL_BLF_ZIP,
  ANATEL_SMP_ZIP,
  BLF_WIDE_RE,
  BRA_UFS,
  DensityCollector,
  latestPlausibleDensity,
  mergeMonths,
  parseCentralDirectory,
  parseEocd,
  parseNationalTotal,
  parseNum,
  SMP_EXCLUDE,
  SMP_LONG_HIST,
  SMP_WIDE_RE,
  SNAPSHOT_PATH,
  WideAcessosAggregator,
  yearEndByUf,
  type AnatelSnapshot,
} from "./anatel-broadband";
import { inferSourceKey, lookupSourceMeta, type SourceKey } from "../../../../src/lib/source-registry";
import {
  blfDensityCitationId,
  blfSeriesCitationId,
  braUnits,
  buildPointCell,
  buildSeriesCell,
  smpSeriesCitationId,
} from "../../adm1/bake-anatel";

/** Prefix rules for this source (ANATEL already resolves via built-in `anatel-`). */
const PREFIXES: Array<[string, string]> = [
  ["anatel-blf-dens-uf-", "ANATEL"],
  ["anatel-blf-uf-", "ANATEL"],
  ["anatel-smp-uf-", "ANATEL"],
];

const FIX = resolve(import.meta.dir, "fixtures");
const lines = (f: string) => readFileSync(resolve(FIX, f), "utf8").split("\n");

// ─── zip central directory ───────────────────────────────────────────────

/** Minimal single-entry deflate zip, built in memory (no network, no fixture binary). */
function makeZip(name: string, body: string): Buffer {
  const data = deflateRawSync(Buffer.from(body));
  const nameB = Buffer.from(name);
  const lh = Buffer.alloc(30);
  lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8);
  lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(body.length, 22); lh.writeUInt16LE(nameB.length, 26);
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10);
  cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(body.length, 24); cd.writeUInt16LE(nameB.length, 28);
  cd.writeUInt32LE(0, 42);
  const cdOffset = 30 + nameB.length + data.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(46 + nameB.length, 12); eocd.writeUInt32LE(cdOffset, 16);
  return Buffer.concat([lh, nameB, data, cd, nameB, eocd]);
}

test("EOCD + central directory locate an entry and its bytes inflate back", () => {
  const body = readFileSync(resolve(FIX, "anatel-total.csv"), "utf8");
  const zip = makeZip("Acessos_Banda_Larga_Fixa_Total.csv", body);
  const tail = zip.subarray(zip.length - 64);
  const e = parseEocd(tail, zip.length)!;
  expect(e.total).toBe(1);
  const [entry] = parseCentralDirectory(zip.subarray(e.cdOffset, e.cdOffset + e.cdSize));
  expect(entry!.name).toBe("Acessos_Banda_Larga_Fixa_Total.csv");
  expect(entry!.method).toBe(8);
  const start = entry!.localOffset + 30 + zip.readUInt16LE(26) + zip.readUInt16LE(28);
  expect(inflateRawSync(zip.subarray(start, start + entry!.compSize)).toString()).toBe(body);
});

test("parseEocd returns null when there is no end-of-central-directory record", () => {
  expect(parseEocd(Buffer.alloc(100), 1000)).toBeNull();
});

// ─── entry selection ─────────────────────────────────────────────────────

test("entry patterns pick the wide twins and the SMP long history, never the huge microdata", () => {
  expect(BLF_WIDE_RE.test("Acessos_Banda_Larga_Fixa_2019_2020_Colunas.csv")).toBe(true);
  expect(BLF_WIDE_RE.test("Acessos_Banda_Larga_Fixa_2007-2010_Colunas.csv")).toBe(true);
  expect(BLF_WIDE_RE.test("Acessos_Banda_Larga_Fixa_2026_Colunas.csv")).toBe(true);
  expect(BLF_WIDE_RE.test("Acessos_Banda_Larga_Fixa_2026.csv")).toBe(false);
  expect(SMP_WIDE_RE.test("Acessos_Telefonia_Movel_2025_2S_Colunas.csv")).toBe(true);
  expect(SMP_WIDE_RE.test("Acessos_Telefonia_Movel_2025_2S.csv")).toBe(false);
  // 2005-200901 wide file has no UF column: must not be selected.
  expect(SMP_WIDE_RE.test("Acessos_Telefonia_Movel_2005-200901_Modalidade_Colunas.csv")).toBe(false);
  expect(SMP_LONG_HIST).toBe("Acessos_Telefonia_Movel_2005-2018_Modalidade.csv");
});

// ─── parsers ─────────────────────────────────────────────────────────────

test("parseNum reads pt-BR decimals and treats blanks as missing", () => {
  expect(parseNum("26,525297834573")).toBeCloseTo(26.5253, 4);
  expect(parseNum("1.234,5")).toBe(1234.5);
  expect(parseNum("56820358")).toBe(56820358);
  expect(parseNum("")).toBeNull();
  expect(parseNum(undefined)).toBeNull();
});

test("wide aggregator sums month columns by UF, skips blanks and non-UF rows", () => {
  const agg = new WideAcessosAggregator();
  for (const l of lines("anatel-blf-colunas.csv")) agg.push(l);
  expect(agg.rows).toBe(3);
  expect(agg.rejected).toBe(1); // UF "XX"
  expect(agg.byMonth.get("2025-12")!.get("MG")).toBe(1); // blank + 1: blank adds nothing
  expect(agg.byMonth.get("2026-01")!.get("MG")).toBe(697);
  expect(agg.byMonth.get("2025-11")!.get("SP")).toBe(1000);
  expect(agg.byMonth.get("2026-01")!.has("XX")).toBe(false);
});

test("SMP exclusion drops every M2M spelling and PONTO_DE_SERVICO, keeps OCIOSO", () => {
  const agg = new WideAcessosAggregator(SMP_EXCLUDE);
  const rows = [
    "UF;Tipo de Produto;2020-12",
    "SP;VOZ+DADOS;100", "SP;M2M_PADRAO;7", "SP;M2M_ESPECIAL;5", "SP;OCIOSO_M2M_ESPECIAL;1",
    "SP;M2M;3", "SP;PONTO_DE_SERVICO;2", "SP;OCIOSO;4",
  ];
  for (const l of rows) agg.push(l);
  expect(agg.byMonth.get("2020-12")!.get("SP")).toBe(104);
  expect(agg.excluded).toBe(5);
  // a missing exclusion column is an error, never a silent no-op
  expect(() => new WideAcessosAggregator(SMP_EXCLUDE).push("UF;2020-12")).toThrow();
});

test("committed snapshot: every shipped year-end month reconciles with the zip's own Total.csv", () => {
  const snap = JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")) as AnatelSnapshot;
  for (const block of [snap.blf, snap.smp]) {
    expect(block.national.length).toBeGreaterThanOrEqual(2);
    const rec = new Map(block.reconciliation.map((r) => [r.period, r]));
    for (const p of block.national) {
      const r = rec.get(`${p.year}-${String(p.month).padStart(2, "0")}`)!;
      expect(r.total_csv).not.toBeNull();
      expect(Math.abs(r.uf_sum - r.total_csv!) / r.total_csv!).toBeLessThanOrEqual(0.005);
      // national = sum of the 27 UF values for that year
      const s = BRA_UFS.reduce((a, uf) => a + (block.by_uf[uf]!.find((q) => q.year === p.year)?.value ?? NaN), 0);
      expect(s).toBe(p.value);
    }
    // only December, except the newest year
    for (const p of block.national.slice(0, -1)) expect(p.month).toBe(12);
  }
});

test("long aggregator sums Acessos by (Ano, Mês, UF) and rejects bad months / blank counts", () => {
  const agg = new AcessosAggregator();
  for (const l of lines("anatel-smp-long.csv")) agg.push(l);
  expect(agg.byMonth.get("2018-12")!.get("SP")).toBe(53100);
  expect(agg.byMonth.get("2018-12")!.get("CE")).toBe(40);
  expect(agg.rejected).toBe(2);
  expect(agg.byMonth.has("2018-13")).toBe(false);
});

test("national total parser", () => {
  const t = parseNationalTotal(lines("anatel-total.csv"));
  expect(t.get("2026-07")).toBe(56820358);
  expect(t.get("2007-03")).toBe(6362032);
});

test("density: blank and defective months never ship; only a complete, plausible latest month", () => {
  const dc = new DensityCollector();
  for (const l of lines("anatel-densidade.csv")) dc.push(l);
  // blank Brasil 2024-12 dropped; municipal row ignored
  expect(dc.rows.some((r) => r.period === "2024-12")).toBe(false);
  expect(dc.rows.some((r) => r.level === "municipio")).toBe(false);
  // fixture has only SP + MA at 2026-07 → incomplete → null (never a partial month)
  expect(latestPlausibleDensity(dc.rows, 1, 100)).toBeNull();
  const full = [
    { period: "2026-07", geo: "BR", level: "brasil", value: 26.5 },
    ...BRA_UFS.map((uf) => ({ period: "2026-07", geo: uf, level: "uf", value: 20 })),
  ];
  expect(latestPlausibleDensity(full, 1, 100)?.byUf.SP).toBe(20);
  // one implausible UF (the 2025-12 SP 0.086 defect shape) poisons the month
  const bad = full.map((r) => (r.geo === "SP" ? { ...r, value: 0.086 } : r));
  expect(latestPlausibleDensity(bad, 1, 100)).toBeNull();
  // an older good month is NOT substituted for a broken newest one
  const older = full.map((r) => ({ ...r, period: "2026-06" }));
  expect(latestPlausibleDensity([...older, ...bad], 1, 100)).toBeNull();
});

// ─── year-end selection ──────────────────────────────────────────────────

function month(value: number, skip: string[] = []): Map<string, number> {
  return new Map(BRA_UFS.filter((u) => !skip.includes(u)).map((u) => [u, value]));
}

test("year-end = December; newest year uses latest month; no December → year dropped; partial month dropped", () => {
  const byMonth = new Map<string, Map<string, number>>([
    ["2023-11", month(5)],        // 2023 has no December → 2023 dropped (never carried back)
    ["2024-12", month(10)],
    ["2025-11", month(11)],
    ["2025-12", month(12)],
    ["2026-06", month(13)],
    ["2026-07", month(14, ["AC"])], // partial month → dropped, so 2026 uses June
  ]);
  const { byUf, national } = yearEndByUf(byMonth);
  expect(byUf.SP!.map((p) => [p.year, p.month, p.value])).toEqual([[2024, 12, 10], [2025, 12, 12], [2026, 6, 13]]);
  expect(national.at(-1)).toEqual({ year: 2026, month: 6, value: 13 * 27 });
});

test("reconciliation predicate rejects a month and never substitutes another month for that year", () => {
  const byMonth = new Map([["2024-11", month(1)], ["2024-12", month(1)], ["2025-12", month(2)]]);
  const { national } = yearEndByUf(byMonth, (p) => p !== "2024-12");
  expect(national.map((p) => p.year)).toEqual([2025]);
});

test("mergeMonths keeps the first entry's month and reports overlaps (no double counting)", () => {
  const a = { name: "a", byMonth: new Map([["2018-12", month(1)]]) };
  const b = { name: "b", byMonth: new Map([["2018-12", month(9)], ["2019-12", month(2)]]) };
  const { byMonth, overlaps } = mergeMonths([a, b]);
  expect(byMonth.get("2018-12")!.get("SP")).toBe(1);
  expect(byMonth.get("2019-12")!.get("SP")).toBe(2);
  expect(overlaps).toEqual(["2018-12@b"]);
});

// ─── registry wiring ─────────────────────────────────────────────────────

test("citation prefixes resolve to the existing ANATEL key and are not shadowed", () => {
  const prefixes = PREFIXES.map(([p]) => p);
  expect(prefixes).toEqual(expect.arrayContaining(["anatel-blf-uf-", "anatel-smp-uf-", "anatel-blf-dens-uf-"]));
  for (const [p, key] of PREFIXES) {
    expect(key).toBe("ANATEL");
    expect(p.endsWith("-")).toBe(true);
    expect(inferSourceKey(`${p}bra-sao-paulo-2026`)).toBe("ANATEL");
    // must not swallow the curated national NSO ids, nor be swallowed by them
    for (const nso of ["anatel-bandalarga-fixa-", "anatel-telefonia-movel-"]) {
      expect(nso.startsWith(p)).toBe(false);
      expect(p.startsWith(nso)).toBe(false);
    }
  }
  for (const [p] of PREFIXES) for (const [q] of PREFIXES) if (p !== q) expect(q.startsWith(p)).toBe(false);
  const meta = lookupSourceMeta("ANATEL" as SourceKey);
  expect(meta).toBeDefined();
  // citation URL (the specific zip) is strictly more specific than url_root
  for (const u of [ANATEL_BLF_ZIP, ANATEL_SMP_ZIP]) expect(u.replace(/\/$/, "")).not.toBe(meta!.url_root.replace(/\/$/, ""));
});

// ─── bake builders (pure, no public/data writes) ─────────────────────────

function snapshot(): AnatelSnapshot {
  const ye = (y: number, m: number, v: number) => ({ year: y, month: m, value: v });
  const by_uf: Record<string, ReturnType<typeof ye>[]> = {};
  const smp_uf: Record<string, ReturnType<typeof ye>[]> = {};
  for (const uf of BRA_UFS) {
    by_uf[uf] = [ye(2024, 12, 100), ye(2025, 12, 110), ye(2026, 7, 121)];
    smp_uf[uf] = [ye(2025, 12, 1000), ye(2026, 7, 1010)];
  }
  by_uf.AC = [ye(2026, 7, 5)]; // single point → no series cell
  const density: Record<string, number> = Object.fromEntries(BRA_UFS.map((u) => [u, 20]));
  density.SP = 35.758916692191;
  return {
    retrieved_at: "2026-09-30",
    license: "test",
    blf: {
      zip_url: ANATEL_BLF_ZIP, panel_url: "p", zip_last_modified: null,
      entries: ["Acessos_Banda_Larga_Fixa_2026_Colunas.csv"],
      national: [ye(2024, 12, 2700), ye(2025, 12, 2970), ye(2026, 7, 3267)],
      by_uf, reconciliation: [],
      density_latest: { period: "2026-07", unit: "accesos/100 hogares", brasil: 26.525297834573, by_uf: density, entry: "Densidade_Banda_Larga_Fixa.csv" },
    },
    smp: {
      zip_url: ANATEL_SMP_ZIP, panel_url: "p", zip_last_modified: null,
      entries: ["Acessos_Telefonia_Movel_2026_2S_Colunas.csv"],
      national: [ye(2025, 12, 27000), ye(2026, 7, 27270)], by_uf: smp_uf, reconciliation: [], density_latest: null,
    },
  };
}

test("braUnits maps all 27 UF codes to canonical slugs", () => {
  const units = braUnits();
  expect(units).toHaveLength(27);
  expect(units.find((u) => u.uf === "SP")!.slug).toBe("sao-paulo");
  expect(units.find((u) => u.uf === "DF")!.slug).toBe("distrito-federal");
  expect(new Set(units.map((u) => u.slug)).size).toBe(27);
});

test("series cell: real points only, per-UF citations, SMP in detail, <2 points → no cell", () => {
  const snap = snapshot();
  const units = braUnits();
  const sp = buildSeriesCell(snap, units.find((u) => u.uf === "SP")!)!;
  expect(sp.cell.state_series).toEqual([{ year: 2024, value: 100 }, { year: 2025, value: 110 }, { year: 2026, value: 121 }]);
  expect(sp.cell.national_last).toBe(3267);
  expect(sp.cell.citation_id).toBe(blfSeriesCitationId("sao-paulo", 2026));
  expect(sp.cell.source_url).toBe(ANATEL_BLF_ZIP);
  expect(sp.cell.coverage).toBe("official");
  expect(sp.cell.delta_series).toEqual([]);
  expect(sp.citations.map((c) => c.id)).toEqual([blfSeriesCitationId("sao-paulo", 2026), smpSeriesCitationId("sao-paulo", 2026)]);
  for (const c of sp.citations) {
    expect(inferSourceKey(c.id)).toBe("ANATEL");
    expect(c.title.includes("—")).toBe(false);
  }
  expect(JSON.stringify(sp.cell).includes("—")).toBe(false);
  expect(buildSeriesCell(snap, units.find((u) => u.uf === "AC")!)).toBeNull();
});

test("point cell: ANATEL density with same-file national anchor and correct-sign delta", () => {
  const snap = snapshot();
  const sp = buildPointCell(snap, braUnits().find((u) => u.uf === "SP")!, "state:x")!;
  expect(sp.cell.state_value).toBe(35.76);
  expect(sp.cell.national_value).toBe(26.53);
  expect(sp.cell.delta_vs_country_pct).toBe(35);
  expect(sp.cell.vintage_year).toBe(2026);
  expect(sp.cell.state_id).toBe("state:x");
  expect(sp.citation.id).toBe(blfDensityCitationId("sao-paulo", "2026-07"));
  expect(sp.citation.id).toBe("anatel-blf-dens-uf-bra-sao-paulo-202607");
  snap.blf.density_latest = null;
  expect(buildPointCell(snap, braUnits()[0]!, "state:x")).toBeNull();
});
