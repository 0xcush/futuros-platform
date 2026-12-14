/**
 * bake-signals.ts — LLM extraction of structured, cited signals from documents.
 *
 * Reads public/data/documents/<param>__<iso>.json (produced by
 * ingest-documents.ts) and emits public/data/signals/<param>__<iso>.json:
 * structured facts (policy moves, funding, incidents, milestones, risks,
 * contradictions) each tied to a source document.
 *
 * HONESTY is enforced by a deterministic validator, NOT trusted to the model:
 *   1. system rules instruct: source_url must be one of the provided document
 *      URLs; figure must be a verbatim substring of that document's snippet.
 *   2. validateSignals() drops any signal whose source_url isn't a provided doc
 *      or whose figure isn't a verbatim (normalized) substring of that doc.
 *   3. check-signals.ts re-asserts both at build time.
 *
 * Idempotent: signals keyed by sha1(source_url + claim_en); re-runs upsert fresh
 * and prune any signal whose source doc is no longer in the cell's documents file
 * (no age grace — the check-signals gate requires in-repo provenance).
 *
 * Backends:
 *   - cli (default): `claude -p` headless (subscription; no API key needed).
 *   - api (--api):   @anthropic-ai/sdk + ANTHROPIC_API_KEY (prompt-cached).
 *
 * Usage:
 *   bun run scripts/bake-signals.ts                       # all cells, cli backend
 *   bun run scripts/bake-signals.ts --countries=MEX,BRA
 *   bun run scripts/bake-signals.ts --params=seguridad,salud
 *   bun run scripts/bake-signals.ts --model=claude-sonnet-4-6
 *   bun run scripts/bake-signals.ts --api                 # use Anthropic SDK
 *   bun run scripts/bake-signals.ts --prune-only          # LLM-free orphan sweep
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import {
  type DocumentItem, type Signal, type SignalType,
  normalizeUrl, sha1, mapLimit,
} from "./sources/lib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "public", "data");
const DOCS_DIR = path.join(OUT, "documents");
const SIGNALS_DIR = path.join(OUT, "signals");

const VALID_TYPES = new Set<SignalType>([
  "policy_announcement", "funding", "incident", "milestone", "risk", "contradiction",
  // "earth_obs" is deliberately ABSENT: that type is minted only by the
  // deterministic bake-earthobs-signals.ts, so a model can never emit it here.
]);

async function loadEnv() {
  try {
    const txt = await fs.readFile(path.join(ROOT, ".env.local"), "utf8");
    for (const line of txt.split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  } catch {/* keys may come from shell env */}
}

// ─── Prompt ───────────────────────────────────────────────────────────────────

const SYSTEM_RULES =
  `Eres un sistema de extracción de datos preciso para una plataforma de política pública latinoamericana. ` +
  `A partir de una lista de documentos (titular + extracto + URL + fecha), extraes SEÑALES estructuradas: ` +
  `hechos concretos y verificables relevantes para el parámetro temático indicado.\n\n` +
  `Devuelve ÚNICAMENTE un arreglo JSON (sin prosa, sin bloques de código) de objetos con esta forma:\n` +
  `{"type": "...", "claim_es": "...", "claim_en": "...", "figure": "...", "date": "YYYY-MM-DD", "confidence": 0.0, "source_url": "..."}\n\n` +
  `type ∈ ["policy_announcement","funding","incident","milestone","risk","contradiction"].\n` +
  `REGLAS DE HONESTIDAD (obligatorias):\n` +
  `- "source_url" DEBE copiarse EXACTAMENTE de uno de los documentos provistos. Nunca inventes una URL.\n` +
  `- "figure" (cifra) DEBE ser una subcadena LITERAL del extracto de ESE documento. Nunca calcules, redondees ni inventes un número. Si el extracto no contiene una cifra, OMITE el campo "figure".\n` +
  `- "date" debe ser la fecha del documento o una fecha presente literalmente en el extracto.\n` +
  `- claim_es en español, claim_en en inglés; ambos concisos (≤ 25 palabras), afirmaciones factuales.\n` +
  `- confidence ∈ [0,1] según cuán explícito sea el hecho en el extracto.\n` +
  `- Si un documento no respalda ninguna señal concreta, omítelo. No rellenes. Máximo 5 señales por lote.\n` +
  `- Si ningún documento respalda una señal, devuelve un arreglo vacío [].`;

