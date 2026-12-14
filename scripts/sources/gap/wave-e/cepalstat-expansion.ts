/**
 * CEPALSTAT expansion — high-value LAC-native indicators not yet in the
 * CELADE/OIG slice wired by `adapterCEPALSTAT` in adapters.ts.
 *
 * Verified live 2026-08-24 against api-cepalstat.cepal.org (keyless JSON):
 *   2780 Número de femicidios/feminicidios — 490 rows, 36 geos
 *   2187 Maternidad en adolescentes 15–19 — 296 rows, 22 geos
 *       (probed 2026-09-11: observed years stop at 2012 — source-frozen)
 *   2470 Tasa de participación en la fuerza de trabajo (sexo) — 1191 rows, 26 geos
 *   4143 Tasa de ocupación carcelaria — 442 rows, 32 geos
 *   2085 Población 15–19 con primaria completa — 3015 rows, 18 geos
 *
 * 3763 (NCD mortality) probed live but skipped: no total/nacional member across
 * its disease/sex dims, so collapsing would mix disaggregations.
 *
 * Same dimension-collapse contract as the core CEPALSTAT adapter (total/nacional
 * members; optional dimPick). Floor stays at 15 Futuros geos. Source key ECLAC
 * already lives in source-registry — no new registry module required.
 *
 * Deliberate omissions: 2203 GDP current USD (World Bank duplicate), 3289 Gini
 * (already in corpus as cepal_gini), 3763 NCD mortality (unresolvable dims).
 */
import {
  ISO3_COUNTRIES,
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
  fetchJson,
  sleep,
  toSeries,
} from "../../lib";

const CEPALSTAT_API = "https://api-cepalstat.cepal.org/cepalstat/api/v1";
const CEPAL_YEAR_FLOOR = 1990;
const THIS_YEAR = new Date().getUTCFullYear();
const OUR = new Set(ISO3_COUNTRIES as readonly string[]);
const CEPAL_TOTAL_MEMBER = /^(ambos sexos|total|todas las edades|nacional|país)$/i;

const INDICATORS: Array<{
  cepalId: number;
  spec: Omit<IndicatorSpec, "source_url">;
  dimPick?: Record<string, string>;
}> = [
  {
    cepalId: 2780,
    spec: {
      id: "cepal_femicide_count",
      label_es: "Número de femicidios o feminicidios",
      label_en: "Number of femicides",
      unit: "casos",
      good_direction: "down",
      pillars: ["cohesion-social-inclusion", "seguridad"],
      source_key: "ECLAC",
      source_name: "CEPALSTAT · Observatorio de Igualdad de Género (OIG)",
      citation_prefix: "cepal-femicidio-n",
    },
  },
  {
    // Probed 2026-09-11: API returns 296 rows; observed years stop at 2012
    // (COL max 2004, MEX max 2010). Source-frozen — re-ingest will not freshen
    // past 2012 until CEPALSTAT publishes newer census/survey vintages.
    cepalId: 2187,
    spec: {
      id: "cepal_adolescent_maternity",
      label_es: "Maternidad en adolescentes (15–19 años)",
      label_en: "Adolescent maternity (women 15–19)",
      unit: "%",
      good_direction: "down",
      pillars: ["salud", "cohesion-social-inclusion"],
      source_key: "ECLAC",
      source_name: "CEPALSTAT · indicadores de género",
      citation_prefix: "cepal-mat-adol",
    },
  },
  {
    cepalId: 2470,
    spec: {
      id: "cepal_lfpr_total",
      label_es: "Tasa de participación en la fuerza de trabajo",
      label_en: "Labour force participation rate",
      unit: "%",
      good_direction: "up",
      pillars: ["trabajo-economia", "cohesion-social-inclusion"],
      source_key: "ECLAC",
      source_name: "CEPALSTAT · encuestas de hogares",
      citation_prefix: "cepal-lfpr",
    },
  },
  {
    cepalId: 4143,
    spec: {
      id: "cepal_prison_occupancy",
      label_es: "Tasa de ocupación carcelaria (capacidad oficial)",
      label_en: "Prison occupancy rate (official capacity)",
      unit: "% de capacidad",
      good_direction: "down",
      pillars: ["seguridad", "gobernanza-democratica"],
      source_key: "ECLAC",
      source_name: "CEPALSTAT · seguridad ciudadana",
      citation_prefix: "cepal-carcel",
    },
  },
  {
    cepalId: 2085,
    spec: {
      id: "cepal_primary_complete_1519",
      label_es: "Población 15–19 con educación primaria completa",
      label_en: "Population 15–19 with completed primary education",
      unit: "%",
      good_direction: "up",
      pillars: ["educacion", "cohesion-social-inclusion"],
      source_key: "ECLAC",
      source_name: "CEPALSTAT · encuestas de hogares",
      citation_prefix: "cepal-prim-1519",
    },
  },
];

