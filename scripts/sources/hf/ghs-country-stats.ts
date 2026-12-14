/**
 * JRC GHSL GHS-COUNTRY-STATS — built-up surface (km²), 1975–2030 epochs.
 *
 * Keyless ZIP (~1.5 MB). Licence is CC BY 4.0 in copyright.txt beside the data.
 * Sheet BU_S_km2_L1 has three DEGURBA rows per ISO3 (UC, UCL, RUR) — sum them
 * for total built-up. Never invent a TOT row. Never commit the ZIP/XLSX.
 *
 * https://ghsl.jrc.ec.europa.eu/ghs_countryS.php
 */
import { unlink } from "node:fs/promises";
import { ISO3_COUNTRIES } from "../lib";
import { downloadTemp, unzipMemberToTemp, xlsxSheet, xlsxSheetNames, zipList } from "../xlsx";
import { type HfAdapter, type HfAdapterResult, type HfObservation, periodToTs } from "./types";

export const GHS_ZIP_URL =
  "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_COUNTRY_STATS_MT_GLOBE_R2024A/V1-0/GHS_COUNTRY_STATS_MT_GLOBE_R2024A.zip";
export const GHS_COPYRIGHT_URL =
  "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_COUNTRY_STATS_MT_GLOBE_R2024A/copyright.txt";
export const GHS_SHEET = "BU_S_km2_L1";
export const GHS_DEGURBA = ["UC", "UCL", "RUR"] as const;

const ATLAS = new Set<string>(ISO3_COUNTRIES as readonly string[]);
const DEGURBA = new Set<string>(GHS_DEGURBA);
const VERSION = "ghs-r2024a-v1-0";

function roundKm2(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

/** Sum UC+UCL+RUR built-up km² per Atlas ISO3 × epoch year. Dead/empty grid → []. */
export function parseGhsBuiltUpGrid(
  grid: string[][],
  sourceUrl: string,
  availableTs: string,
): HfObservation[] {
  if (!grid.length) return [];
  const header = grid[0] ?? [];
  const isoCol = header.findIndex((h) => (h || "").trim() === "GADM_ISO");
  const degCol = header.findIndex((h) => (h || "").trim() === "DEGURBA_L1");
  if (isoCol < 0 || degCol < 0) return [];
  const yearCols: Array<{ year: string; col: number }> = [];
  for (let c = 0; c < header.length; c++) {
    if (/^(19|20)\d{2}$/.test((header[c] || "").trim())) {
      yearCols.push({ year: header[c].trim(), col: c });
    }
  }
  if (!yearCols.length) return [];

  const sums = new Map<string, number>();
  for (const row of grid.slice(1)) {
    const iso = (row[isoCol] || "").trim().toUpperCase();
    if (!ATLAS.has(iso)) continue;
    const deg = (row[degCol] || "").trim().toUpperCase();
    if (!DEGURBA.has(deg)) continue;
    for (const { year, col } of yearCols) {
      const v = Number(row[col]);
      if (!Number.isFinite(v)) continue;
      const k = `${iso}|${year}`;
      sums.set(k, (sums.get(k) ?? 0) + v);
    }
  }

  const out: HfObservation[] = [];
  for (const [k, km2] of sums) {
    const [iso3, period] = k.split("|");
    out.push({
      iso3,
      period,
      observation_ts: periodToTs(period),
      available_ts: availableTs,
      source: "GHS_COUNTRY_STATS",
      version: VERSION,
      source_url: sourceUrl,
      built_up_km2: roundKm2(km2),
    });
  }
  return out.sort((a, b) => a.iso3.localeCompare(b.iso3) || a.period.localeCompare(b.period));
}

export const adapterGhsCountryStats: HfAdapter = {
  name: "JRC GHS-COUNTRY-STATS",
  source: "GHS_COUNTRY_STATS",
  run: async (): Promise<HfAdapterResult> => {
    const zipPath = await downloadTemp(GHS_ZIP_URL, "zip");
    if (!zipPath) {
      console.warn("  [ghs] ZIP dead/empty — skipped");
      return { source: "GHS_COUNTRY_STATS", observations: [], coverage_iso3: [] };
    }
    let xlsxPath: string | null = null;
    try {
      const members = zipList(zipPath);
      const xlsxName = members.find((m) => /\.xlsx$/i.test(m) && /COUNTRY.?STATS/i.test(m));
      if (!xlsxName) {
        console.warn("  [ghs] no COUNTRY-STATS xlsx in ZIP — skipped");
        return { source: "GHS_COUNTRY_STATS", observations: [], coverage_iso3: [] };
      }
      xlsxPath = unzipMemberToTemp(zipPath, xlsxName, "xlsx");
      if (!xlsxPath) {
        console.warn("  [ghs] xlsx extract failed — skipped");
        return { source: "GHS_COUNTRY_STATS", observations: [], coverage_iso3: [] };
      }
      const names = xlsxSheetNames(xlsxPath);
      if (!names.includes(GHS_SHEET)) {
        console.warn(`  [ghs] sheet ${GHS_SHEET} missing — skipped`);
        return { source: "GHS_COUNTRY_STATS", observations: [], coverage_iso3: [] };
      }
      const grid = xlsxSheet(xlsxPath, GHS_SHEET);
      const availableTs = new Date().toISOString();
      const observations = parseGhsBuiltUpGrid(grid, GHS_ZIP_URL, availableTs);
      const coverage = [...new Set(observations.map((o) => o.iso3))].sort();
      console.log(`  [ghs] ${observations.length} epoch-cells across ${coverage.length} ISO3 (ZIP discarded)`);
      return { source: "GHS_COUNTRY_STATS", observations, coverage_iso3: coverage };
    } finally {
      await unlink(zipPath).catch(() => undefined);
      if (xlsxPath) await unlink(xlsxPath).catch(() => undefined);
    }
  },
};