interface RawSignal {
  type?: string;
  claim_es?: string;
  claim_en?: string;
  figure?: string;
  date?: string;
  confidence?: number;
  source_url?: string;
}

function buildUserPrompt(paramLabel: string, country: string, docs: DocumentItem[]): string {
  const lines = docs.map((d, i) =>
    `[${i + 1}] url: ${d.url}\n    fecha: ${d.date || "(desconocida)"}\n    fuente: ${d.source}\n    titular: ${d.title}\n    extracto: ${d.snippet || "(sin extracto)"}`,
  );
  return (
    `Parámetro: ${paramLabel}. País: ${country}.\n\n` +
    `Documentos:\n${lines.join("\n\n")}\n\n` +
    `Extrae las señales (0–5) según las reglas. Devuelve solo el arreglo JSON.`
  );
}

// ─── Model backends ────────────────────────────────────────────────────────────

type Backend = "cli" | "api";

/** Pull the first top-level JSON array out of arbitrary model text. */
function extractJsonArray(text: string): RawSignal[] {
  if (!text) return [];
  let t = text.trim();
  // Strip code fences.
  t = t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  const start = t.indexOf("[");
  const end = t.lastIndexOf("]");
  if (start === -1 || end === -1 || end < start) return [];
  try {
    const arr = JSON.parse(t.slice(start, end + 1));
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function callCli(system: string, user: string, model: string): Promise<RawSignal[] | null> {
  const prompt = `${system}\n\n---\n\n${user}`;
  return new Promise((resolve) => {
    execFile(
      "claude",
      ["-p", prompt, "--output-format", "json", "--model", model],
      // Latency scales with prompt size, and the prompt carries every document
      // for the cell. Measured 2026-07-28: 256 KB ≈ 49 s, 512 KB > 90 s. The old
      // 120 s ceiling silently failed ~47% of cells once the document corpus grew
      // to ~3,000 items — and because a failed extraction resolves to [], the
      // prune step then DELETES that cell's existing signals. Timeouts here are
      // silent data loss, not a slow build.
      { maxBuffer: 8 * 1024 * 1024, timeout: 600_000 },
      (err, stdout) => {
        if (err && !stdout) {
          // null (not []) so the caller can tell "the call failed" from "the
          // model legitimately found no signals". Writing [] here prunes the
          // cell's existing signals — see the guard in the run loop.
          console.warn(`  [signals:cli] ${(err as Error).message.slice(0, 120)}`);
          return resolve(null);
        }
        // --output-format json wraps the reply: { type, result, ... }.
        let text = stdout;
        try {
          const env = JSON.parse(stdout);
          if (env && typeof env.result === "string") text = env.result;
        } catch {/* stdout may already be the raw text */}
        resolve(extractJsonArray(text));
      },
    );
  });
}

let sdkClient: any = null;
async function callApi(system: string, user: string, model: string): Promise<RawSignal[]> {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY not set — use the default cli backend or set the key.");
  }
  if (!sdkClient) {
    let Anthropic: any;
    try {
      ({ default: Anthropic } = await import("@anthropic-ai/sdk"));
    } catch {
      throw new Error("@anthropic-ai/sdk not installed — run `bun add @anthropic-ai/sdk` or use the cli backend.");
    }
    sdkClient = new Anthropic();
  }
  const res = await sdkClient.messages.create({
    model,
    max_tokens: 2048,
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: user }],
  });
  const text = (res.content ?? [])
    .filter((b: any) => b.type === "text")
    .map((b: any) => b.text)
    .join("\n");
  return extractJsonArray(text);
}

// ─── Validation (the honesty layer — deterministic, never trusts the model) ────

export interface ValidationCtx {
  parameter: string;
  geography_id: string;
  extractedAt: string;
}