export const adapterCepalstatExpansion: Adapter = {
  name: "CEPALSTAT expansion (OIG + social)",
  run: async () => {
    const out: IndicatorData[] = [];
    for (const { cepalId, spec, dimPick } of INDICATORS) {
      const dims = await fetchJson<{ body: { dimensions: any[] } }>(
        `${CEPALSTAT_API}/indicator/${cepalId}/dimensions?lang=es`,
        { timeoutMs: 45_000 },
      );
      if (!dims?.body?.dimensions?.length) {
        console.warn(`  [CEPAL+] ${cepalId}: no dimensions · skipped`);
        continue;
      }
      let yearDimId: number | null = null;
      const yearById = new Map<number, number>();
      const totalFilters: Array<{ key: string; memberId: number }> = [];
      let unsafe = false;
      for (const dim of dims.body.dimensions) {
        const name = String(dim.name ?? "");
        if (/^años/i.test(name)) {
          yearDimId = Number(dim.id);
          for (const m of dim.members ?? []) {
            const y = parseInt(String(m.name), 10);
            if (Number.isFinite(y)) yearById.set(Number(m.id), y);
          }
        } else if (/^país/i.test(name)) {
          // country from row iso3
        } else {
          const pickName = dimPick
            ? Object.entries(dimPick).find(([dimSub]) =>
              name.toLowerCase().includes(dimSub.toLowerCase()))?.[1]
            : undefined;
          const member = pickName
            ? (dim.members ?? []).find((m: any) => String(m.name ?? "").trim() === pickName)
            : (dim.members ?? []).find((m: any) =>
              CEPAL_TOTAL_MEMBER.test(String(m.name ?? "").trim()));
          if (!member) {
            unsafe = true;
            break;
          }
          totalFilters.push({ key: `dim_${dim.id}`, memberId: Number(member.id) });
        }
      }
      if (unsafe || yearDimId == null || !yearById.size) {
        console.warn(`  [CEPAL+] ${cepalId}: unresolvable dimensions · skipped`);
        continue;
      }

      const data = await fetchJson<{ body: { data: any[] } }>(
        `${CEPALSTAT_API}/indicator/${cepalId}/data?lang=es&format=json`,
        { timeoutMs: 90_000 },
      );
      const rows = data?.body?.data;
      if (!rows?.length) {
        console.warn(`  [CEPAL+] ${cepalId}: no data rows · skipped`);
        continue;
      }
      const yearKey = `dim_${yearDimId}`;
      const byCountryRaw = new Map<string, Array<{ year: number; value: number | null }>>();
      for (const r of rows) {
        const iso = String(r.iso3 ?? "").toUpperCase();
        if (!OUR.has(iso)) continue;
        if (totalFilters.some((t) => Number(r[t.key]) !== t.memberId)) continue;
        const year = yearById.get(Number(r[yearKey]));
        if (year == null || year < CEPAL_YEAR_FLOOR || year > THIS_YEAR) continue;
        const v = Number(r.value);
        if (!Number.isFinite(v)) continue;
        const arr = byCountryRaw.get(iso) ?? [];
        arr.push({ year, value: v });
        byCountryRaw.set(iso, arr);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, arr] of byCountryRaw) {
        const s = toSeries(arr);
        if (s.length >= 2) byCountry.set(iso, s);
      }
      if (byCountry.size >= 15) {
        out.push({
          spec: {
            ...spec,
            source_url: () =>
              `https://statistics.cepal.org/portal/cepalstat/dashboard.html?indicator_id=${cepalId}&lang=es`,
          },
          byCountry,
        });
      } else {
        console.warn(`  [CEPAL+] ${cepalId}: only ${byCountry.size} countries · skipped`);
      }
      await sleep(300);
    }
    return out;
  },
};
