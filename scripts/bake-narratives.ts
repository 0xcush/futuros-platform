/**
 * Bake real ES narratives (and EN/PT mirrors) into every parameter-cache cell.
 *
 * Defaults to a deterministic synthesis path (offline, fast) that produces
 * substantive 180–260-word Markdown grounded in the cell's baked indicators,
 * comparison rows, and governance lens. With --llm, shells out to the local
 * `claude -p` CLI for each cell and uses its output if it lands in range.
 *
 * Idempotent: each cell's envelope gets a `narrative_version` stamp; a re-run
 * skips cells already at the current version unless --refresh is passed.
 *
 * Resumable: per-cell writes happen immediately, so an interrupted run
 * picks up where it left off. A run log is appended to state/bake-checkpoints/.
 *
 * Usage:
 *   bun run scripts/bake-narratives.ts                       # all cells, ES+EN+PT
 *   bun run scripts/bake-narratives.ts --llm                  # use claude -p
 *   bun run scripts/bake-narratives.ts --langs=es             # ES only
 *   bun run scripts/bake-narratives.ts --only=salud__MEX      # one cell
 *   bun run scripts/bake-narratives.ts --refresh              # ignore version stamp
 *   bun run scripts/bake-narratives.ts --concurrency=4        # parallel LLM calls
 */

import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { synthesize, buildPrompt, type CellInput, type Lang } from "./lib/narrative-prompt";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CACHE_DIR = path.join(ROOT, "public", "data", "parameter-cache");
const CHECKPOINT = path.join(ROOT, "state", "bake-checkpoints", "narratives.jsonl");

const NARRATIVE_VERSION = "v2.0-2026-05";

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(n);
const optVal = (n: string) => args.find((a) => a.startsWith(`${n}=`))?.split("=")[1];

const USE_LLM = flag("--llm");
const REFRESH = flag("--refresh");
const ONLY = optVal("--only");
const LANGS = (optVal("--langs") ?? "es,en,pt").split(",").filter(Boolean) as Lang[];
const CONCURRENCY = parseInt(optVal("--concurrency") ?? (USE_LLM ? "3" : "16"), 10);

const PARAM_LABEL_ES: Record<string, string> = {
  "salud": "Salud",
  "educacion": "Educación",
  "trabajo-economia": "Trabajo y Economía",
  "seguridad": "Seguridad",
  "justicia-estado-derecho": "Justicia y Estado de Derecho",
  "medio-ambiente-clima": "Medio Ambiente y Clima",
  "infraestructura": "Infraestructura",
  "innovacion-soberania-tecnologica": "Innovación y Soberanía Tecnológica",
  "cohesion-social-inclusion": "Cohesión Social e Inclusión",
  "gobernanza-democratica": "Gobernanza Democrática",
};

const SUB_REGION: Record<string, string> = {
  ARG: "Cono Sur", BLZ: "Centroamérica", BOL: "Andina", BRA: "Cono Sur", CHL: "Cono Sur",
  COL: "Andina", CRI: "Centroamérica", CUB: "Caribe", DOM: "Caribe", ECU: "Andina",
  SLV: "Centroamérica", GTM: "Centroamérica", GUY: "Caribe", HTI: "Caribe", HND: "Centroamérica",
  JAM: "Caribe", MEX: "Norteamérica", NIC: "Centroamérica", PAN: "Centroamérica", PRY: "Cono Sur",
  PER: "Andina", SUR: "Caribe", TTO: "Caribe", URY: "Cono Sur", VEN: "Cono Sur",
};

interface Envelope {
  status: string;
  parameter_slug: string;
  geography_iso: string;
  geography_id: string;
  payload: any;
  validator_status?: string;
  red_team_status?: string;
  quarantine?: boolean;
  confidence?: string;
  generated_at?: string;
  narrative_version?: string;
}

function wordCount(md: string): number {
  return md.replace(/\[\[cite:[^\]]+\]\]/g, " ").split(/\s+/).filter(Boolean).length;
}

/**
 * Every [[cite:ID]] emitted into overview_md* must resolve to an id in
 * payload.citations. Indicators / comparison rows often keep a stale
 * citation_id after a tip-year advance (e.g. …-2022 while citations hold
 * …-2023). Remap by shared prefix; drop the chip if nothing matches.
 */
