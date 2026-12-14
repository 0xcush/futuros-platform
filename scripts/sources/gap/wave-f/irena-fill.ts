/**
 * IRENA — generation and renewable-share fill.
 *
 * The 2026 H2 release retired `Country_ELECCAP_*` and `Country_ELECGEN_*`.
 * Both capacity (adapters.ts) and generation live on `Country_ELECSTAT_*`,
 * split by Data Type (0 = GWh, 1 = MW). This module ships renewable
 * generation (Technology 1, Data Type 0, Grid 0 = All) and the official RE
 * share of generation / capacity from `RE-SHARE_*`.
 *
 * Access (keyless, listing re-checked 2026-09-30):
 *   https://pxweb.irena.org/api/v1/en/IRENASTAT/Power%20Capacity%20and%20Generation
 *   → Country_ELECSTAT_2026_H2_*, RE-SHARE_2026_H2_* (ids rotate each release).
 *
 * Citations point at the stable IRENASTAT landing. A table id in the URL
 * 404s on the next release.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, toSeries, BROWSER_UA,
} from "../../lib";

const BRANCH =
  "https://pxweb.irena.org/api/v1/en/IRENASTAT/Power%20Capacity%20and%20Generation";

const OURS = new Set<string>(ISO3_COUNTRIES as readonly string[]);

interface PxVar {
  code?: string;
  values?: string[];
  valueTexts?: string[];
}

interface PxListing { id?: string; text?: string }

function tableUrl(tableId: string): string {
  return `${BRANCH}/${encodeURIComponent(tableId)}`;
}

function yearMap(meta: { variables?: PxVar[] }): Map<string, number> {
  const yearVar = meta.variables?.find((v) => v.code === "Year");
  const map = new Map<string, number>();
  if (Array.isArray(yearVar?.values) && Array.isArray(yearVar?.valueTexts)) {
    yearVar.values.forEach((code, i) => {
      const lit = parseInt(yearVar.valueTexts![i], 10);
      if (Number.isFinite(lit)) map.set(String(code), lit);
    });
  }
  return map;
}

async function pxwebQuery(
  tableId: string,
  query: Array<{ code: string; selection: { filter: string; values: string[] } }>,
): Promise<{ cols: Array<{ code?: string; type?: string }>; data: Array<{ key?: string[]; values?: string[] }> } | null> {
  const url = tableUrl(tableId);
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": BROWSER_UA },
      body: JSON.stringify({ query, response: { format: "json" } }),
    });
    if (!r.ok) {
      console.warn(`  [irena-fill] POST ${tableId}: HTTP ${r.status}`);
      return null;
    }
    const res = await r.json();
    const cols = res?.columns;
    const data = res?.data;
    if (!Array.isArray(cols) || !Array.isArray(data)) return null;
    return { cols, data };
  } catch (e) {
    console.warn(`  [irena-fill] query failed: ${(e as Error).message}`);
    return null;
  }
}

function collectSeries(
  cols: Array<{ code?: string; type?: string }>,
  data: Array<{ key?: string[]; values?: string[] }>,
  years: Map<string, number>,
  countryCode: string,
): Map<string, SeriesPoint[]> {
  const dimCodes = cols.filter((c) => c.type !== "c").map((c) => c.code ?? "");
  const ci = dimCodes.indexOf(countryCode);
  const yi = dimCodes.indexOf("Year");
  if (ci < 0 || yi < 0) return new Map();
  const agg = new Map<string, Map<number, number>>();
  for (const row of data) {
    const key = row?.key;
    const vals = row?.values;
    if (!Array.isArray(key) || !Array.isArray(vals)) continue;
    const iso = String(key[ci] ?? "").toUpperCase();
    if (!OURS.has(iso)) continue;
    const yr = years.get(String(key[yi]));
    if (!yr) continue;
    const raw = vals[0];
    if (raw == null || raw === ".." || raw === "-" || raw === "") continue;
    const v = Number(raw);
    if (!Number.isFinite(v)) continue;
    const ym = agg.get(iso) ?? new Map<number, number>();
    ym.set(yr, v);
    agg.set(iso, ym);
  }
  const byCountry = new Map<string, SeriesPoint[]>();
  for (const [iso, ym] of agg) {
    const s = toSeries([...ym.entries()].map(([year, value]) => ({ year, value })));
    if (s.length >= 2) byCountry.set(iso, s);
  }
  return byCountry;
}

export const adapterIrenaFill: Adapter = {
  name: "IRENA generation and RE share",
  run: async () => {
    const listing = await fetchJson<PxListing[]>(BRANCH, { timeoutMs: 30_000 });
    if (!Array.isArray(listing)) return [];

    // 2026 H2 merged generation and capacity into Country_ELECSTAT. Technology
    // "0" is now Total Non-Renewable and Grid "2" is Off-grid; the national
    // renewable total is Technology "1", Data Type "0" (GWh), Grid "0" (All).
    const elecgen = listing.find((t) => typeof t?.id === "string" && t.id.startsWith("Country_ELECSTAT"));
    const reshare = listing.find((t) => typeof t?.id === "string" && t.id.startsWith("RE-SHARE"));
    const out: IndicatorData[] = [];
    const geos = [...(ISO3_COUNTRIES as readonly string[])];

    if (elecgen?.id) {
      const meta = await fetchJson<{ variables?: PxVar[] }>(tableUrl(elecgen.id), { timeoutMs: 30_000 });
      const years = yearMap(meta ?? {});
      const res = await pxwebQuery(elecgen.id, [
        { code: "Country/area", selection: { filter: "item", values: geos } },
        { code: "Technology", selection: { filter: "item", values: ["1"] } },
        { code: "Data Type", selection: { filter: "item", values: ["0"] } },
        { code: "Grid connection", selection: { filter: "item", values: ["0"] } },
        { code: "Year", selection: { filter: "all", values: ["*"] } },
      ]);
      if (res) {
        const byCountry = collectSeries(res.cols, res.data, years, "Country/area");
        if (byCountry.size >= 8) {
          const spec: IndicatorSpec = {
            id: "irena_re_generation_gwh",
            label_es: "Generación eléctrica renovable",
            label_en: "Renewable electricity generation",
            unit: "GWh",
            good_direction: "up",
            pillars: ["medio-ambiente-clima", "infraestructura"],
            source_key: "IRENA",
            source_name: "IRENA · Renewable Energy Statistics",
            citation_prefix: "irena-re-generation",
            source_url: () => "https://pxweb.irena.org/pxweb/en/IRENASTAT/",
          };
          out.push({ spec, byCountry });
        } else {
          console.warn(`  [irena-fill] generation: only ${byCountry.size} countries — skipped`);
        }
      }
    }

    if (reshare?.id) {
      const meta = await fetchJson<{ variables?: PxVar[] }>(tableUrl(reshare.id), { timeoutMs: 30_000 });
      const years = yearMap(meta ?? {});
      const picks: Array<{ indicator: string; id: string; es: string; en: string; prefix: string }> = [
        {
          indicator: "0", id: "irena_re_share_generation_pct",
          es: "Participación renovable en la generación eléctrica (IRENA)",
          en: "Renewable share of electricity generation (IRENA)",
          prefix: "irena-re-share-gen",
        },
        {
          indicator: "1", id: "irena_re_share_capacity_pct",
          es: "Participación renovable en la capacidad eléctrica (IRENA)",
          en: "Renewable share of electricity capacity (IRENA)",
          prefix: "irena-re-share-cap",
        },
      ];
      for (const pick of picks) {
        const res = await pxwebQuery(reshare.id, [
          { code: "Region/country/area", selection: { filter: "item", values: geos } },
          { code: "Indicator", selection: { filter: "item", values: [pick.indicator] } },
          { code: "Year", selection: { filter: "all", values: ["*"] } },
        ]);
        if (!res) continue;
        const byCountry = collectSeries(res.cols, res.data, years, "Region/country/area");
        if (byCountry.size < 8) {
          console.warn(`  [irena-fill] ${pick.id}: only ${byCountry.size} countries — skipped`);
          continue;
        }
        const spec: IndicatorSpec = {
          id: pick.id,
          label_es: pick.es,
          label_en: pick.en,
          unit: "%",
          good_direction: "up",
          pillars: ["medio-ambiente-clima", "infraestructura"],
          source_key: "IRENA",
          source_name: "IRENA · Renewable Energy Statistics",
          citation_prefix: pick.prefix,
          source_url: () => "https://pxweb.irena.org/pxweb/en/IRENASTAT/",
        };
        out.push({ spec, byCountry });
      }
    }

    return out;
  },
};
