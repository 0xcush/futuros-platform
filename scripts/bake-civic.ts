/**
 * bake-civic.ts — bake the Civic Pulse layer from GDELT Events (CAMEO).
 *
 * Harvests a recent window of coded civic events (gdelt-events.ts), then per country
 * derives: a Goldstein-based cooperation↔conflict climate index, protest + unrest
 * counts, an unrest velocity (z-score spike), the event-type mix, a per-state (ADM1)
 * breakdown, and cited sample events. Writes public/data/civic/<ISO3>.json + a global
 * civic/_index.json (with a "hot" board of the sharpest unrest spikes).
 *
 * Honesty: every figure is DERIVED from GDELT's machine-coded events (method-tagged
 * "machine-coded"); samples cite the source article URL. Coding is imperfect — this
 * is a directional civic signal, not an authoritative protest count.
 *
 *   bun run scripts/bake-civic.ts [--countries=MEX,BRA]
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  harvestCivicEvents, CAMEO_ROOT, UNREST_ROOTS, PROTEST_ROOT,
  type CivicEvent,
} from "./sources/gdelt-events";
import { ADM1_BY_ISO3 } from "../src/data/adm1-units";
import type {
  CivicData, CivicAdm1, CivicCategory, CivicSample, CivicDailyPoint,
  CivicDirection, CivicIndex, CivicIndexEntry,
} from "../src/types/civic";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(path.resolve(__dirname, ".."), "public", "data");

function climateLabel(g: number): CivicData["climate_label"] {
  if (g <= -3) return "conflictivo";
  if (g <= -1) return "tenso";
  if (g < 1) return "mixto";
  if (g < 3) return "estable";
  return "cooperativo";
}

/** Article-weighted mean Goldstein over a set of events. */
function weightedClimate(events: CivicEvent[]): number {
  let sw = 0, s = 0;
  for (const e of events) { s += e.goldstein * e.articles; sw += e.articles; }
  return sw ? +(s / sw).toFixed(2) : 0;
}

/** z-score of recent unrest volume vs trailing baseline. */
function unrestVelocity(series: CivicDailyPoint[]): number {
  const u = series.map((p) => p.unrest);
  if (u.length < 4) return 0;
  const recentN = Math.max(1, Math.min(3, Math.floor(u.length / 3)));
  const recent = u.slice(-recentN);
  const base = u.slice(0, -recentN);
  if (base.length < 2) return 0;
  const mean = base.reduce((a, b) => a + b, 0) / base.length;
  const std = Math.sqrt(base.reduce((a, b) => a + (b - mean) ** 2, 0) / base.length);
  const rm = recent.reduce((a, b) => a + b, 0) / recent.length;
  const z = std > 0 ? (rm - mean) / std : (rm > mean ? 1 : 0);
  return Math.max(-5, Math.min(5, +z.toFixed(2)));
}

function directionOf(v: number): CivicDirection {
  return v >= 1 ? "rising" : v <= -1 ? "falling" : "flat";
}

const MIN_EVENTS_FOR_CLIMATE = 12; // below this, a climate label is noise, not signal

const CCTLD_BY_ISO3: Record<string, string> = {
  ARG: "ar", BLZ: "bz", BOL: "bo", BRA: "br", CHL: "cl", COL: "co", CRI: "cr", CUB: "cu",
  DOM: "do", ECU: "ec", SLV: "sv", GTM: "gt", GUY: "gy", HTI: "ht", HND: "hn", JAM: "jm",
  MEX: "mx", NIC: "ni", PAN: "pa", PRY: "py", PER: "pe", SUR: "sr", TTO: "tt", URY: "uy", VEN: "ve",
};

