/**
 * gdl-shdi.ts — single source of truth for the Global Data Lab Subnational HDI
 * (SHDI) database used by every ADM1 / convergence bake in this repo.
 *
 * WHY THIS EXISTS (2026-07-23)
 * ---------------------------------------------------------------------------
 * The whole subnational layer used to be pinned to a third-party Zenodo mirror
 * of SHDI **v8.3** (DOI 10.5281/zenodo.17467221, frozen Sept-2025, data to
 * 2022). GDL has since published v9.0 (5-Nov-2025, adds 2023), v9.1, v10.0
 * (23-Mar-2026), v10.1 and **v10.2 (13-May-2026, "several errors have been
 * corrected")** — none of which are on that Zenodo record, so re-bakes could
 * never advance past 2022.
 *
 * GDL's bulk CSV download is login-gated:
 *   GET https://globaldatalab.org/asset/665/Subnational%20HDI%20Data%20v10.2.csv
 *     → HTTP 403 "Login required — You need to be logged in to download this file."
 *   GET https://globaldatalab.org/shdi/download/            → HTTP 403 (same)
 *   GET https://globaldatalab.org/api/shdi/                 → HTTP 404
 *   Zenodo concept 17467220 has exactly ONE version (v8.3); no v9/v10 mirror.
 *
 * The **table views are not gated** and serve the current release:
 *   GET https://globaldatalab.org/shdi/table/<indicator>/<ISO3>/   → HTTP 200
 * Each page embeds schema.org JSON-LD declaring `"version": "10.2"` and
 * `"temporalCoverage": "1990-2023"`, and renders the full 1990–2023 matrix for
 * every region of that country (national "Total" row included), with the GDL
 * region code in the cell title (`ARGr101: Gran Buenos Aires`).
 *
 * So we harvest the 26 published indicators × 25 LATAM countries from the
 * table views and reassemble them into a CSV with the **exact same header and
 * row grain as the official bulk file**, which every downstream script already
 * knows how to parse. Nothing is derived, interpolated or invented: each cell
 * is the value GDL renders for that region-year-indicator.
 *
 * Precision note: the table view rounds to the published display precision
 * (indices 3 dp, lifexp/esch 2 dp, lgnic/msch 3 dp, pop integer thousands).
 * Every consumer rounds harder than that (indices → 1 dp on a 0–100 scale,
 * years → 1 dp), so no consumed figure loses a significant digit.
 *
 * Cache: .cache/gdl-shdi-v10.2.csv (harvest once, reuse). Force a re-harvest
 * with GDL_REFRESH=1.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchText, sleep } from "./lib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

/** Current GDL SHDI release harvested by this module. */
export const GDL_VERSION = "10.2";
/** Publication date of that release (globaldatalab.org/shdi/archive/). */
export const GDL_VERSION_DATE = "2026-05-13";
/** Last year with data in this release. */
export const GDL_LAST_YEAR = 2023;
/** Canonical citation string used across every GDL-sourced artefact. */
export const GDL_SOURCE = `Global Data Lab — Subnational HDI v${GDL_VERSION} (metodología PNUD)`;
/** Landing page for the database (the bulk file itself is login-gated). */
export const GDL_URL = "https://globaldatalab.org/shdi/";
/** Version archive that documents this release. */
export const GDL_ARCHIVE_URL = "https://globaldatalab.org/shdi/archive/";

/** Ungated per-indicator, per-country table view — usable as a deep-link cite. */
export function gdlTableUrl(indicator: string, iso3: string): string {
  return `https://globaldatalab.org/shdi/table/${indicator}/${iso3.toUpperCase()}/`;
}

/** Ungated all-countries table for one indicator (cite for cross-country records). */
export function gdlIndicatorUrl(indicator: string): string {
  return `https://globaldatalab.org/shdi/table/${indicator}/`;
}

/**
 * Numeric read of a GDL cell. An absent observation is an EMPTY string, and
 * `Number("")` is 0 — a silent fabrication. Always read cells through this.
 */
export function gdlNum(v: string | undefined | null): number {
  const t = (v ?? "").trim();
  if (t === "" || t.toUpperCase() === "NA") return NaN;
  return Number(t);
}

export const GDL_CACHE = path.join(ROOT, ".cache", `gdl-shdi-v${GDL_VERSION}.csv`);

