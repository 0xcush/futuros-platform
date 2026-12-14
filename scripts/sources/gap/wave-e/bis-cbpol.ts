/**
 * BIS central-bank policy rates (WS_CBPOL) — monthly end-of-period.
 *
 * Verified live 2026-08-24 (keyless SDMX 2.1 CSV on stats.bis.org):
 *   GET /api/v2/data/dataflow/BIS/WS_CBPOL/1.0/M.{ISO2}?format=csv
 *   → 200 for ARG, BRA, CHL, COL, MEX, PER (6 of 25 Futuros geos).
 *   Sample: MEX 2026-07 OBS_VALUE=6.5; BRA 2026-07=14.25.
 *
 * Coverage is deliberately BELOW the usual ≥8-country floor: BIS only publishes
 * official policy rates for those six LAC central banks. Shipping them anyway
 * is honest (major-economy monetary stance for markets / frontier intelligence)
 * and better than inventing rates for the other 19. `minCountries` is therefore
 * 6, not 8. Countries without a series are omitted, never imputed.
 *
 * Aggregation: BIS marks the series "End of period". This flow sets
 * `allowSubannual` so `parseInt(TIME_PERIOD, 10)` takes the year out of
 * "YYYY-MM" and `toSeries`
 * keeps the last row processed per year; since rows arrive chronologically,
 * that is the latest available month within the year — exactly the "End of
 * period" annual observation the series itself intends.
 *
 * Engine fit: `makeSdmxAdapter` builds its fetch URL as
 * `${base}/${agency},${flow},${version}/${key}` — the SDMX REST v1
 * comma-joined flowRef (matches ILOSTAT/UNICEF/OECD in adapters.ts). BIS's
 * newer v2 surface serves the same dataflow at a slash-separated
 * `/dataflow/{agency}/{flow}/{version}/` path instead; its legacy v1 host
 * still serves the identical comma-joined form (verified byte-identical:
 * MEX 2026-07 = 6.5 on both), so that host is used for the fetch below. The
 * per-country citation deep link still points at the documented v2 URL.
 *
 * REF_AREA fit: BIS codes REF_AREA as ISO2 ("BR"), not ISO3 ("BRA") the way
 * ILOSTAT/UNICEF/OECD do — `makeSdmxAdapter`'s `refAreaCode` hook (added for
 * this source) lets the row filter compare against the flow's own area code
 * instead of assuming it always equals the loop's iso3.
 *
 * Licence: BIS open data / SDMX; attribution expected. Redistribute: true.
 */
import { ISO3_TO_ISO2, makeSdmxAdapter } from "../../lib";

/** SDMX REST v1 (comma flowRef) — the convention makeSdmxAdapter's URL builder
 *  targets; BIS's v2 host still serves it. */
const BIS_V1_BASE = "https://stats.bis.org/api/v1/data";

/** The documented v2 dataflow URL — a real, live, per-country record. */
function deepLink(iso3: string): string {
  const iso2 = ISO3_TO_ISO2[iso3];
  return `https://stats.bis.org/api/v2/data/dataflow/BIS/WS_CBPOL/1.0/M.${iso2}?format=csv&startPeriod=2000`;
}

export const adapterBISCbpol = makeSdmxAdapter({
  name: "BIS central bank policy rates",
  base: BIS_V1_BASE,
  flows: [
    {
      spec: {
        id: "bis_policy_rate",
        label_es: "Tasa de política monetaria (fin de período)",
        label_en: "Central bank policy rate (end of period)",
        unit: "% anual",
        good_direction: "neutral",
        pillars: ["trabajo-economia", "gobernanza-democratica"],
        source_key: "BIS_CBPOL",
        source_name: "Banco de Pagos Internacionales · tasas de política monetaria",
        citation_prefix: "bis-cbpol",
      },
      agency: "BIS",
      flow: "WS_CBPOL",
      key: (iso3) => `M.${ISO3_TO_ISO2[iso3]}`,
      refAreaCode: (iso3) => ISO3_TO_ISO2[iso3],
      startPeriod: 2000,
      // Only 6/25 Futuros geos are in BIS's central-bank panel (see header) —
      // an honest gap, not a fetch failure. Override the engine's 8-geo floor
      // so real, cited data for the region's six largest economies ships
      // instead of being silently dropped.
      minCountries: 6,
      deepLink,
      // Argentina discontinued the policy rate. Last real print: 2025-07-10
      // ("sin tasa de política desde 10-jul-2025"). Months after 2025-07 must
      // not become the 2025 end-of-period point, and nothing after that year
      // is a real observation. Monthly TIME_PERIOD is "YYYY-MM".
      allowSubannual: true,
      keepPeriod: (iso3, tp) => iso3 !== "ARG" || tp <= "2025-07",
    },
  ],
});