function resolveCiteId(id: string, citeIds: Set<string>, citeList: string[]): string | null {
  if (citeIds.has(id)) return id;
  // Strip a trailing -YYYY and find the latest same-prefix id.
  const bare = id.replace(/-\d{4}$/, "");
  const candidates = citeList.filter(
    (c) => c === bare || c.startsWith(`${bare}-`) || c.startsWith(`${id}-`),
  );
  if (candidates.length === 1) return candidates[0]!;
  if (candidates.length > 1) {
    candidates.sort();
    return candidates[candidates.length - 1]!;
  }
  // Prefix match: citation starts with the dangling id (yearless → yeared).
  const prefixed = citeList.filter((c) => c.startsWith(`${id}-`));
  if (prefixed.length) {
    prefixed.sort();
    return prefixed[prefixed.length - 1]!;
  }
  return null;
}

function rewriteCitesToPayload(md: string, citations: Array<{ id?: string }>): string {
  const citeList = citations.map((c) => c.id).filter((id): id is string => Boolean(id));
  const citeIds = new Set(citeList);
  return md.replace(/\[\[cite:([^\]]+)\]\]/g, (_m, id: string) => {
    const resolved = resolveCiteId(id, citeIds, citeList);
    return resolved ? `[[cite:${resolved}]]` : "";
  }).replace(/[ \t]{2,}/g, " ");
}

/** Keep simulator slider defaults in lockstep with the tip indicator value. */
function syncSliderDefaults(payload: any): void {
  const sliders = payload?.simulator?.sliders;
  const indicators = payload?.indicators;
  if (!Array.isArray(sliders) || !Array.isArray(indicators)) return;
  for (const slider of sliders) {
    if (!slider || typeof slider.id !== "string") continue;
    const ind = indicators.find((i: any) => i?.id === slider.id);
    if (ind && typeof ind.value === "number" && Number.isFinite(ind.value)) {
      slider.default = ind.value;
    }
  }
}

function cellInputFrom(env: Envelope): CellInput {
  const payload = env.payload;
  return {
    parameter_slug: env.parameter_slug,
    parameter_label_es: PARAM_LABEL_ES[env.parameter_slug] ?? env.parameter_slug,
    parameter_label_en: "",
    parameter_label_pt: "",
    geography_id: env.geography_id,
    geography_label: payload.geography_label,
    geography_level: payload.geography_level,
    indicators: payload.indicators ?? [],
    comparison: payload.comparison ?? [],
    governance: payload.governance ?? { civil_society: [], capture_risk: null, notes_md: "" },
    sub_region: env.geography_id !== "LATAM" ? SUB_REGION[env.geography_id] : undefined,
  };
}