function bakeCountry(iso3: string, eventsRaw: CivicEvent[], windowDays: number): CivicData {
  const units = ADM1_BY_ISO3[iso3] ?? [];
  const nameByCode = new Map(units.map((u) => [u.code, u.name]));

  // Dedupe by source URL — GDELT codes the same article as multiple events, which
  // otherwise inflates counts and can drive an extreme climate off a single story
  // (e.g. SUR "conflictivo" from 2 copies of one miscoded article).
  const seenUrl = new Set<string>();
  const events = eventsRaw.filter((e) => (e.url && seenUrl.has(e.url) ? false : (seenUrl.add(e.url), true)));

  const total = events.length;
  const climate = weightedClimate(events);
  const coop = events.filter((e) => e.quad === 1 || e.quad === 2).length;
  const conflict = events.filter((e) => e.quad === 3 || e.quad === 4).length;
  const protest = events.filter((e) => e.root === PROTEST_ROOT).length;
  const unrest = events.filter((e) => UNREST_ROOTS.has(e.root)).length;

  // Daily series (events, unrest, mean Goldstein).
  const byDay = new Map<string, { events: number; unrest: number; g: number; gw: number }>();
  for (const e of events) {
    const d = byDay.get(e.day) ?? { events: 0, unrest: 0, g: 0, gw: 0 };
    d.events++;
    if (UNREST_ROOTS.has(e.root)) d.unrest++;
    d.g += e.goldstein * e.articles; d.gw += e.articles;
    byDay.set(e.day, d);
  }
  const series: CivicDailyPoint[] = [...byDay.entries()].sort().map(([date, d]) => ({
    date, events: d.events, unrest: d.unrest, climate: d.gw ? +(d.g / d.gw).toFixed(2) : null,
  }));
  const velocity = unrestVelocity(series);

  // Event-type mix (top roots by event count).
  const rootAgg = new Map<number, { events: number; articles: number }>();
  for (const e of events) {
    const a = rootAgg.get(e.root) ?? { events: 0, articles: 0 };
    a.events++; a.articles += e.articles; rootAgg.set(e.root, a);
  }
  const top_categories: CivicCategory[] = [...rootAgg.entries()]
    .sort((a, b) => b[1].events - a[1].events).slice(0, 6)
    .map(([root, a]) => ({
      root, label_es: CAMEO_ROOT[root]?.es ?? `#${root}`, label_en: CAMEO_ROOT[root]?.en ?? `#${root}`,
      events: a.events, articles: a.articles,
    }));

  // Per-ADM1 breakdown (events geocoded to a state).
  const admAgg = new Map<string, { events: number; protest: number; unrest: number; g: number; gw: number }>();
  for (const e of events) {
    if (!e.adm1 || !nameByCode.has(e.adm1)) continue;
    const a = admAgg.get(e.adm1) ?? { events: 0, protest: 0, unrest: 0, g: 0, gw: 0 };
    a.events++;
    if (e.root === PROTEST_ROOT) a.protest++;
    if (UNREST_ROOTS.has(e.root)) a.unrest++;
    a.g += e.goldstein * e.articles; a.gw += e.articles;
    admAgg.set(e.adm1, a);
  }
  const admTotal = [...admAgg.values()].reduce((s, a) => s + a.events, 0) || 1;
  const adm1: CivicAdm1[] = [...admAgg.entries()]
    .map(([code, a]) => ({
      code, name: nameByCode.get(code) ?? code, events: a.events, protest: a.protest,
      unrest: a.unrest, climate: a.gw ? +(a.g / a.gw).toFixed(2) : 0,
      share: +(a.events / admTotal).toFixed(4),
    }))
    .sort((x, y) => y.events - x.events).slice(0, 24);

  // Cited sample events: highest-salience unrest first, then notable cooperation.
  // Prefer domestic (local-ccTLD) source articles for the cited sample events, so the
  // examples shown aren't foreign coverage GDELT mis-geocoded to this country.
  // Recency breaks ties so the cited strip tracks the current GDELT window tip
  // rather than a high-article event from day −2 of a 3-day bake.
  const cc = CCTLD_BY_ISO3[iso3];
  const isLocal = (url: string) => {
    const d = (url || "").toLowerCase();
    return cc ? (d.includes(`.${cc}/`) || d.includes(`.com.${cc}`) || d.includes(`.co.${cc}`) || d.includes(`.gob.${cc}`) || d.includes(`.gov.${cc}`)) : false;
  };
  const dayMs = (d: string) => {
    const t = Date.parse(d);
    return Number.isFinite(t) ? t : 0;
  };
  const rank = (e: CivicEvent) =>
    (isLocal(e.url) ? 5000 : 0) +
    (UNREST_ROOTS.has(e.root) ? 1000 : 0) +
    Math.min(e.articles, 50) +
    dayMs(e.day) / 86_400_000; // ~1 point per day — recent wins ties
  const sample_events: CivicSample[] = events
    .slice().sort((a, b) => rank(b) - rank(a)).slice(0, 8)
    .map((e) => ({
      url: e.url, day: e.day, category_es: CAMEO_ROOT[e.root]?.es ?? `#${e.root}`,
      category_en: CAMEO_ROOT[e.root]?.en ?? `#${e.root}`, goldstein: e.goldstein, articles: e.articles,
    }));

  return {
    geography_id: iso3,
    generated_at: new Date().toISOString(),
    window_days: windowDays,
    total_events: total,
    climate_index: climate,
    climate_label: climateLabel(climate),
    climate_sufficient: total >= MIN_EVENTS_FOR_CLIMATE,
    coop_share: +(coop / (total || 1)).toFixed(4),
    conflict_share: +(conflict / (total || 1)).toFixed(4),
    protest_events: protest,
    unrest_events: unrest,
    unrest_velocity: velocity,
    unrest_trend: directionOf(velocity),
    series,
    top_categories,
    adm1,
    sample_events,
    source: "GDELT Events (CAMEO)",
    method: "machine-coded",
  };
}

