/**
 * World Bank CCKP — CMIP6 temperature anomaly projections (SSP2-4.5).
 *
 * Keyless REST (`cckpapi.worldbank.org`). Reuses the already-registered `CCKP`
 * source key. Each climatology window is one series point keyed by the period
 * start year (2020 / 2040 / 2060 / 2080); four windows clear the ≥2-obs floor
 * without fabricating intermediate years.
 *
 * Live 2026-08-24: all 25 Futuros geos return values (BRA +1.40 °C / MEX
 * +1.57 °C for 2040-2059).
 */
import {
  ISO3_COUNTRIES,
  type Adapter,
  type IndicatorData,
  type SeriesPoint,
  fetchJson,
  toSeries,
} from "../../lib";

const PERIODS = ["2020-2039", "2040-2059", "2060-2079", "2080-2099"] as const;
const ISO_LIST = (ISO3_COUNTRIES as readonly string[]).join(",");

function collection(period: string): string {
  return `cmip6-x0.25_climatology_tas_anomaly_annual_${period}_median_ssp245_ensemble_all_mean`;
}

function deepLink(iso3: string): string {
  // Exact API collection for the mid-century window (the value users see first).
  // Strictly more specific than climateknowledgeportal.worldbank.org (url_root).
  return (
    `https://cckpapi.worldbank.org/cckp/v1/` +
    `${collection("2040-2059")}/${iso3}?_format=json`
  );
}

export const adapterCckpTasAnomaly: Adapter = {
  name: "cckp-tas-anomaly",
  run: async () => {
    const raw = new Map<string, Array<{ year: number; value: number | null }>>();

    for (const period of PERIODS) {
      const url =
        `https://cckpapi.worldbank.org/cckp/v1/${collection(period)}/${ISO_LIST}?_format=json`;
      const body = await fetchJson<{
        data?: Record<string, Record<string, number>>;
      }>(url, { timeoutMs: 60_000 });
      const data = body?.data;
      if (!data) {
        console.warn(`  [cckp] ${period}: empty response`);
        continue;
      }
      const year = parseInt(period.slice(0, 4), 10);
      for (const iso of ISO3_COUNTRIES as readonly string[]) {
        const cell = data[iso];
        if (!cell) continue;
        // Artifact keys look like "2040-07"; take the sole numeric value.
        const vals = Object.values(cell).filter((v) => typeof v === "number" && Number.isFinite(v));
        if (!vals.length) continue;
        const arr = raw.get(iso) ?? [];
        arr.push({ year, value: vals[0] });
        raw.set(iso, arr);
      }
    }

    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, pts] of raw) {
      const s = toSeries(pts);
      if (s.length >= 2) byCountry.set(iso, s);
    }
    if (byCountry.size < 8) {
      console.warn(`  [cckp] only ${byCountry.size} countries — skipped`);
      return [];
    }

    console.log(`  [cckp] tas anomaly SSP2-4.5: ${byCountry.size}/25 countries`);
    const out: IndicatorData[] = [
      {
        spec: {
          id: "cckp_tas_anomaly_ssp245",
          label_es: "Anomalía de temperatura proyectada (CMIP6 SSP2-4.5, °C)",
          label_en: "Projected temperature anomaly (CMIP6 SSP2-4.5, °C)",
          unit: "°C",
          good_direction: "down",
          pillars: ["medio-ambiente-clima"],
          source_key: "CCKP",
          source_name: "World Bank · Climate Change Knowledge Portal",
          citation_prefix: "cckp-tas-ssp245",
          source_url: deepLink,
        },
        byCountry,
      },
    ];
    return out;
  },
};
