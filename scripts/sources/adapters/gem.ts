/**
 * Global Energy Monitor — fossil power fleet by commissioning year (CC-BY)
 * Cumulative operating capacity (MW) of the currently-operating coal + oil/gas
 * fleet, indexed by commissioning year. Capacity is a fossil-buildout signal;
 * note it does not reconstruct already-retired capacity (current-fleet vintage).
 */

import {
  type Adapter, type IndicatorData, type SeriesPoint,
  ISO3_COUNTRIES,
  fetchJson, mapLimit,
} from "../lib";

const THIS_YEAR = new Date().getFullYear();

const GEM_BASE = "https://api.globalenergymonitor.org/assets";
const GEM_NAME: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belize", BOL: "Bolivia", BRA: "Brazil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "Dominican Republic",
  ECU: "Ecuador", SLV: "El Salvador", GTM: "Guatemala", GUY: "Guyana", HTI: "Haiti",
  HND: "Honduras", JAM: "Jamaica", MEX: "Mexico", NIC: "Nicaragua", PAN: "Panama",
  PRY: "Paraguay", PER: "Peru", SUR: "Suriname", TTO: "Trinidad and Tobago",
  URY: "Uruguay", VEN: "Venezuela",
};

async function gemAssetIds(name: string, type: string): Promise<string[]> {
  const ids: string[] = [];
  for (let offset = 0; offset < 4000; offset += 200) {
    let j: any;
    try { j = await fetchJson<any>(`${GEM_BASE}?country=${encodeURIComponent(name)}&asset_type=${type}&operating_status=operating&limit=200&offset=${offset}`, { timeoutMs: 60_000 }); }
    catch { break; }
    const arr = Array.isArray(j) ? j : (j?.results ?? j?.data ?? j?.assets ?? []);
    if (!arr.length) break;
    for (const a of arr) { const id = a?.asset_id ?? a?.id; if (id != null) ids.push(String(id)); }
    if (arr.length < 200) break;
  }
  return ids;
}

async function gemDetail(id: string): Promise<{ year: number; mw: number } | null> {
  let j: any;
  try { j = await fetchJson<any>(`${GEM_BASE}/${id}`, { timeoutMs: 45_000 }); } catch { return null; }
  const cf = j?.coal_plant_fields ?? j?.oil_gas_plant_fields ?? {};
  const year = Math.floor(Number(cf?.start_year));
  const mw = Number(j?.capacity_megawatts ?? cf?.capacity_megawatts ?? j?.capacity_value);
  if (!Number.isFinite(year) || year < 1900 || year > THIS_YEAR || !Number.isFinite(mw) || mw <= 0) return null;
  return { year, mw };
}

/** Cumulative MW capacity by commission year (Global Energy Monitor plants). */
export function cumulativeMwByYear(adds: Array<{ year: number; mw: number }>): SeriesPoint[] {
  if (!adds.length) return [];
  const byYear = new Map<number, number>();
  for (const a of adds) byYear.set(a.year, (byYear.get(a.year) ?? 0) + a.mw);
  const first = Math.max(2000, Math.min(...byYear.keys()));
  const pts: SeriesPoint[] = [];
  let cum = 0;
  // seed with pre-2000 capacity
  for (const [y, mw] of byYear) if (y < first) cum += mw;
  for (let y = first; y <= THIS_YEAR; y++) { cum += byYear.get(y) ?? 0; pts.push({ year: y, value: Math.round(cum) }); }
  return pts;
}

export const adapterGEM: Adapter = {
  name: "Global Energy Monitor",
  run: async () => {
    const coal = new Map<string, SeriesPoint[]>();
    const fossil = new Map<string, SeriesPoint[]>();
    for (const iso of ISO3_COUNTRIES as readonly string[]) {
      const name = GEM_NAME[iso]; if (!name) continue;
      const coalIds = await gemAssetIds(name, "coal-plant");
      const gasIds = await gemAssetIds(name, "oil-gas-plant");
      if (!coalIds.length && !gasIds.length) continue;
      const coalDet = (await mapLimit(coalIds, 8, gemDetail)).filter(Boolean) as Array<{ year: number; mw: number }>;
      const gasDet = (await mapLimit(gasIds, 8, gemDetail)).filter(Boolean) as Array<{ year: number; mw: number }>;
      const cSeries = cumulativeMwByYear(coalDet);
      const fSeries = cumulativeMwByYear([...coalDet, ...gasDet]);
      if (cSeries.length >= 2) coal.set(iso, cSeries);
      if (fSeries.length >= 2) fossil.set(iso, fSeries);
    }
    const out: IndicatorData[] = [];
    const link = () => "https://globalenergymonitor.org/projects/global-integrated-power-tracker/";
    if (fossil.size >= 8) out.push({
      spec: { id: "gem_fossil_capacity_mw", label_es: "Capacidad de generación fósil (acumulada)", label_en: "Operating fossil power capacity (cumulative)", unit: "MW", good_direction: "down", pillars: ["medio-ambiente-clima"], source_key: "GEM", source_name: "Global Energy Monitor", citation_prefix: "gem-fossil", source_url: link },
      byCountry: fossil,
    });
    if (coal.size >= 8) out.push({
      spec: { id: "gem_coal_capacity_mw", label_es: "Capacidad de generación a carbón (acumulada)", label_en: "Operating coal power capacity (cumulative)", unit: "MW", good_direction: "down", pillars: ["medio-ambiente-clima"], source_key: "GEM", source_name: "Global Energy Monitor", citation_prefix: "gem-coal", source_url: link },
      byCountry: coal,
    });
    return out;
  },
};
