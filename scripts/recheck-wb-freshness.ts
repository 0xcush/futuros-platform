#!/usr/bin/env bun
/**
 * recheck-wb-freshness.ts — ask the World Bank what it actually publishes, and
 * record the answer, so a stale year in the ledger reads as either "the source
 * has not updated" or "we are behind" — never as an unexplained old number.
 *
 * Why this exists: `public/data/refresh-meta.json` tracked
 * `last_observation_year` per World Bank indicator with no way to tell the two
 * apart. Twelve of the 48 tracked codes sat at 2020-2023 and the platform had
 * no signal saying which of those were the Bank's own frontier (nothing to
 * fetch) and which were a refresh we owed (something to fetch). This script
 * resolves that live, per indicator:
 *
 *   source_latest_year   newest non-null year the WB API serves for the 25
 *                        Futuros countries, right now (a panel MAXIMUM)
 *   source_latest_by_country   the same probe per ISO3 — the panel maximum hid
 *                        every country-level lag behind whichever single
 *                        economy the Bank had updated
 *   source_countries_within_rule / _lagging
 *                        how many of the 25 the Bank itself serves inside the
 *                        platform's vintage rule (src/lib/vintage.ts), and
 *                        which ones it does not
 *   source_frontier_year newest year the WB serves for ANY economy in a recent
 *                        window (null ⇒ the Bank has published nothing anywhere
 *                        since that window opened)
 *   freshness_status     current | source_not_updated | behind | no_data
 *   freshness_note       one factual sentence, generated from those numbers
 *   source_checked_at    when this check ran
 *
 * It NEVER writes `last_observation_year` upward and never touches
 * `last_refreshed`: that timestamp means "when we last pulled values into
 * parameter-cache", and this script pulls no values. When the Bank has moved
 * ahead of us the row is marked `behind`, which is the cue to re-run
 * scripts/refresh-from-live-apis.ts (that writer owns the cells).
 *
 * Keyless: api.worldbank.org needs no credentials.
 *
 *   bun run scripts/recheck-wb-freshness.ts
 *   bun run scripts/recheck-wb-freshness.ts --only=HD.HCI.HLOS,IP.PAT.RESD
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STALE_AFTER_YEARS } from "../src/lib/vintage";
import { stampLane, type RefreshMetaFile } from "./lib/refresh-meta";

const ROOT = new URL("..", import.meta.url).pathname;
const META = join(ROOT, "public", "data", "refresh-meta.json");
const NOW = new Date();
const NOW_YEAR = NOW.getFullYear();
const CHECKED_AT = NOW.toISOString();

const ISO3 = [
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU",
  "GTM", "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY",
  "SLV", "SUR", "TTO", "URY", "VEN",
];
const WGI_CODES = new Set(["VA.EST", "PV.EST", "GE.EST", "RQ.EST", "CC.EST", "RL.EST"]);
// How far back the "has the Bank published anything anywhere?" probe looks.
const FRONTIER_WINDOW_YEARS = 3;
// A source we match but whose newest observation is older than the platform's
// published-vintage rule is the source's own limit, not our backlog. Derived
// from src/lib/vintage.ts so the ledger and the reader's amber badge cannot
// disagree about what "stale" means.
const SOURCE_STALE_AFTER_YEARS = STALE_AFTER_YEARS + 1;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function wbJson(url: string): Promise<any[] | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (res.ok) {
        const j = await res.json();
        if (Array.isArray(j) && j.length > 1 && Array.isArray(j[1])) return j[1];
      }
    } catch {
      /* transient — retry */
    }
    await sleep(600 * 2 ** attempt);
  }
  return null;
}

function codePath(code: string): { real: string; source: string } {
  return WGI_CODES.has(code)
    ? { real: `GOV_WGI_${code}`, source: "&source=3" }
    : { real: code, source: "" };
}

interface Probe {
  latamLatest: number | null;
  latamCountries: number;
  /** Newest year the Bank serves FOR EACH country, ISO3 → year. */
  latestByCountry: Record<string, number>;
  frontier: number | null;
  frontierEconomies: number;
  ok: boolean;
}

