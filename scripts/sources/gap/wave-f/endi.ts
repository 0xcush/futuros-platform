/**
 * ENDI Ecuador — Encuesta Nacional sobre Desnutrición Infantil.
 *
 * The national DCI (chronic child malnutrition) series a stakeholder
 * briefing names for Ecuador. INEC's ENDI landing was password-protected
 * this session ("Protegido", 2026-08-22); the alternate bulletin page had
 * no xlsx and no machine figures. Transcribing a number from a screenshot
 * or from memory would invent a fuente. This adapter re-probes and returns
 * []. Live Ecuador malnutrition in the corpus stays `cepal_desnutricion`
 * plus JME / DHS where those sources actually publish Ecuador.
 */
import { type Adapter, fetchText } from "../../lib";

const LANDINGS = [
  "https://www.ecuadorencifras.gob.ec/endi/",
  "https://www.ecuadorencifras.gob.ec/encuesta-nacional-sobre-desnutricion-infantil/",
];

export const adapterEndi: Adapter = {
  name: "ENDI Ecuador (honest gap)",
  run: async () => {
    for (const url of LANDINGS) {
      const html = await fetchText(url, { timeoutMs: 20_000, retries: 0 });
      if (!html) {
        console.warn(`  [endi] ${url}: no body (protected or down) — honest gap`);
        continue;
      }
      const locked = /protegido|password|contrase[nñ]a/i.test(html);
      const hasBook = /\.xlsx|\.csv/i.test(html);
      console.warn(
        `  [endi] ${url}: ${locked ? "password-gated" : "open"}` +
        `${hasBook ? ", spreadsheet link present but not parsed" : ", no spreadsheet"} — emitting nothing`,
      );
    }
    return [];
  },
};
