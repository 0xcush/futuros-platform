/**
 * Chile INE.Stat — health and innovation flows.
 *
 * INE.Stat is already live for unemployment (`ENE_TD`) and informal
 * employment (`INF_OI`) in `trabajo-economia`. Stakeholder questions ask
 * for the health and innovation cubes. This session (2026-08-22) those
 * candidate flow codes returned HTTP 400; ENE_TD still returns ~12 MB.
 * The adapter re-probes the candidate codes and returns [] — it must not
 * invent a CASEN or IDI series from a bulletin.
 *
 * Chat already says: Chile INE.Stat is live only for desempleo / informalidad.
 */
import { type Adapter, fetchText, BROWSER_UA } from "../../lib";

/** Flows that would be health / innovation if INE.Stat published them. */
export const CHILE_CANDIDATE_FLOWS = [
  "ENS",           // Encuesta Nacional de Salud (candidate)
  "ENC_SALUD",
  "IDI",           // Índice de desarrollo de innovación (candidate)
  "INNOVACION",
  "I_PLUS_D",
] as const;

function flowUrl(flow: string): string {
  return `https://stat.ine.cl/restsdmx/sdmx.ashx/GetData/${flow}/all/all`;
}

export const adapterChileHealthInnovation: Adapter = {
  name: "Chile INE.Stat health/innovation (honest gap)",
  run: async () => {
    let anyOk = false;
    for (const flow of CHILE_CANDIDATE_FLOWS) {
      const xml = await fetchText(flowUrl(flow), { ua: BROWSER_UA, timeoutMs: 20_000, retries: 0 });
      if (xml && xml.includes("ObsValue")) {
        anyOk = true;
        console.warn(`  [chile-ine] ${flow} returned ObsValue — not ingested this wave (schema unverified)`);
      } else {
        console.warn(`  [chile-ine] ${flow}: no SDMX series — honest gap`);
      }
    }
    if (anyOk) {
      console.warn("  [chile-ine] a candidate flow responded; wave F still emits nothing until a verified schema lands");
    }
    return [];
  },
};
