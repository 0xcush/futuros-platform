/**
 * PeeringDB → infraestructura (Internet exchange & colocation density)
 * Live JSON, no key. PeeringDB has no historical API, but every facility/IXP
 * record carries a `created` date — so we build an honest cumulative-count
 * series (infrastructure established by year), which is exactly the growth
 * signal we want for the connectivity pillar.
 */

import {
  type Adapter, type IndicatorData, type SeriesPoint,
  ISO3_COUNTRIES, ISO3_TO_ISO2,
  fetchJson, sleep,
} from "../lib";

const THIS_YEAR = new Date().getFullYear();

/** Cumulative count of facilities/IXPs established by year (PeeringDB created dates). */
export function cumulativeCountByYear(createdDates: string[]): SeriesPoint[] {
  const years = createdDates
    .map((d) => new Date(d).getFullYear())
    .filter((y) => Number.isFinite(y) && y >= 1995 && y <= THIS_YEAR);
  if (years.length < 2) return [];
  const minY = Math.min(...years);
  const maxY = Math.max(...years);
  if (minY === maxY) return [];
  const pts: SeriesPoint[] = [];
  for (let y = minY; y <= maxY; y++) {
    pts.push({ year: y, value: years.filter((yy) => yy <= y).length });
  }
  return pts;
}

export const adapterPeeringDB: Adapter = {
  name: "PeeringDB",
  run: async () => {
    const ixs = new Map<string, SeriesPoint[]>();
    const facs = new Map<string, SeriesPoint[]>();
    // PeeringDB rate-limits anonymous bursts hard (429). Serialize with a gap.
    for (const iso3 of ISO3_COUNTRIES) {
      const iso2 = ISO3_TO_ISO2[iso3];
      if (!iso2) continue;
      const ixJson = await fetchJson<{ data?: Array<{ created?: string }> }>(
        `https://www.peeringdb.com/api/ix?country=${iso2}`,
      );
      const ixSeries = cumulativeCountByYear((ixJson?.data ?? []).map((d) => String(d.created ?? "")));
      if (ixSeries.length >= 2) ixs.set(iso3, ixSeries);
      await sleep(500);
      const facJson = await fetchJson<{ data?: Array<{ created?: string }> }>(
        `https://www.peeringdb.com/api/fac?country=${iso2}`,
      );
      const facSeries = cumulativeCountByYear((facJson?.data ?? []).map((d) => String(d.created ?? "")));
      if (facSeries.length >= 2) facs.set(iso3, facSeries);
      await sleep(500);
    }
    const out: IndicatorData[] = [];
    if (ixs.size >= 8) {
      out.push({
        spec: {
          id: "peeringdb_ixps", label_es: "Puntos de intercambio de Internet (acum.)",
          label_en: "Internet exchange points (cumulative)", unit: "IXP", good_direction: "up",
          pillars: ["infraestructura"], source_key: "PEERINGDB",
          source_name: "PeeringDB", citation_prefix: "peeringdb-ixps",
          source_url: (iso3) => `https://www.peeringdb.com/api/ix?country=${ISO3_TO_ISO2[iso3] ?? ""}`,
        },
        byCountry: ixs,
      });
    }
    if (facs.size >= 8) {
      out.push({
        spec: {
          id: "peeringdb_facilities", label_es: "Centros de interconexión (data centers, acum.)",
          label_en: "Interconnection facilities (cumulative)", unit: "instalaciones", good_direction: "up",
          pillars: ["infraestructura"], source_key: "PEERINGDB",
          source_name: "PeeringDB", citation_prefix: "peeringdb-facilities",
          source_url: (iso3) => `https://www.peeringdb.com/api/fac?country=${ISO3_TO_ISO2[iso3] ?? ""}`,
        },
        byCountry: facs,
      });
    }
    return out;
  },
};