/** The 25 platform countries. */
export const GDL_ISO3 = [
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU",
  "GTM", "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY",
  "SLV", "SUR", "TTO", "URY", "VEN",
];

/**
 * Column order of the official bulk CSV (v8.3 header, unchanged in v10.x).
 * The first eight are row keys; the rest are the 26 published indicators.
 */
const KEY_COLS = [
  "isocode3", "country", "continent", "datasource", "year", "gdlcode", "level", "region",
];
const INDICATORS = [
  "sgdi", "shdif", "shdim",
  "healthindexf", "healthindexm", "edindexf", "edindexm", "incindexf", "incindexm",
  "shdi", "healthindex", "edindex", "incindex",
  "lifexp", "lifexpf", "lifexpm",
  "esch", "eschf", "eschm",
  "msch", "mschf", "mschm",
  "lgnic", "lgnicf", "lgnicm",
  "pop",
];
const HEADER = [...KEY_COLS, ...INDICATORS];

/** ISO3 → (country, continent) exactly as the bulk CSV spells them. */
const COUNTRY_META: Record<string, [string, string]> = {
  ARG: ["Argentina", "America"], BLZ: ["Belize", "America"], BOL: ["Bolivia", "America"],
  BRA: ["Brazil", "America"], CHL: ["Chile", "America"], COL: ["Colombia", "America"],
  CRI: ["Costa Rica", "America"], CUB: ["Cuba", "America"],
  DOM: ["Dominican Republic", "America"], ECU: ["Ecuador", "America"],
  GTM: ["Guatemala", "America"], GUY: ["Guyana", "America"], HND: ["Honduras", "America"],
  HTI: ["Haiti", "America"], JAM: ["Jamaica", "America"], MEX: ["Mexico", "America"],
  NIC: ["Nicaragua", "America"], PAN: ["Panama", "America"], PER: ["Peru", "America"],
  PRY: ["Paraguay", "America"], SLV: ["El Salvador", "America"], SUR: ["Suriname", "America"],
  TTO: ["Trinidad and Tobago", "America"], URY: ["Uruguay", "America"],
  VEN: ["Venezuela", "America"],
};

interface ParsedTable {
  years: number[];
  rows: { gdlcode: string; region: string; values: string[] }[];
  version: string | null;
}

function stripTags(s: string): string {
  return s.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#x27;/gi, "'")
    .replace(/&ntilde;/g, "ñ").replace(/&nbsp;/g, " ");
}

/** Parse one /shdi/table/<ind>/<ISO>/ page into year columns + region rows. */
export function parseGdlTable(html: string): ParsedTable {
  const version = /"version"\s*:\s*"([^"]+)"/.exec(html)?.[1] ?? null;

  const years: number[] = [];
  const theadMatch = /<thead[\s\S]*?<\/thead>/.exec(html);
  if (theadMatch) {
    for (const m of theadMatch[0].matchAll(/<th class="year"[^>]*>(\d{4})<\/th>/g)) {
      years.push(Number(m[1]));
    }
  }

  const rows: ParsedTable["rows"] = [];
  const bodyMatch = /<tbody[\s\S]*?<\/tbody>/.exec(html);
  if (bodyMatch) {
    for (const trMatch of bodyMatch[0].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const tr = trMatch[1];
      const head = /<td class="region"><span title="([^"]*)">([\s\S]*?)<\/span><\/td>/.exec(tr);
      if (!head) continue; // country group header row
      const title = decodeEntities(head[1]);
      const gdlcode = title.split(":")[0].trim();
      const region = decodeEntities(stripTags(head[2]));
      // Every year gets a <td>; years with no observation render as a bare,
      // class-less <td></td>. Walk ALL cells positionally so a gap never
      // shifts later years onto the wrong column.
      const cells = [...tr.matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/g)];
      const values = cells
        .filter((c) => !/class="region"/.test(c[1]))
        .map((c) => stripTags(c[2]));
      if (!gdlcode) continue;
      rows.push({ gdlcode, region, values });
    }
  }
  return { years, rows, version };
}

/**
 * Harvest every indicator for every country and rebuild the bulk-file CSV.
 * Returns the CSV text (also written to GDL_CACHE).
 */