async function callClaude(prompt: string, timeoutMs = 90_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("claude", ["-p", "--output-format", "text"], {
      stdio: ["pipe", "pipe", "pipe"],
      env: process.env,
    });
    let stdout = "";
    let stderr = "";
    const t = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`claude -p timeout after ${timeoutMs}ms`));
    }, timeoutMs);
    child.stdout.on("data", (b) => { stdout += b.toString(); });
    child.stderr.on("data", (b) => { stderr += b.toString(); });
    child.on("error", (e) => { clearTimeout(t); reject(e); });
    child.on("close", (code) => {
      clearTimeout(t);
      if (code !== 0) reject(new Error(`claude -p exit ${code}: ${stderr.slice(0, 400)}`));
      else resolve(stdout.trim());
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

async function appendCheckpoint(line: object) {
  await fs.mkdir(path.dirname(CHECKPOINT), { recursive: true });
  await fs.appendFile(CHECKPOINT, JSON.stringify(line) + "\n");
}

async function bakeOne(file: string): Promise<{ skipped: boolean; cell: string; lang_lengths: Record<Lang, number>; via: "synth" | "llm" }> {
  const fp = path.join(CACHE_DIR, file);
  const env: Envelope = JSON.parse(await fs.readFile(fp, "utf8"));
  const cell = `${env.parameter_slug}__${env.geography_id}`;

  if (!REFRESH && env.narrative_version === NARRATIVE_VERSION && env.payload.overview_md_es) {
    return { skipped: true, cell, lang_lengths: { es: wordCount(env.payload.overview_md_es), en: 0, pt: 0 }, via: "synth" };
  }

  const cellInput = cellInputFrom(env);
  const out: Record<Lang, string> = { es: "", en: "", pt: "" };
  let via: "synth" | "llm" = "synth";

  for (const lang of LANGS) {
    let md = synthesize(cellInput, lang);
    if (USE_LLM) {
      try {
        const prompt = buildPrompt(cellInput, lang);
        const llmOut = await callClaude(prompt);
        const wc = wordCount(llmOut);
        if (wc >= 160 && wc <= 300 && llmOut.includes("[[cite:")) {
          md = llmOut;
          via = "llm";
        }
      } catch (e) {
        // fall back to synthesis
        await appendCheckpoint({ ts: new Date().toISOString(), cell, lang, error: (e as Error).message });
      }
    }
    out[lang] = md;
  }

  // Resolve every [[cite:]] chip against this cell's payload.citations so a
  // tip-year advance cannot leave dangling ids in overview_md*.
  const citations: Array<{ id?: string }> = env.payload.citations ?? [];
  for (const lang of LANGS) {
    if (out[lang]) out[lang] = rewriteCitesToPayload(out[lang], citations);
  }

  // Wire all language fields. Primary overview_md is ES (project default).
  if (out.es) env.payload.overview_md = out.es;
  if (out.es) env.payload.overview_md_es = out.es;
  if (out.en) env.payload.overview_md_en = out.en;
  if (out.pt) env.payload.overview_md_pt = out.pt;
  env.narrative_version = NARRATIVE_VERSION;
  env.payload.narrative_version = NARRATIVE_VERSION;
  env.payload.narrative_via = via;
  syncSliderDefaults(env.payload);

  // Compact JSON matches the rest of the parameter-cache lane. Pretty-print
  // turns a narrative refresh into a formatting conflict with every other bake.
  await fs.writeFile(fp, JSON.stringify(env) + "\n");
  await appendCheckpoint({ ts: new Date().toISOString(), cell, via, words: { es: wordCount(out.es), en: wordCount(out.en), pt: wordCount(out.pt) } });
  return { skipped: false, cell, lang_lengths: { es: wordCount(out.es), en: wordCount(out.en), pt: wordCount(out.pt) }, via };
}

async function pool<T, R>(items: T[], n: number, fn: (item: T, idx: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.max(1, n) }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      results[idx] = await fn(items[idx]!, idx);
    }
  });
  await Promise.all(workers);
  return results;
}

async function main() {
  const all = (await fs.readdir(CACHE_DIR)).filter((f) => f.endsWith(".json"));
  // --only=param__ISO (exact cell) or --only=param (all geos for that pillar,
  // including LATAM). Trailing __* matches the on-disk `slug__ISO.json` shape.
  const target = ONLY
    ? all.filter(
        (f) =>
          f === `${ONLY}.json` ||
          f.startsWith(`${ONLY}.`) ||
          f.startsWith(`${ONLY}__`),
      )
    : all;

  console.log(`[narratives] cells=${target.length} langs=${LANGS.join("+")} concurrency=${CONCURRENCY} llm=${USE_LLM} refresh=${REFRESH}`);

  let processed = 0;
  let skipped = 0;
  let llm = 0;
  const errors: { cell: string; err: string }[] = [];

  await pool(target, CONCURRENCY, async (file) => {
    try {
      const r = await bakeOne(file);
      if (r.skipped) skipped++;
      else processed++;
      if (r.via === "llm") llm++;
      if ((processed + skipped) % 25 === 0) {
        console.log(`[narratives] ${processed + skipped}/${target.length} (new=${processed} skip=${skipped} llm=${llm})`);
      }
    } catch (e) {
      errors.push({ cell: file, err: (e as Error).message });
    }
  });

  console.log(`[narratives] done — processed=${processed} skipped=${skipped} llm=${llm} errors=${errors.length}`);
  if (errors.length) {
    for (const e of errors.slice(0, 5)) console.log(`  ! ${e.cell}: ${e.err}`);
  }
  return { processed, skipped, total: target.length };
}

if (import.meta.main) {
  main().catch((e) => { console.error("[narratives] failed:", e); process.exit(1); });
}

export { main as bakeNarratives };