async function probe(code: string): Promise<Probe> {
  const { real, source } = codePath(code);
  const latam = await wbJson(
    `https://api.worldbank.org/v2/country/${ISO3.join(";")}/indicator/${real}` +
      `?format=json&date=2000:${NOW_YEAR}&per_page=3000${source}`,
  );
  // Per country, not just the panel maximum. `latamLatest` alone said
  // "SI.POV.GINI is at 2025" while Guatemala's newest Gini was 2014 — one
  // country at the frontier hid twenty-four that were not.
  // The observations are already in this response; only the aggregation was
  // lossy.
  const byCountry = new Map<string, number>();
  let latamLatest: number | null = null;
  const seen = new Set<string>();
  for (const o of latam ?? []) {
    if (o?.value == null) continue;
    const iso = String(o.countryiso3code ?? "").toUpperCase();
    if (!ISO3.includes(iso)) continue;
    const y = Number(o.date);
    if (!Number.isFinite(y)) continue;
    seen.add(iso);
    const prev = byCountry.get(iso);
    if (prev == null || y > prev) byCountry.set(iso, y);
    if (latamLatest == null || y > latamLatest) latamLatest = y;
  }
  const latestByCountry: Record<string, number> = {};
  for (const iso of ISO3) {
    const y = byCountry.get(iso);
    if (y != null) latestByCountry[iso] = y;
  }
  await sleep(300);
  const from = NOW_YEAR - FRONTIER_WINDOW_YEARS;
  const glob = await wbJson(
    `https://api.worldbank.org/v2/country/all/indicator/${real}` +
      `?format=json&date=${from}:${NOW_YEAR}&per_page=20000${source}`,
  );
  let frontier: number | null = null;
  let frontierEconomies = 0;
  for (const o of glob ?? []) {
    if (o?.value == null) continue;
    const y = Number(o.date);
    if (!Number.isFinite(y)) continue;
    if (frontier == null || y > frontier) {
      frontier = y;
      frontierEconomies = 1;
    } else if (y === frontier) frontierEconomies++;
  }
  return {
    latamLatest,
    latamCountries: seen.size,
    latestByCountry,
    frontier,
    frontierEconomies,
    ok: latam != null && glob != null,
  };
}

/** How many of the 25 the Bank serves within the platform's vintage rule. */
function countriesWithinRule(p: Probe): number {
  return Object.values(p.latestByCountry).filter((y) => NOW_YEAR - y <= STALE_AFTER_YEARS).length;
}

/** The countries the Bank itself has not updated inside the rule, oldest first. */
function laggingCountries(p: Probe): Array<[string, number]> {
  return Object.entries(p.latestByCountry)
    .filter(([, y]) => NOW_YEAR - y > STALE_AFTER_YEARS)
    .sort((a, b) => a[1] - b[1]);
}

function noteFor(code: string, held: number | null, p: Probe, status: string): string {
  const stamp = CHECKED_AT.slice(0, 10);
  if (status === "no_data")
    return `World Bank returns no observation for any of the 25 Futuros countries for ${code} (checked ${stamp}).`;
  // Per-country coverage belongs in every note, including the "current" one:
  // a panel maximum of 2025 with 9 countries stuck before 2024 is not a fresh
  // indicator, and the old wording said it was.
  const lagging = laggingCountries(p);
  const within = countriesWithinRule(p);
  const coverageClause = lagging.length
    ? ` Per country the Bank is inside the ${STALE_AFTER_YEARS}-year rule for ${within} of ${Object.keys(p.latestByCountry).length} ` +
      `(oldest: ${lagging.slice(0, 5).map(([iso, y]) => `${iso} ${y}`).join(", ")}${lagging.length > 5 ? `, +${lagging.length - 5} more` : ""}).`
    : ` Every country the Bank serves for this code is inside the ${STALE_AFTER_YEARS}-year rule.`;
  if (status === "behind")
    return `World Bank now publishes ${p.latamLatest} for these 25 countries; the corpus holds ${held}. Re-run scripts/refresh-from-live-apis.ts to pull the cells forward (checked ${stamp}).${coverageClause}`;
  const frontierClause =
    p.frontier == null
      ? `The Bank has published no observation for any economy dated ${NOW_YEAR - FRONTIER_WINDOW_YEARS} or later.`
      : `Its newest observation for any economy is ${p.frontier} (${p.frontierEconomies} economies).`;
  if (status === "source_not_updated")
    return `Source limit, not a backlog: ${p.latamLatest} is the newest year the World Bank publishes for these 25 countries. ${frontierClause} Checked ${stamp}.${coverageClause}`;
  return `At the source frontier: ${p.latamLatest} is the newest year the World Bank publishes for these 25 countries. Checked ${stamp}.${coverageClause}`;
}

