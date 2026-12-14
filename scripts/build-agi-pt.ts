/**
 * build-agi-pt.ts — fold the Brazilian-Portuguese translations
 * (state/agi-data/pt-translations.json) into the /economia-agi payload, giving
 * the lens full ES/EN/PT trilingual parity. Adds only `*_pt` fields; the page's
 * ml() already resolves pt → es fallback, so this is data-only.
 *
 * Run (after the other build-agi-* scripts, or standalone on a complete payload):
 *   bun scripts/build-agi-pt.ts
 * Idempotent; touches only `*_pt` keys.
 */
import { readFileSync, writeFileSync } from "node:fs";

const END_PATH = "public/data/agi-economy/endowment.json";
const PT_PATH = "state/agi-data/pt-translations.json";

type Obj = Record<string, unknown>;
const end = JSON.parse(readFileSync(END_PATH, "utf8")) as {
  thesis: Obj;
  gap_quote: Obj;
  reshoring: Obj;
  capital_lever: Obj;
  mechanism: Obj[];
  playbook: Obj[];
  scenarios: Array<Obj & { key: string }>;
  dimensions: Array<Obj & { key: string }>;
  countries: Array<Obj & { iso3: string }>;
  pt_at?: string;
};
const t = JSON.parse(readFileSync(PT_PATH, "utf8")) as {
  thesis?: Obj; gap_quote?: Obj; reshoring?: Obj; capital_lever?: Obj;
  mechanism?: Obj[]; playbook?: Obj[];
  scenarios?: Record<string, Obj>; dimensions?: Record<string, Obj>; countries?: Record<string, Obj>;
};

/** Copy every *_pt key (string or array) from src onto dst. */
function applyPt(dst: Obj | undefined, src: Obj | undefined): number {
  if (!dst || !src) return 0;
  let n = 0;
  for (const k of Object.keys(src)) {
    if (k.endsWith("_pt")) { dst[k] = src[k]; n++; }
  }
  return n;
}

let fields = 0;
fields += applyPt(end.thesis, t.thesis);
fields += applyPt(end.gap_quote, t.gap_quote);
fields += applyPt(end.reshoring, t.reshoring);
fields += applyPt(end.capital_lever, t.capital_lever);
end.mechanism.forEach((m, i) => (fields += applyPt(m, t.mechanism?.[i])));
end.playbook.forEach((p, i) => (fields += applyPt(p, t.playbook?.[i])));
for (const s of end.scenarios) fields += applyPt(s, t.scenarios?.[s.key]);
for (const d of end.dimensions) fields += applyPt(d, t.dimensions?.[d.key]);
let ctry = 0;
for (const c of end.countries) {
  const added = applyPt(c, t.countries?.[c.iso3]);
  if (added) ctry++;
  fields += added;
}

end.pt_at = "2026-06-14";
writeFileSync(END_PATH, JSON.stringify(end, null, 2) + "\n");
console.log(`applied ${fields} pt fields · ${ctry}/${end.countries.length} countries translated`);