/** Normalize for verbatim substring comparison (collapse whitespace, lower). */
function foldText(s: string): string {
  return (s || "").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Turn raw model output into validated Signals. Drops any signal whose
 * source_url is not one of the provided docs, or whose figure is not a verbatim
 * substring of that doc's snippet. Pure + exported for unit testing.
 */
export function validateSignals(
  raw: RawSignal[],
  docs: DocumentItem[],
  ctx: ValidationCtx,
): { signals: Signal[]; dropped: number } {
  const byUrl = new Map<string, DocumentItem>();
  for (const d of docs) byUrl.set(normalizeUrl(d.url), d);

  const signals: Signal[] = [];
  let dropped = 0;
  const seen = new Set<string>();

  for (const r of raw) {
    const type = String(r.type || "") as SignalType;
    const claim_en = (r.claim_en || "").trim();
    const claim_es = (r.claim_es || "").trim();
    const source_url = (r.source_url || "").trim();
    if (!VALID_TYPES.has(type) || !claim_en || !claim_es || !source_url) { dropped++; continue; }

    const doc = byUrl.get(normalizeUrl(source_url));
    if (!doc) { dropped++; continue; } // hallucinated / unprovided URL

    let figure: string | undefined;
    if (r.figure && String(r.figure).trim()) {
      const fig = String(r.figure).trim();
      if (foldText(doc.snippet).includes(foldText(fig))) figure = fig;
      else { dropped++; continue; } // figure not verbatim in snippet → reject whole signal
    }

    const conf = typeof r.confidence === "number" && r.confidence >= 0 && r.confidence <= 1
      ? r.confidence : 0.5;
    const date = (r.date && /^\d{4}-\d{2}-\d{2}/.test(r.date)) ? r.date.slice(0, 10) : (doc.date ? doc.date.slice(0, 10) : "");

    const id = `sig-${sha1(normalizeUrl(source_url) + "|" + claim_en.toLowerCase()).slice(0, 12)}`;
    if (seen.has(id)) continue;
    seen.add(id);

    signals.push({
      id,
      type,
      claim_es,
      claim_en,
      ...(figure ? { figure } : {}),
      date,
      geography_id: ctx.geography_id,
      parameter: ctx.parameter,
      source_url: doc.url,
      source_name: doc.source,
      confidence: conf,
      extracted_at: ctx.extractedAt,
      doc_id: doc.id,
    });
  }
  return { signals, dropped };
}

// ─── Idempotent merge ──────────────────────────────────────────────────────────

export function mergeSignals(existing: Signal[], fresh: Signal[], docIdByUrl: Map<string, string>, now: number): Signal[] {
  const byId = new Map<string, Signal>();
  // Keep prior signals only while their source doc is in the window — the
  // check-signals build gate requires in-repo provenance, so a signal must
  // never outlive its document (age-based grace periods fail the build).
  for (const s of existing) {
    // Deterministic earth-obs signals (bake-earthobs-signals.ts) cite the
    // upstream machine source, not a document — never doc-window-bound.
    if (s.type === "earth_obs") { byId.set(s.id, s); continue; }
    const url = normalizeUrl(s.source_url);
    const currentDocId = docIdByUrl.get(url);
    if (currentDocId === undefined) continue; // prune: doc left the window
    // A document id is `<provider>-<hash-of-url>`, so the SAME article changes id
    // when a different provider surfaces it (exa-<h> one run, perplexity-<h> the
    // next). The signal's real tie to its source is the URL, so re-point the id
    // rather than let a provider flip fail check-signals with a phantom mismatch.
    byId.set(s.id, s.doc_id === currentDocId ? s : { ...s, doc_id: currentDocId });
  }
  // Upsert fresh (refreshes confidence/date/extracted_at).
  for (const s of fresh) byId.set(s.id, s);
  return [...byId.values()].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
}

// ─── Runner ─────────────────────────────────────────────────────────────────────

export interface SignalsRunResult {
  cellsProcessed: number;
  signalsWritten: number;
  figuresValidated: number;
  dropped: number;
  /** Cells whose extraction call failed and were therefore left untouched. >0 means a PARTIAL bake. */
  callFailures: number;
}

interface Param { slug: string; name_es: string }

export async function runSignals(opts: {
  countries?: string[] | null;
  params?: string[] | null;
  model?: string;
  backend?: Backend;
  maxDocs?: number;
  concurrency?: number;
} = {}): Promise<SignalsRunResult> {
  await loadEnv();
  const backend: Backend = opts.backend ?? "cli";
  const model = opts.model ?? (backend === "api" ? "claude-haiku-4-5" : "claude-haiku-4-5");
  const maxDocs = opts.maxDocs ?? 12;
  const concurrency = Math.max(1, opts.concurrency ?? 1);
  const countryFilter = opts.countries && opts.countries.length ? new Set(opts.countries) : null;
  const paramFilter = opts.params && opts.params.length ? new Set(opts.params) : null;
  const extractedAt = new Date().toISOString();
  const now = Date.now();

  const params: Param[] = JSON.parse(await fs.readFile(path.join(OUT, "parameters.json"), "utf8"));
  const paramLabel = new Map(params.map((p) => [p.slug, p.name_es]));

  await fs.mkdir(SIGNALS_DIR, { recursive: true });

  let docFiles: string[];
  try {
    docFiles = (await fs.readdir(DOCS_DIR)).filter((f) => f.endsWith(".json"));
  } catch {
    console.warn("[signals] no documents/ directory — run ingest-documents first.");
    return { cellsProcessed: 0, signalsWritten: 0, figuresValidated: 0, dropped: 0, callFailures: 0 };
  }

  let cellsProcessed = 0, signalsWritten = 0, figuresValidated = 0, dropped = 0, callFailures = 0;

  // Collect eligible (param × country) cells, then process with bounded
  // concurrency. Each cell writes a distinct file and only mutates closure
  // counters (safe under the single-threaded event loop); a dead model call is
  // failure-isolated to its cell.
  const eligible: Array<{ f: string; parameter: string; geography_id: string }> = [];
  for (const f of docFiles.sort()) {
    const m = f.match(/^(.+)__([A-Z]{3}|LATAM)\.json$/);
    if (!m) continue;
    const [, parameter, geography_id] = m;
    if (paramFilter && !paramFilter.has(parameter)) continue;
    if (countryFilter && !countryFilter.has(geography_id)) continue;
    eligible.push({ f, parameter, geography_id });
  }

  await mapLimit(eligible, concurrency, async ({ f, parameter, geography_id }) => {
    let docs: DocumentItem[];
    try {
      docs = JSON.parse(await fs.readFile(path.join(DOCS_DIR, f), "utf8"));
    } catch { return; }
    if (!Array.isArray(docs) || docs.length === 0) {
      // No docs → write empty signals so stale ones don't linger past the window.
      await writeSignals(parameter, geography_id, [], new Map(), now);
      return;
    }
    const slice = docs.slice(0, maxDocs);

    const system = SYSTEM_RULES;
    const user = buildUserPrompt(paramLabel.get(parameter) ?? parameter, geography_id, slice);
    let rawSignals: RawSignal[] | null = null;
    try {
      rawSignals = backend === "api" ? await callApi(system, user, model) : await callCli(system, user, model);
    } catch (e) {
      console.warn(`  [signals] ${f}: model call failed — ${(e as Error).message}`);
      rawSignals = null;
    }
    if (rawSignals === null) {
      // The extraction did not run. writeSignals() prunes signals whose source
      // doc rotated out, so writing an empty set here would delete this cell's
      // existing signals because of a transient timeout. Leave the cell alone
      // and count it, so the run reports degraded coverage instead of hiding it.
      callFailures++;
      console.warn(`  [signals] ${f}: extraction failed — cell left untouched (no prune)`);
      return;
    }

    const { signals, dropped: d } = validateSignals(rawSignals, slice, { parameter, geography_id, extractedAt });
    dropped += d;

    const docIdByUrl = new Map(slice.map((x) => [normalizeUrl(x.url), String(x.id)]));
    const merged = await writeSignals(parameter, geography_id, signals, docIdByUrl, now);

    cellsProcessed++;
    signalsWritten += signals.length;
    figuresValidated += signals.filter((s) => s.figure).length;
    if (signals.length) process.stdout.write(`[signals] ${f} (+${signals.length}, total ${merged})\n`);
  });

  console.log(
    `[signals] done — ${cellsProcessed} cells, +${signalsWritten} signals ` +
    `(${figuresValidated} with verified figures, ${dropped} dropped by honesty validator)`,
  );
  if (callFailures) {
    console.warn(
      `[signals] WARNING — ${callFailures} of ${eligible.length} cells could not be extracted and were ` +
      `left untouched. Their signals are stale, not deleted. Re-run before shipping; a run with failures ` +
      `is a partial bake.`,
    );
  }
  return { cellsProcessed, signalsWritten, figuresValidated, dropped, callFailures };
}

async function writeSignals(
  parameter: string,
  geography_id: string,
  fresh: Signal[],
  docIdByUrl: Map<string, string>,
  now: number,
): Promise<number> {
  const fp = path.join(SIGNALS_DIR, `${parameter}__${geography_id}.json`);
  let existing: Signal[] = [];
  try { existing = JSON.parse(await fs.readFile(fp, "utf8")); } catch {/* none yet */}
  const merged = mergeSignals(Array.isArray(existing) ? existing : [], fresh, docIdByUrl, now);
  await fs.writeFile(fp, JSON.stringify(merged, null, 2) + "\n");
  return merged.length;
}

/**
 * Deterministic, LLM-free safety net: drop every signal whose source_url is no
 * longer in its cell's documents/ file. The full bake prunes orphans too, but
 * only for cells it successfully processes — if a docs refresh runs and a cell's
 * extraction fails (model error, killed run), its stale signals can outlive their
 * docs and break the `check-signals` build gate. This pass closes that hole over
 * ALL cells. Returns the number of orphaned signals removed.
 */
export async function pruneOrphanSignals(): Promise<{ cells: number; removed: number; repointed: number }> {
  let sigFiles: string[] = [];
  try { sigFiles = (await fs.readdir(SIGNALS_DIR)).filter((f) => f.endsWith(".json")); } catch { return { cells: 0, removed: 0, repointed: 0 }; }
  let cells = 0, removed = 0, repointed = 0;
  for (const f of sigFiles) {
    let signals: Signal[];
    try { signals = JSON.parse(await fs.readFile(path.join(SIGNALS_DIR, f), "utf8")); } catch { continue; }
    if (!Array.isArray(signals) || signals.length === 0) continue;
    let docIdByUrl = new Map<string, string>();
    try {
      const docs: DocumentItem[] = JSON.parse(await fs.readFile(path.join(DOCS_DIR, f), "utf8"));
      docIdByUrl = new Map(docs.map((d) => [normalizeUrl(String(d.url ?? "")), String(d.id ?? "")]));
    } catch { /* no docs file → all signals are orphans */ }
    // earth_obs signals are deterministic (no source document) — never orphans.
    const kept = signals.filter((s) => s.type === "earth_obs" || docIdByUrl.has(normalizeUrl(String(s.source_url ?? ""))));
    // A doc id is `<provider>-<hash-of-url>`, so the same article changes id when
    // a different provider surfaces it on the next ingest. The signal's real tie
    // is the URL, so re-point rather than leave a phantom id that fails the gate.
    let localRepointed = 0;
    for (const s of kept) {
      // earth_obs doc_ids are synthetic (`earthobs-<hash>`) — never repoint
      // them even if a corpus document happens to share the URL.
      if (s.type === "earth_obs") continue;
      const currentDocId = docIdByUrl.get(normalizeUrl(String(s.source_url ?? "")));
      if (currentDocId && s.doc_id !== currentDocId) {
        s.doc_id = currentDocId;
        localRepointed++;
      }
    }
    repointed += localRepointed;
    if (kept.length !== signals.length || localRepointed) {
      removed += signals.length - kept.length;
      cells++;
      await fs.writeFile(path.join(SIGNALS_DIR, f), JSON.stringify(kept, null, 2) + "\n");
    }
  }
  return { cells, removed, repointed };
}

// CLI shim.
if (import.meta.main) {
  const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
  // --prune-only: deterministic orphan sweep, no model calls. Cheap integrity guard
  // to run after any documents refresh so the check-signals build gate can't break.
  if (process.argv.includes("--prune-only")) {
    pruneOrphanSignals()
      .then((r) => console.log(`[signals] prune-only — removed ${r.removed} orphaned signal(s), re-pointed ${r.repointed} stale doc_id(s) across ${r.cells} cell(s)`))
      .catch((err) => { console.error("[signals] prune failed:", err); process.exit(1); });
  } else {
  runSignals({
    countries: arg("countries")?.split(",") ?? null,
    params: arg("params")?.split(",") ?? null,
    model: arg("model"),
    backend: process.argv.includes("--api") ? "api" : "cli",
    maxDocs: arg("max-docs") ? parseInt(arg("max-docs")!, 10) : undefined,
    concurrency: arg("concurrency") ? parseInt(arg("concurrency")!, 10) : undefined,
  }).catch((err) => {
    console.error("[signals] failed:", err);
    process.exit(1);
  });
  }
}
