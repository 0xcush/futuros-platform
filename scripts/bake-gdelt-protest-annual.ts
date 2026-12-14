#!/usr/bin/env bun
/**
 * bake-gdelt-protest-annual.ts — extend GDELT PercProtest beyond the published
 * 1979–2019 CSV using GDELT 1.0 daily event files (same NumArticles × CAMEO-14
 * / all-events ratio the GDELT blog used).
 *
 * Honesty:
 *   - Recomputes a validation year (default 2019) and prints RMSE vs the
 *     published CSV before writing post-2019 points.
 *   - Does not invent days: missing daily zips are skipped and reported.
 *   - A year with fewer than MIN_DAYS_OK available days is NOT published.
 *   - MERGES requested years into the existing snapshot (keeps prior years
 *     byte-identical). Do not overwrite 2020–2024 when baking 2025 alone.
 *
 * Usage:
 *   bun run scripts/bake-gdelt-protest-annual.ts [--years=2020,2021,2022,2023,2024,2025]
 *   bun run scripts/bake-gdelt-protest-annual.ts --years=2025
 *   bun run scripts/bake-gdelt-protest-annual.ts --validate-only
 *
 * Network: ~365 zips/year from data.gdeltproject.org/events/ (~3–10 MB each).
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ISO3_COUNTRIES, ISO3_TO_FIPS } from "./sources/lib";

const ROOT = path.resolve(import.meta.dir, "..");
/** Filename kept for adapter compatibility; contents now cover 2020+ (incl. 2025). */
const OUT = path.join(ROOT, "scripts/sources/gap/wave-e/data/gdelt-protest-intensity-2020-2024.json");
const PUBLISHED =
  "https://data.gdeltproject.org/blog/2019-global-protest-intensity/1979-2019-GlobalProtestIntensity-ByCountryYear.csv";
const CDN = "http://data.gdeltproject.org/events";
/** Refuse to publish a calendar year with fewer than this many successful daily zips. */
const MIN_DAYS_OK = 330;

const FIPS_TO_ISO3: Record<string, string> = Object.fromEntries(
  Object.entries(ISO3_TO_FIPS).map(([iso, fips]) => [fips, iso]),
);

const CONCURRENCY = Number(process.env.GDELT_BAKE_CONCURRENCY ?? 12);
const yearsArg = process.argv.find((a) => a.startsWith("--years="));
const YEARS = yearsArg
  ? yearsArg.slice("--years=".length).split(",").map((y) => parseInt(y, 10)).filter(Number.isFinite)
  : [2020, 2021, 2022, 2023, 2024];
const VALIDATE_ONLY = process.argv.includes("--validate-only");

interface ExtSnapshot {
  method?: string;
  source_url_pattern?: string;
  published_through?: number;
  years?: number[];
  meta?: Record<string, { daysOk: number; daysMissing: number }>;
  scores?: Record<string, Record<string, number>>;
  retrieved_at?: string;
}

function loadExisting(): ExtSnapshot {
  if (!existsSync(OUT)) return { years: [], meta: {}, scores: {} };
  return JSON.parse(readFileSync(OUT, "utf8")) as ExtSnapshot;
}

