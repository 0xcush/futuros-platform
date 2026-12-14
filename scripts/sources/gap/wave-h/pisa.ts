/**
 * OECD PISA · mean scores in mathematics, reading and science (15-year-olds).
 *
 * Keyless OECD StatLink XLSX, verified 2026-09-30:
 *   https://stat.link/wh9d4z  (301 → https://stat.link/files/53f23881-en/wh9d4z.xlsx)
 *   "PISA 2022 Results (Volume I)", Annex B1, chapter 5 trend tables
 *   (DOI 10.1787/53f23881-en, © OECD 2023, CC BY-NC-SA 3.0 IGO).
 *
 * Contract (measured on the live file):
 *   - Sheet "Table I.B1.5.4" = mean mathematics performance 2003-2022,
 *     "Table I.B1.5.5" = reading 2000-2022, "Table I.B1.5.6" = science 2006-2022.
 *   - Row 8 carries one "PISA <year>" header per cycle (merged over Mean/S.E.);
 *     row 9 labels the left column of each pair "Mean score". Later header cells
 *     read "PISA 2003\n(PISA 2022 - PISA 2003)" (score differences) and are
 *     ignored because they are not an exact "PISA <year>" match.
 *   - Column A is the English country name; a trailing "*" marks that one or
 *     more PISA sampling standards were not met (Jamaica, Panama in 2022).
 *     "m" = missing, dropped, never imputed.
 *   - The 2022 column equals the headline Table I.B1.2.x means (checked: CHL
 *     math 411.7, URY 408.7, MEX 395.0), so one file gives both the latest
 *     edition and the trend.
 *
 * Year honesty (from the table footnotes, rows ~104-105):
 *   - Costa Rica sat PISA 2009 in 2010 ("PISA 2009+") → stored as 2010.
 *   - Guatemala and Paraguay "PISA 2018" values are PISA for Development,
 *     administered in 2017 → stored as 2017.
 *
 * Coverage: 14 of 25 Futuros geos (ARG BRA CHL COL CRI DOM GTM JAM MEX PAN PER
 * PRY SLV URY). No PISA results for BLZ BOL CUB ECU GUY HND HTI NIC SUR TTO VEN.
 * JAM and SLV have a single cycle (2022) → `minPoints: 1` so the one real
 * edition is shown instead of dropped; no prior year is ever invented.
 *
 * Why not the other routes: WB EdStats LO.PISA.* stops at 2018; OECD SDMX has no
 * PISA dataflow; oecd.org HTML returns a Cloudflare 403 to scripts.
 *
 * The OOXML in these StatLink files uses an `x:` namespace prefix on every
 * element, which `scripts/sources/xlsx.ts` does not match, so the tiny parser
 * below strips element prefixes before reading. Pure helpers are exported for
 * tests.
 */
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  BROWSER_UA, toSeries,
} from "../../lib";
import { unzipMember } from "../../xlsx";

export const PISA_TREND_XLSX = "https://stat.link/wh9d4z";
export const PISA_DOI_URL = "https://doi.org/10.1787/53f23881-en";

/** English names exactly as column A prints them (after stripping "*"). */
export const PISA_EN_TO_ISO3: Record<string, string> = {
  "Argentina": "ARG",
  "Belize": "BLZ",
  "Bolivia": "BOL",
  "Brazil": "BRA",
  "Chile": "CHL",
  "Colombia": "COL",
  "Costa Rica": "CRI",
  "Cuba": "CUB",
  "Dominican Republic": "DOM",
  "Ecuador": "ECU",
  "El Salvador": "SLV",
  "Guatemala": "GTM",
  "Guyana": "GUY",
  "Haiti": "HTI",
  "Honduras": "HND",
  "Jamaica": "JAM",
  "Mexico": "MEX",
  "Nicaragua": "NIC",
  "Panama": "PAN",
  "Paraguay": "PRY",
  "Peru": "PER",
  "Suriname": "SUR",
  "Trinidad and Tobago": "TTO",
  "Uruguay": "URY",
  "Venezuela": "VEN",
};

/**
 * Cycle label → assessment year, where the footnotes say the test was not
 * administered in the cycle's nominal year.
 */
export const PISA_YEAR_OVERRIDES: Record<string, Record<number, number>> = {
  CRI: { 2009: 2010 }, // PISA 2009+ administered in 2010
  GTM: { 2018: 2017 }, // PISA for Development, 2017
  PRY: { 2018: 2017 }, // PISA for Development, 2017
};

/** Per-country OECD Education GPS PISA profile (ISO3-keyed, more specific than the DOI). */
export function pisaCountryUrl(iso3: string): string {
  return `https://gpseducation.oecd.org/CountryProfile?primaryCountry=${iso3}&treshold=10&topic=PI`;
}

// ── minimal OOXML reading (pure) ─────────────────────────────────────────────