async function main() {
  const only = process.argv
    .find((a) => a.startsWith("--only="))
    ?.split("=")[1]
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const meta = JSON.parse(readFileSync(META, "utf8")) as {
    indicators?: Record<string, Record<string, unknown>>;
    [k: string]: unknown;
  };
  const indicators = meta.indicators ?? {};
  const codes = Object.keys(indicators).filter((c) => !only || only.includes(c));
  if (!codes.length) {
    console.error("[wb-freshness] no matching indicator codes in refresh-meta.json");
    process.exit(1);
  }
  console.log(`[wb-freshness] checking ${codes.length} World Bank indicator(s) against api.worldbank.org`);

  let behind = 0;
  let sourceStale = 0;
  let failed = 0;
  for (const code of codes) {
    const row = indicators[code];
    const held = typeof row.last_observation_year === "number" ? row.last_observation_year : null;
    const p = await probe(code);
    if (!p.ok) {
      failed++;
      console.warn(`[wb-freshness] ${code}: API unreachable after retries — leaving prior values untouched`);
      await sleep(300);
      continue;
    }
    let status: "current" | "source_not_updated" | "behind" | "no_data";
    if (p.latamLatest == null) status = "no_data";
    else if (held != null && p.latamLatest > held) status = "behind";
    else if (NOW_YEAR - p.latamLatest >= SOURCE_STALE_AFTER_YEARS) status = "source_not_updated";
    else status = "current";

    if (status === "behind") behind++;
    if (status === "source_not_updated") sourceStale++;

    row.source_latest_year = p.latamLatest;
    // The panel maximum is one number for 25 countries; this is the same probe
    // resolved per country, which is what a country page actually publishes.
    row.source_latest_by_country = p.latestByCountry;
    row.source_countries_within_rule = countriesWithinRule(p);
    row.source_countries_lagging = laggingCountries(p).map(([iso, y]) => `${iso}:${y}`);
    row.source_frontier_year = p.frontier;
    // Its own stamp: refresh-from-live-apis.ts re-writes source_latest_year on
    // every value pull but never probes the global frontier, so the two facts
    // can legitimately carry different dates.
    row.source_frontier_checked_at = CHECKED_AT;
    row.source_countries_with_data = p.latamCountries;
    row.source_checked_at = CHECKED_AT;
    row.freshness_status = status;
    row.freshness_note = noteFor(code, held, p, status);

    console.log(
      `[wb-freshness] ${code.padEnd(20)} held=${held ?? "—"} source=${p.latamLatest ?? "—"} frontier=${p.frontier ?? "—"} ` +
        `within-rule=${countriesWithinRule(p)}/${Object.keys(p.latestByCountry).length} → ${status}`,
    );
    await sleep(300);
  }

  meta.indicators = indicators;
  meta.wb_freshness_checked_at = CHECKED_AT.slice(0, 10);
  // Frontier probe fetches no values — stamp lanes.derived, do not bump generated_at.
  stampLane(meta as RefreshMetaFile, "derived", "recheck-wb-freshness", CHECKED_AT);
  writeFileSync(META, JSON.stringify(meta, null, 2) + "\n");

  console.log(
    `[wb-freshness] done — ${codes.length - failed} checked, ${behind} behind (need a value re-pull), ` +
      `${sourceStale} at the source's own limit, ${failed} unreachable → ${META}`,
  );
  if (failed > codes.length / 2) {
    console.error("[wb-freshness] more than half the indicators were unreachable — treat this run as inconclusive");
    process.exit(1);
  }
}

main().catch((e) => {
  console.error("[wb-freshness] fatal:", e);
  process.exit(1);
});
