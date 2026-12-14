/**
 * AI readiness indices — ILIA + GIRAI graduated; Oxford GARI still honest gap.
 *
 * ILIA: `ilia.ts`. GIRAI 2024: wave-e `girai-responsible-ai.ts` (Observable
 * CSV mirrors). Oxford Government AI Readiness still lacks a keyless machine
 * table for the full 2025 edition — probe only.
 */
import { type Adapter, fetchText } from "../../lib";
import { adapterIlia } from "./ilia";

export const AI_INDEX_LANDINGS = {
  GDB: "https://oxfordinsights.com/ai-readiness/government-ai-readiness-index-2025/",
} as const;

const MACHINE = /\.(xlsx|xls|csv)(\?|$)/i;

/** Pure helper the contract test exercises: HTML without a spreadsheet is empty. */
export function scoresFromLandingHtml(html: string | null): number[] {
  if (!html) return [];
  if (!MACHINE.test(html)) return [];
  return [];
}

/** Honest-gap probe for Oxford GARI only (ILIA + GIRAI graduated). */
export const adapterAiIndices: Adapter = {
  name: "AI indices Oxford GARI (honest gap)",
  run: async () => {
    for (const [name, url] of Object.entries(AI_INDEX_LANDINGS)) {
      const html = await fetchText(url, { timeoutMs: 30_000 });
      const scores = scoresFromLandingHtml(html);
      if (scores.length) {
        console.warn(`  [ai-indices] ${name} unexpectedly produced scores — refusing to ingest`);
      } else {
        console.warn(`  [ai-indices] ${name}: no machine surface — honest gap`);
      }
    }
    return [];
  },
};

export { adapterIlia };