export interface CivicRunResult { countries: number; totalEvents: number }

export async function runCivic(opts: { countries?: string[] | null; windowDays?: number } = {}): Promise<CivicRunResult> {
  const filter = opts.countries && opts.countries.length ? new Set(opts.countries) : null;
  const windowDays = opts.windowDays ?? Math.ceil(Number(process.env.EVENTS_HOURS ?? 72) / 24);

  const harvest = await harvestCivicEvents();
  if (!harvest.events.length) { console.warn("[civic] no events harvested — nothing to write"); return { countries: 0, totalEvents: 0 }; }

  const byCountry = new Map<string, CivicEvent[]>();
  for (const e of harvest.events) {
    if (filter && !filter.has(e.iso3)) continue;
    (byCountry.get(e.iso3) ?? byCountry.set(e.iso3, []).get(e.iso3)!).push(e);
  }

  // Never overwrite a good civic/_index.json with an empty one (a bad --countries
  // filter or a partial harvest would brick the check-catalog gate and the live UI).
  if (!byCountry.size) { console.warn("[civic] filter matched no harvested events — leaving existing bake untouched"); return { countries: 0, totalEvents: 0 }; }

  await fs.mkdir(path.join(OUT, "civic"), { recursive: true });
  const now = new Date().toISOString();
  const keys: CivicIndexEntry[] = [];
  let totalEvents = 0;

  for (const [iso3, events] of [...byCountry.entries()].sort()) {
    const data = bakeCountry(iso3, events, windowDays);
    await fs.writeFile(path.join(OUT, "civic", `${iso3}.json`), JSON.stringify(data, null, 2) + "\n");
    totalEvents += data.total_events;
    keys.push({
      geography_id: iso3, total_events: data.total_events, climate_index: data.climate_index,
      climate_label: data.climate_label, protest_events: data.protest_events,
      unrest_events: data.unrest_events, unrest_velocity: data.unrest_velocity,
    });
    process.stdout.write(`[civic] ${iso3} events=${data.total_events} climate=${data.climate_index}(${data.climate_label}) protest=${data.protest_events} unrest=${data.unrest_events} vel=${data.unrest_velocity} adm1=${data.adm1.length}\n`);
  }

  const index: CivicIndex = {
    generated_at: now,
    window_days: windowDays,
    countries: [...byCountry.keys()].sort(),
    keys,
    hot: keys.slice().sort((a, b) => b.unrest_velocity - a.unrest_velocity || b.unrest_events - a.unrest_events).slice(0, 20),
  };
  await fs.writeFile(path.join(OUT, "civic", "_index.json"), JSON.stringify(index, null, 2) + "\n");

  console.log(`[civic] done — ${byCountry.size} countries, ${totalEvents} events`);
  return { countries: byCountry.size, totalEvents };
}

if (import.meta.main) {
  const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split("=")[1];
  runCivic({ countries: arg("countries") ? arg("countries")!.split(",") : null })
    .catch((e) => { console.error("[civic] failed:", e); process.exit(1); });
}