/** Drop element namespace prefixes: `<x:row>` → `<row>`, `</x:c>` → `</c>`. */
export function stripElementPrefixes(xml: string): string {
  return xml.replace(/<(\/?)[A-Za-z][\w.-]*:(?=[A-Za-z])/g, "<$1");
}

function xmlDecode(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");
}

export function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  for (const si of stripElementPrefixes(xml).matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    let s = "";
    for (const t of si[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) s += t[1];
    out.push(xmlDecode(s));
  }
  return out;
}

/** Resolve a sheet's zip member path from workbook.xml + its rels. null if absent. */
export function sheetMemberPath(workbookXml: string, relsXml: string, sheetName: string): string | null {
  const wb = stripElementPrefixes(workbookXml);
  const rels = stripElementPrefixes(relsXml);
  let rid = "";
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const nm = m[0].match(/\bname="([^"]*)"/);
    const id = m[0].match(/\br:id="([^"]*)"/);
    if (nm && id && xmlDecode(nm[1]) === sheetName) { rid = id[1]; break; }
  }
  if (!rid) return null;
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = m[0].match(/\bId="([^"]*)"/);
    const tgt = m[0].match(/\bTarget="([^"]*)"/);
    if (id && tgt && id[1] === rid) {
      let t = tgt[1].replace(/^\//, "").replace(/^\.\.\//, "");
      if (!t.startsWith("xl/")) t = "xl/" + t;
      return t;
    }
  }
  return null;
}

function colIndex(ref: string): number {
  const m = ref.match(/^([A-Z]+)/);
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Worksheet XML → row-major grid (0-based rows/cols) of string cells. */
export function gridFromSheetXml(sheetXml: string, shared: string[]): string[][] {
  const xml = stripElementPrefixes(sheetXml);
  const grid: string[][] = [];
  for (const rowM of xml.matchAll(/<row\b[^>]*\br="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const r = parseInt(rowM[1], 10) - 1;
    const cells: string[] = grid[r] || (grid[r] = []);
    for (const cM of rowM[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cM[1];
      const body = cM[2] ?? "";
      const ref = attrs.match(/\br="([A-Z]+\d+)"/);
      const ci = ref ? colIndex(ref[1]) : cells.length;
      const t = (attrs.match(/\bt="([^"]+)"/) || [])[1] || "n";
      let val = "";
      if (t === "s") {
        const v = body.match(/<v>([\s\S]*?)<\/v>/);
        if (v) val = shared[parseInt(v[1], 10)] ?? "";
      } else if (t === "inlineStr" || t === "str") {
        const it = body.match(/<t\b[^>]*>([\s\S]*?)<\/t>/);
        const vv = body.match(/<v>([\s\S]*?)<\/v>/);
        val = xmlDecode(it ? it[1] : vv ? vv[1] : "");
      } else {
        const v = body.match(/<v>([\s\S]*?)<\/v>/);
        if (v) val = v[1];
      }
      if (ci >= 0) cells[ci] = val;
    }
  }
  return grid;
}

// ── table → series (pure) ────────────────────────────────────────────────────

export interface PisaTable {
  /** iso3 → ascending, null-free series (assessment years after overrides). */
  byCountry: Map<string, SeriesPoint[]>;
  /** iso3 whose row carried the "*" sampling-standards caution. */
  caution: Set<string>;
}

/**
 * Parse one "Mean ... performance, by PISA cycle" trend sheet.
 * Only LAC rows in PISA_EN_TO_ISO3 are kept; OECD averages, other countries,
 * "m" cells and footnotes are dropped.
 */
export function pisaSeriesFromGrid(grid: string[][]): PisaTable {
  const byCountry = new Map<string, SeriesPoint[]>();
  const caution = new Set<string>();
  // Header row: the first row with >=2 cells exactly "PISA <year>".
  let hdr = -1;
  let yearCols: Array<{ col: number; year: number }> = [];
  for (let r = 0; r < Math.min(grid.length, 40); r++) {
    const row = grid[r] ?? [];
    const cols: Array<{ col: number; year: number }> = [];
    row.forEach((c, i) => {
      const m = (c ?? "").trim().match(/^PISA ((?:19|20)\d{2})$/);
      if (m) cols.push({ col: i, year: Number(m[1]) });
    });
    if (cols.length >= 2) { hdr = r; yearCols = cols; break; }
  }
  if (hdr < 0) return { byCountry, caution };
  // Guard: the sub-header under each cycle must read "Mean score".
  const sub = grid[hdr + 1] ?? [];
  yearCols = yearCols.filter(({ col }) => (sub[col] ?? "").trim() === "Mean score");
  if (!yearCols.length) return { byCountry, caution };

  for (let r = hdr + 2; r < grid.length; r++) {
    const row = grid[r];
    if (!row) continue;
    const rawName = (row[0] ?? "").trim();
    if (!rawName) continue;
    const starred = /\*\s*$/.test(rawName);
    const name = rawName.replace(/\*+\s*$/, "").trim();
    const iso = PISA_EN_TO_ISO3[name];
    if (!iso) continue;
    const over = PISA_YEAR_OVERRIDES[iso] ?? {};
    const pts: Array<{ year: number; value: number | null }> = [];
    for (const { col, year } of yearCols) {
      const raw = (row[col] ?? "").trim();
      if (!raw || raw === "m" || raw === "c" || raw === "w" || raw === "x") continue;
      const v = Number(raw);
      if (!Number.isFinite(v) || v <= 0) continue;
      pts.push({ year: over[year] ?? year, value: Math.round(v * 10) / 10 });
    }
    const series = toSeries(pts);
    if (!series.length) continue;
    byCountry.set(iso, series);
    if (starred) caution.add(iso);
  }
  return { byCountry, caution };
}

// ── specs ────────────────────────────────────────────────────────────────────

const COMMON = {
  good_direction: "up" as const,
  pillars: ["educacion"],
  source_key: "OECD_PISA",
  source_name: "OCDE PISA 2022 Resultados (Volumen I)",
  minPoints: 1,
};

export const PISA_PICKS: Array<{ sheet: string; spec: Omit<IndicatorSpec, "source_url"> }> = [
  {
    sheet: "Table I.B1.5.4",
    spec: {
      ...COMMON,
      id: "pisa_math_mean",
      label_es: "PISA · puntaje promedio en matemáticas (15 años)",
      label_en: "PISA · mean mathematics score (age 15)",
      unit: "puntos PISA (media OCDE 2022 = 472)",
      citation_prefix: "pisa-math",
    },
  },
  {
    sheet: "Table I.B1.5.5",
    spec: {
      ...COMMON,
      id: "pisa_reading_mean",
      label_es: "PISA · puntaje promedio en lectura (15 años)",
      label_en: "PISA · mean reading score (age 15)",
      unit: "puntos PISA (media OCDE 2022 = 476)",
      citation_prefix: "pisa-read",
    },
  },
  {
    sheet: "Table I.B1.5.6",
    spec: {
      ...COMMON,
      id: "pisa_science_mean",
      label_es: "PISA · puntaje promedio en ciencias (15 años)",
      label_en: "PISA · mean science score (age 15)",
      unit: "puntos PISA (media OCDE 2022 = 485)",
      citation_prefix: "pisa-sci",
    },
  },
];

async function downloadXlsx(url: string): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": BROWSER_UA },
        redirect: "follow",
        signal: AbortSignal.timeout(90_000),
      });
      if (!res.ok) { console.warn(`  [pisa] HTTP ${res.status} ${url}`); continue; }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength < 10_000 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
        console.warn(`  [pisa] not an xlsx (${buf.byteLength} bytes) ${url}`);
        continue;
      }
      const p = path.join(tmpdir(), `futuros-pisa-${process.pid}-${Date.now()}.xlsx`);
      writeFileSync(p, buf);
      return p;
    } catch (e) {
      console.warn(`  [pisa] fetch failed ${url}: ${(e as Error).message}`);
    }
  }
  return null;
}