function daysInYear(year: number): string[] {
  const out: string[] = [];
  const d = new Date(Date.UTC(year, 0, 1));
  while (d.getUTCFullYear() === year) {
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    out.push(`${y}${m}${day}`);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await fn(items[idx]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

type DayAgg = { protest: Record<string, number>; total: Record<string, number>; ok: boolean; day: string };

async function aggregateDay(yyyymmdd: string): Promise<DayAgg> {
  const protest: Record<string, number> = {};
  const total: Record<string, number> = {};
  const url = `${CDN}/${yyyymmdd}.export.CSV.zip`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!res.ok) return { protest, total, ok: false, day: yyyymmdd };
    const buf = Buffer.from(await res.arrayBuffer());
    // unzip via Bun's native unzip or unzip CLI
    const tmp = path.join(tmpdir(), `gdelt-${yyyymmdd}.zip`);
    writeFileSync(tmp, buf);
    const { execFileSync } = await import("node:child_process");
    let csv: string;
    try {
      csv = execFileSync("unzip", ["-p", tmp], { maxBuffer: 200 * 1024 * 1024, encoding: "utf8" });
    } catch {
      return { protest, total, ok: false, day: yyyymmdd };
    } finally {
      try { await import("node:fs").then((fs) => fs.unlinkSync(tmp)); } catch { /* ignore */ }
    }
    for (const line of csv.split("\n")) {
      if (!line) continue;
      const cols = line.split("\t");
      if (cols.length < 54) continue;
      const fips = cols[51]!;
      const iso = FIPS_TO_ISO3[fips];
      if (!iso) continue;
      const arts = Number(cols[33]);
      const n = Number.isFinite(arts) && arts > 0 ? arts : 1;
      total[iso] = (total[iso] ?? 0) + n;
      const root = (cols[28] ?? "").replace(/^0+/, "") || "0";
      if (root === "14") protest[iso] = (protest[iso] ?? 0) + n;
    }
    return { protest, total, ok: true, day: yyyymmdd };
  } catch {
    return { protest, total, ok: false, day: yyyymmdd };
  }
}

async function aggregateYear(year: number): Promise<{
  perc: Record<string, number>;
  daysOk: number;
  daysMissing: number;
}> {
  const days = daysInYear(year);
  console.log(`[gdelt-bake] ${year} · ${days.length} days · concurrency=${CONCURRENCY}`);
  const aggs = await mapLimit(days, CONCURRENCY, aggregateDay);
  const protest: Record<string, number> = {};
  const total: Record<string, number> = {};
  let daysOk = 0;
  let daysMissing = 0;
  for (const a of aggs) {
    if (!a.ok) {
      daysMissing++;
      continue;
    }
    daysOk++;
    for (const [iso, n] of Object.entries(a.total)) total[iso] = (total[iso] ?? 0) + n;
    for (const [iso, n] of Object.entries(a.protest)) protest[iso] = (protest[iso] ?? 0) + n;
  }
  const perc: Record<string, number> = {};
  for (const iso of ISO3_COUNTRIES) {
    const t = total[iso] ?? 0;
    if (t <= 0) continue;
    perc[iso] = (100 * (protest[iso] ?? 0)) / t;
  }
  console.log(`[gdelt-bake] ${year} done · daysOk=${daysOk} missing=${daysMissing} geos=${Object.keys(perc).length}`);
  return { perc, daysOk, daysMissing };
}

async function loadPublished2019(): Promise<Record<string, number>> {
  const NAME_TO_ISO3: Record<string, string> = {
    Argentina: "ARG", "The Bahamas": "BHS", Barbados: "BRB", Belize: "BLZ", Bolivia: "BOL",
    Brazil: "BRA", Chile: "CHL", Colombia: "COL", "Costa Rica": "CRI", Cuba: "CUB",
    "Dominican Republic": "DOM", Ecuador: "ECU", "El Salvador": "SLV", Guatemala: "GTM",
    Guyana: "GUY", Haiti: "HTI", Honduras: "HND", Jamaica: "JAM", Mexico: "MEX",
    Nicaragua: "NIC", Panama: "PAN", Paraguay: "PRY", Peru: "PER", Suriname: "SUR",
    "Trinidad and Tobago": "TTO", Uruguay: "URY", Venezuela: "VEN",
  };
  const r = await fetch(PUBLISHED, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`published CSV HTTP ${r.status}`);
  const text = await r.text();
  const out: Record<string, number> = {};
  for (const line of text.trim().split(/\r?\n/).slice(1)) {
    const [yearS, name, percS] = line.split(",");
    if (yearS !== "2019") continue;
    const iso = NAME_TO_ISO3[String(name).trim()];
    if (!iso || !(ISO3_COUNTRIES as readonly string[]).includes(iso as never)) continue;
    out[iso] = parseFloat(percS!);
  }
  return out;
}

async function main() {
  // Always print 2019 RMSE before extending (honesty gate).
  console.log("[gdelt-bake] validating 2019 vs published CSV…");
  const published = await loadPublished2019();
  const { perc: perc2019 } = await aggregateYear(2019);
  const deltas: Array<{ iso: string; ours: number; pub: number; abs: number }> = [];
  for (const iso of ISO3_COUNTRIES) {
    if (published[iso] == null || perc2019[iso] == null) continue;
    const abs = Math.abs(perc2019[iso]! - published[iso]!);
    deltas.push({ iso, ours: perc2019[iso]!, pub: published[iso]!, abs });
  }
  deltas.sort((a, b) => b.abs - a.abs);
  const rmse = Math.sqrt(deltas.reduce((s, d) => s + d.abs * d.abs, 0) / Math.max(1, deltas.length));
  console.log(`[gdelt-bake] 2019 validation · n=${deltas.length} RMSE=${rmse.toFixed(4)}`);
  console.log("[gdelt-bake] worst 5:", deltas.slice(0, 5));
  console.log("[gdelt-bake] MEX", deltas.find((d) => d.iso === "MEX"));
  if (VALIDATE_ONLY) return;

  const existing = loadExisting();
  const byCountry: Record<string, Record<string, number>> = {};
  for (const [iso, byYear] of Object.entries(existing.scores ?? {})) {
    byCountry[iso] = { ...byYear };
  }
  const meta: Record<string, { daysOk: number; daysMissing: number }> = {
    ...(existing.meta ?? {}),
  };
  const yearSet = new Set<number>(existing.years ?? []);
  const skipped: Array<{ year: number; daysOk: number; daysMissing: number; reason: string }> = [];

  for (const year of YEARS) {
    if (year === 2019) continue; // validation only
    const { perc, daysOk, daysMissing } = await aggregateYear(year);
    console.log(
      `[gdelt-bake] ${year} days used: daysOk=${daysOk} daysMissing=${daysMissing} (min=${MIN_DAYS_OK})`,
    );
    if (daysOk < MIN_DAYS_OK) {
      skipped.push({
        year,
        daysOk,
        daysMissing,
        reason: `only ${daysOk}/${daysOk + daysMissing} daily zips available (< ${MIN_DAYS_OK}) — not publishing`,
      });
      console.warn(`[gdelt-bake] SKIP publish ${year}: ${skipped[skipped.length - 1]!.reason}`);
      continue;
    }
    meta[String(year)] = { daysOk, daysMissing };
    yearSet.add(year);
    for (const [iso, v] of Object.entries(perc)) {
      (byCountry[iso] ??= {})[String(year)] = Math.round(v * 1e6) / 1e6;
    }
  }

  const years = [...yearSet].sort((a, b) => a - b);
  mkdirSync(path.dirname(OUT), { recursive: true });
  const payload = {
    method:
      existing.method ??
      "GDELT 1.0 daily export.CSV.zip · PercProtest = 100 × NumArticles(EventRootCode=14) / NumArticles(all) by ActionGeo_CountryCode (FIPS→ISO3). Same formula as data.gdeltproject.org/blog/2019-global-protest-intensity/.",
    source_url_pattern: existing.source_url_pattern ?? `${CDN}/YYYYMMDD.export.CSV.zip`,
    published_through: existing.published_through ?? 2019,
    years,
    meta,
    scores: byCountry,
    retrieved_at: new Date().toISOString().slice(0, 10),
    ...(skipped.length ? { skipped_years: skipped } : {}),
  };
  writeFileSync(OUT, JSON.stringify(payload, null, 2) + "\n");
  console.log(
    `[gdelt-bake] wrote ${OUT} · geos=${Object.keys(byCountry).length} · years=${years.join(",")} · skipped=${skipped.map((s) => s.year).join(",") || "none"}`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
