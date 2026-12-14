/**
 * World Bank WDI — personal remittance inflows (KNOMAD-aligned).
 *
 * Captura-máxima Phase A: remesas LAC ≈ US$161–171B and the briefing flags
 * volume coverage as a model hole (household-share SCL covers ~16 geos; CUB/VEN
 * lack WDI inflows). Two open keyless series:
 *   BX.TRF.PWKR.CD.DT  — received, current US$
 *   BX.TRF.PWKR.DT.GD.ZS — received, % of GDP
 *
 * Verified 2026-09-12: 23/25 Futuros geos with ≥2 years (CUB/VEN absent).
 * Reuses source_key WB (prefix wb-remit-*). Does NOT duplicate NSO remesa
 * levels (those are first-party national producers in nso/*.json).
 */
import {
  ISO3_COUNTRIES,
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
  fetchJson,
  toSeries,
} from "../../lib";

const WB_API = "https://api.worldbank.org/v2";
const WB_START = 2000;
const WB_END = 2026;

interface WbPick {
  code: string;
  spec: Omit<IndicatorSpec, "source_url">;
}

const PICKS: WbPick[] = [
  {
    code: "BX.TRF.PWKR.CD.DT",
    spec: {
      id: "wb_remittances_received_usd",
      label_es: "Remesas personales recibidas (US$ corrientes)",
      label_en: "Personal remittances received (current US$)",
      unit: "US$",
      good_direction: "up",
      pillars: ["trabajo-economia", "cohesion-social-inclusion"],
      source_key: "WB",
      source_name: "Banco Mundial · WDI (KNOMAD-aligned)",
      citation_prefix: "wb-remit-usd",
    },
  },
  {
    code: "BX.TRF.PWKR.DT.GD.ZS",
    spec: {
      id: "wb_remittances_received_pct_gdp",
      label_es: "Remesas personales recibidas (% del PIB)",
      label_en: "Personal remittances received (% of GDP)",
      unit: "% del PIB",
      good_direction: "neutral",
      pillars: ["trabajo-economia", "cohesion-social-inclusion"],
      source_key: "WB",
      source_name: "Banco Mundial · WDI (KNOMAD-aligned)",
      citation_prefix: "wb-remit-gdp",
    },
  },
  {
    code: "BM.TRF.PWKR.CD.DT",
    spec: {
      id: "wb_remittances_paid_usd",
      label_es: "Remesas personales pagadas (US$ corrientes)",
      label_en: "Personal remittances paid (current US$)",
      unit: "US$",
      good_direction: "neutral",
      pillars: ["trabajo-economia", "cohesion-social-inclusion"],
      source_key: "WB",
      source_name: "Banco Mundial · WDI (KNOMAD-aligned)",
      citation_prefix: "wb-remit-paid-usd",
    },
  },
];

interface WbRow {
  countryiso3code?: string;
  date?: string;
  value?: number | null;
}

function wbRecordUrl(code: string, iso3: string): string {
  return `${WB_API}/country/${iso3}/indicator/${code}?format=json&date=${WB_START}:${WB_END}`;
}

export const adapterWorldBankRemittances: Adapter = {
  name: "World Bank WDI personal remittances",
  run: async () => {
    const out: IndicatorData[] = [];
    const isoList = [...ISO3_COUNTRIES].join(";");
    for (const pick of PICKS) {
      const url =
        `${WB_API}/country/${isoList}/indicator/${pick.code}` +
        `?format=json&per_page=2000&date=${WB_START}:${WB_END}`;
      const json = await fetchJson<[unknown, WbRow[] | null]>(url);
      const rows = Array.isArray(json) ? (json[1] ?? []) : null;
      if (!rows?.length) {
        console.warn(`  [wb-remittances] ${pick.code}: no rows — skip`);
        continue;
      }
      const byIso = new Map<string, Array<{ year: number; value: number }>>();
      for (const r of rows) {
        const iso = String(r.countryiso3code ?? "");
        if (!(ISO3_COUNTRIES as readonly string[]).includes(iso)) continue;
        const year = parseInt(String(r.date), 10);
        const value = r.value;
        if (!Number.isFinite(year) || value == null || !Number.isFinite(value)) continue;
        const arr = byIso.get(iso) ?? [];
        arr.push({ year, value: Number(value) });
        byIso.set(iso, arr);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, pts] of byIso) {
        const series = toSeries(pts);
        if (series.length >= 2) byCountry.set(iso, series);
      }
      if (byCountry.size < 8) {
        console.warn(`  [wb-remittances] ${pick.code}: only ${byCountry.size} geos — skip`);
        continue;
      }
      out.push({
        spec: { ...pick.spec, source_url: (iso3: string) => wbRecordUrl(pick.code, iso3) },
        byCountry,
      });
      console.log(`  [wb-remittances] ${pick.code}: ${byCountry.size} geos`);
    }
    return out;
  },
};