export const adapterOecdPisa: Adapter = {
  name: "OECD PISA mean scores",
  run: async () => {
    const file = await downloadXlsx(PISA_TREND_XLSX);
    if (!file) {
      console.warn("  [pisa] StatLink wh9d4z unreachable · honest empty");
      return [];
    }
    const wb = unzipMember(file, "xl/workbook.xml");
    const rels = unzipMember(file, "xl/_rels/workbook.xml.rels");
    const ssx = unzipMember(file, "xl/sharedStrings.xml");
    if (!wb || !rels || !ssx) {
      console.warn("  [pisa] workbook parts missing · honest empty");
      return [];
    }
    const shared = parseSharedStrings(ssx);
    const out: IndicatorData[] = [];
    for (const pick of PISA_PICKS) {
      const member = sheetMemberPath(wb, rels, pick.sheet);
      const xml = member ? unzipMember(file, member) : null;
      if (!xml) {
        console.warn(`  [pisa] sheet ${pick.sheet} missing · ${pick.spec.id} skipped`);
        continue;
      }
      const { byCountry, caution } = pisaSeriesFromGrid(gridFromSheetXml(xml, shared));
      if (byCountry.size < 8) {
        console.warn(`  [pisa] ${pick.spec.id}: only ${byCountry.size} countries · skipped`);
        continue;
      }
      if (caution.size) {
        console.log(`  [pisa] ${pick.spec.id}: sampling-standard caution (*) for ${[...caution].join(",")}`);
      }
      out.push({ spec: { ...pick.spec, source_url: pisaCountryUrl }, byCountry });
    }
    return out;
  },
};