export async function harvestGdlShdiCsv(
  opts: { iso3?: string[]; verbose?: boolean } = {},
): Promise<string> {
  const isos = opts.iso3 ?? GDL_ISO3;
  const log = (m: string) => { if (opts.verbose !== false) console.log(m); };

  // key = `${gdlcode}|${year}` → row record
  const table = new Map<string, Record<string, string>>();
  const versions = new Set<string>();
  let fetched = 0, failed: string[] = [];

  for (const iso of isos) {
    const [countryName, continent] = COUNTRY_META[iso] ?? [iso, "America"];
    for (const ind of INDICATORS) {
      const url = gdlTableUrl(ind, iso);
      const html = await fetchText(url, { timeoutMs: 90_000, retries: 3 });
      await sleep(250); // be polite to globaldatalab.org
      if (!html) { failed.push(`${iso}/${ind}`); continue; }
      const parsed = parseGdlTable(html);
      if (parsed.version) versions.add(parsed.version);
      if (!parsed.years.length || !parsed.rows.length) { failed.push(`${iso}/${ind}(empty)`); continue; }
      fetched++;
      for (const r of parsed.rows) {
        if (r.values.length !== parsed.years.length) {
          // Column alignment is the one thing that could silently corrupt a
          // series — refuse the row rather than guess which year is missing.
          failed.push(`${iso}/${ind}/${r.gdlcode}(cols ${r.values.length}≠${parsed.years.length})`);
          continue;
        }
        parsed.years.forEach((y, i) => {
          const key = `${r.gdlcode}|${y}`;
          let rec = table.get(key);
          if (!rec) {
            const isNational = /t$/.test(r.gdlcode) && r.region.toLowerCase() === "total";
            rec = {
              isocode3: iso, country: countryName, continent, datasource: "",
              year: String(y), gdlcode: r.gdlcode,
              level: isNational ? "National" : "Subnat",
              region: r.region,
            };
            table.set(key, rec);
          }
          const v = r.values[i];
          if (v && v !== "-" && v !== "—") rec[ind] = v;
        });
      }
    }
    log(`  [gdl] ${iso}: ${[...table.keys()].filter((k) => k.startsWith(iso)).length} region-years`);
  }

  if (versions.size && !versions.has(GDL_VERSION)) {
    throw new Error(
      `[gdl] site now serves SHDI v${[...versions].join("/")} but this module is pinned to v${GDL_VERSION} — ` +
      `update GDL_VERSION/GDL_SOURCE (and the source registry) before baking.`,
    );
  }
  if (fetched < isos.length * INDICATORS.length * 0.9) {
    throw new Error(`[gdl] only ${fetched}/${isos.length * INDICATORS.length} tables fetched — aborting`);
  }
  if (failed.length) console.warn(`[gdl] ${failed.length} misses: ${failed.slice(0, 12).join(", ")}`);

  // Emit in bulk-file order: ISO, then gdlcode, then year. Region-years with no
  // observation at all (e.g. SUR before 2004) are DROPPED, exactly as the
  // official bulk file omits them — an empty cell must never reach a consumer
  // that does `Number(cell)`, since `Number("")` is 0, not NaN.
  const recs = [...table.values()]
    .filter((r) => INDICATORS.some((i) => (r[i] ?? "") !== ""))
    .sort((a, b) =>
    a.isocode3.localeCompare(b.isocode3) ||
    a.gdlcode.localeCompare(b.gdlcode) ||
    Number(a.year) - Number(b.year));

  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [HEADER.join(",")];
  for (const r of recs) lines.push(HEADER.map((h) => esc(r[h] ?? "")).join(","));
  const csv = lines.join("\n") + "\n";

  await fs.mkdir(path.dirname(GDL_CACHE), { recursive: true });
  await fs.writeFile(GDL_CACHE, csv);
  log(`[gdl] harvested SHDI v${GDL_VERSION}: ${recs.length} region-years → ${GDL_CACHE}`);
  return csv;
}

/** Cached-or-harvested SHDI v10.2 CSV, in official bulk-file schema. */
export async function loadGdlShdiCsv(): Promise<string> {
  if (!process.env.GDL_REFRESH) {
    try {
      const buf = await fs.readFile(GDL_CACHE, "utf8");
      if (buf.length > 1_000_000) return buf;
    } catch { /* no cache */ }
  }
  return harvestGdlShdiCsv({});
}

// Allow `bun run scripts/sources/gdl-shdi.ts` to (re)build the cache.
if (import.meta.main) {
  harvestGdlShdiCsv({ verbose: true }).catch((e) => {
    console.error("[gdl] fatal:", e);
    process.exit(1);
  });
}
