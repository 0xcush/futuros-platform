/**
 * build-agi-capital.ts — fold the cited capital-stack dataset (pension + SWF AUM,
 * AI-stack exposure, illustrative universal-basic-capital per capita) into the
 * /economia-agi payload. This powers the "own the capital" lever and the capital
 * knob of the net-position scenario model.
 *
 * Per country writes endowment.json `countries[].capital`:
 *   pension_usd, swf_usd, population, ai_exposure_pct (modeled), ubc_pc (10% illust.),
 *   readiness (0–100, sqrt-normalized UBC/capita across the 25 — the "buy the index"
 *   capacity used by the model), note_es/en, source_url.
 *
 * Run AFTER build-agi-datasets.ts:  bun scripts/build-agi-capital.ts
 * Idempotent; only touches countries[].capital + capital_lever.provenance/totals.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const END_PATH = "public/data/agi-economy/endowment.json";
const CAP_PATH = "state/agi-data/capital_stack.json";

if (!existsSync(CAP_PATH)) {
  console.error("capital_stack.json not present — run nothing.");
  process.exit(1);
}

interface Money { value?: number | null; year?: number; source?: string; url?: string }
interface CapEntry {
  pension_aum_usd?: Money;
  swf_aum_usd?: Money;
  population?: Money;
  ai_stack_exposure_pct_est?: { value?: number };
  ubc_per_capita_if_10pct_usd?: number;
  note_es?: string;
  note_en?: string;
}
interface CapFile { countries: Record<string, CapEntry>; sources?: string[] }

const cap = JSON.parse(readFileSync(CAP_PATH, "utf8")) as CapFile;
const end = JSON.parse(readFileSync(END_PATH, "utf8")) as {
  capital_lever: Record<string, unknown>;
  countries: Array<{ iso3: string; capital?: Record<string, unknown> }>;
  capital_at?: string;
};

const ubcOf = (e: CapEntry) => (typeof e.ubc_per_capita_if_10pct_usd === "number" ? e.ubc_per_capita_if_10pct_usd : 0);
const maxUbc = Math.max(1, ...Object.values(cap.countries).map(ubcOf));

let pensionTotal = 0;
let swfTotal = 0;
for (const c of end.countries) {
  const e = cap.countries[c.iso3];
  if (!e) continue;
  const ubc = ubcOf(e);
  // sqrt compresses the long tail (Chile $1,282/capita vs Brazil $113) so the
  // readiness scale stays legible instead of collapsing the mid-field to ~0.
  const readiness = Math.round(100 * Math.sqrt(ubc / maxUbc));
  pensionTotal += e.pension_aum_usd?.value ?? 0;
  swfTotal += e.swf_aum_usd?.value ?? 0;
  c.capital = {
    pension_usd: e.pension_aum_usd?.value ?? null,
    swf_usd: e.swf_aum_usd?.value ?? null,
    population: e.population?.value ?? null,
    ai_exposure_pct: e.ai_stack_exposure_pct_est?.value ?? null,
    ubc_pc: ubc,
    readiness,
    note_es: e.note_es ?? "",
    note_en: e.note_en ?? "",
    source_url: e.pension_aum_usd?.url ?? e.swf_aum_usd?.url ?? null,
    source_label: e.pension_aum_usd?.source ?? e.swf_aum_usd?.source ?? null,
  };
}

end.capital_lever.provenance = { method: "derived-external" };
end.capital_lever.regional_total_usd = Math.round(pensionTotal + swfTotal);
end.capital_lever.regional_pension_usd = Math.round(pensionTotal);
end.capital_lever.regional_swf_usd = Math.round(swfTotal);
end.capital_at = "2026-06-14";
writeFileSync(END_PATH, JSON.stringify(end, null, 2) + "\n");
console.log(
  `capital folded for ${end.countries.length} countries · regional base ≈ US$${((pensionTotal + swfTotal) / 1e9).toFixed(0)}B`,
);
