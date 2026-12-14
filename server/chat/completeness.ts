// completeness.ts — deterministic answer-completeness assessment for the chat
// agent loop. Pure module: no I/O, no model calls; everything derives from the
// tool traffic the handler already observes (tool name + input + result +
// citations) and the final answer text.
//
// The user's demand: every SUBSTANTIVE chat answer must be data-oriented AND
// complete — related regulation, an investment/spend figure, and a
// "cómo mejorar" pilots closing — ENFORCED, not just suggested by the prompt.
// This module supplies the three pieces the enforcement loop needs:
//
//   1. ProvenanceTracker + recordToolOutcome(): classify every tool call and
//      every citation id it returned BY TOOL/DATASET OF ORIGIN (never by
//      citation-id prefix — id spelling is not governed; the dataset is).
//   2. assessCompleteness(): grade the final answer — is it substantive, and
//      which required ingredients (regulation / investment / pilots) are
//      cited, retrieved-but-uncited, missing, or genuinely n/a.
//      "n/a" means ONLY "there is no retrieval path left": every regulation
//      call came back empty, or (for investment) the screener came back empty
//      for this country AND no financing/spend id was returned AND the pillar
//      carries no governed spend metric. A call that ERRORED is never recorded
//      (handler skips is_error outcomes), so it grades "missing" and gets
//      retried — an outage must never read as "the corpus has nothing".
//   3. buildCompletenessInstruction(): the corrective user-turn that asks the
//      model for ONLY the missing additions (never a rewrite), plus
//      extractPilotsFence / synthesizePilotsBlock / duplicatesBase / isAckLike
//      helpers for validating and salvaging the delta turn.
//
// LANGUAGE INDEPENDENCE (hard rule): the chat mirrors the QUESTION's language —
// any language, not just es/en/pt. Nothing here string-matches the answer's
// prose. Detection keys on [[cite:id]] tokens, ```futuros:*``` fences, and
// SERVER-side provenance (tool names, dataset ids, registry labels — es/en by
// construction). The one deliberate exception is isAckLike(), which mirrors the
// handler's existing high-precision ES/EN/PT acknowledgment detector for the
// degenerate-delta salvage — same trade-off the handler already documents.
//
// ── Exports (wiring contract for handler.ts, next wave) ──────────────────────
//   type  IngredientClass, IngredientStatus, PresenceStatus, MissingKind
//   type  ProvenanceTracker, CompletenessReport, PilotsSpec
//   createTracker(): ProvenanceTracker
//   recordToolOutcome(tracker, toolName, input, result, citations): void
//       — call once per executed tool, right where the handler already calls
//         deps.onTool (same arguments; citations = outcome.citations).
//   assessCompleteness(answerText, tracker, {refused, truncated},
//                      spendMetricExists?): CompletenessReport
//       — call on the terminal answer; report.missing is the enforceable list
//         (empty unless substantive && !truncated).
//   buildCompletenessInstruction(report): string — English corrective user turn.
//   extractPilotsFence(text): PilotsSpec | null — server-side mirror of
//       ChatPilots.parsePilots (slug regex, cap 3, dedupe).
//   synthesizePilotsBlock(slugs): string — slugs-only ```futuros:pilots``` block
//       (no lead/why: the client renders localized defaults; the server must
//       never write user-language prose).
//   duplicatesBase(delta, base): boolean — ≥40% of delta's non-empty,
//       non-fence-delimiter trimmed lines appear verbatim in base.
//   isAckLike(text): boolean — local replica of handler.ts's private
//       isRevisionAck (REVISION_ACK_RE + apology-opener∧intent). handler.ts
//       does NOT export it; if it ever does, dedupe there.
//   citedIdsIn(text): Set<string> — distinct [[cite:id]] ids in a text.
//   SPEND_LABEL_RE — the spend/investment label detector, shared with
//       handler.ts's governed-metric-registry predicate (one definition).

import type { ChatCitation, ChatMode } from "./types.js";

/* ── classification ──────────────────────────────────────────────────────── */

export type IngredientClass =
  | "regulation"
  | "investment"
  | "cases"
  | "personas"
  | "elections"
  | "subnational"
  | "history"
  | "data_health"
  | "financing"
  | "pilots"
  | "other";

/** Statuses for the three ENFORCED ingredients. */
export type IngredientStatus = "cited" | "retrieved_uncited" | "missing" | "n/a";
/** Statuses for the discretionary (reported, not enforced) ingredient classes. */
export type PresenceStatus = "cited" | "retrieved" | "absent";
export type MissingKind = "regulation" | "investment" | "pilots";

/** Tool-key → ingredient class(es). Keys are `get_dataset:<dataset_id>` for the
 *  generic accessor and the bare tool name otherwise — classification is by
 *  TOOL/DATASET OF ORIGIN, never by citation-id prefix. `financing` is
 *  dual-classed: a financing instrument is both the financing ingredient and
 *  evidence of investment figures. */
const CLASS_BY_KEY: Record<string, IngredientClass[]> = {
  "get_dataset:regulation": ["regulation"],
  "get_dataset:regulation-observatory": ["regulation"],
  "get_dataset:regulation-icr": ["regulation"],
  // ACT-19: the flat instrument catalog and the article-level text. Both are
  // regulation EVIDENCE (naming the law, quoting the article settles the
  // ingredient) but neither is DATA_CORE: like the per-cell `regulation`
  // lookup they are lookups, and the prompt lists regulation lookups as NOT
  // full-picture, so one must never make a bare legal answer "substantive".
  "get_dataset:regulation-instruments": ["regulation"],
  "get_dataset:regulation-provisions": ["regulation"],
  // AI-law / data-protection / sandbox status IS regulation evidence: a cited
  // id from either settles the ingredient, and a non-empty call that yielded no
  // citable id grades "missing" so the correction round fetches the instrument
  // catalog. (frontier-* and democracy-resilience stay unclassed on purpose:
  // capacity/resilience indicators are neither regulation nor investment, and
  // classing them would make their mere retrieval mute an enforcement.)
  "get_dataset:ai-governance": ["regulation"],
  "get_dataset:ai-governance-country": ["regulation"],
  "get_dataset:financing": ["financing", "investment"],
  // The curated 29-indicator affordability panel the prompt's money-read bullet
  // teaches (fiscal balance, public debt, total investment, FDI…). EVERY id it
  // returns is investment evidence — not only the ones whose label happens to
  // match SPEND_LABEL_RE.
  "get_dataset:markets-screener": ["investment"],
  "get_dataset:cases": ["cases"],
  "get_dataset:case": ["cases"],
  "get_dataset:personas": ["personas"],
  "get_dataset:persona": ["personas"],
  "get_dataset:personas-readiness": ["personas"],
  "get_dataset:elections": ["elections"],
  "get_dataset:constitutional": ["elections"],
  "get_dataset:state-history": ["subnational"],
  "get_dataset:country-history": ["history"],
  get_data_health: ["data_health"],
  find_pilots: ["pilots"],
  // Both now return matched financing instruments with their ticket bounds, and
  // recommend_action returns ranked decision-makers. Without these classes the
  // telemetry kept reporting `financing: "absent"` and `personas: "absent"` on
  // exactly the money and decision-maker questions the corpus had answered.
  get_pilot: ["pilots", "financing"],
  recommend_action: ["pilots", "financing", "personas"],
  "get_dataset:pilots": ["pilots"],
  "get_dataset:pilot": ["pilots"],
};

/** Spend/investment label detector. Runs over SERVER-side registry labels
 *  (indicator labels / instrument names are es/en by construction of the baked
 *  corpus) — NEVER over user-language answer text. Exported because handler.ts
 *  runs the SAME regex over the governed metric registry for its spend-metric
 *  predicate; one definition, two readers. */
export const SPEND_LABEL_RE =
  /(gasto|inversi[oó]n|investment|expenditure|spending|presupuesto|budget|financi|capex|% del pib|of gdp)/i;

/** Same token faithfulness.ts scans for. Its CITE_RE is module-private (not
 *  exported), so this is a local replica. */
const CITE_RE = /\[\[cite:([a-zA-Z0-9_\-:.]+)\]\]/g;

/** Same slug shape ChatPilots.parsePilots accepts client-side. */
const PILOT_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

const ISO3_RE = /^[A-Za-z]{3}$/;
const PILLAR_RE = /^[a-z0-9-]{2,60}$/i;

/** Core data tools — at least one must have run for an answer to count as
 *  substantive (an answer with no retrieval behind it has nothing to enforce).
 *  Beyond these four, a `get_dataset` call counts as core ONLY when its
 *  dataset id is in DATA_CORE_DATASETS below — never blanket `get_dataset:*`:
 *  the F5 fix exists because grading pure entity lookups (`:persona`, `:case`…)
 *  substantive fenced them with pilots they never asked for. */
const CORE_TOOLS = new Set(["get_parameter_data", "compare_countries", "get_regional_pulse", "compute"]);

/** Indicator-bearing ANALYTIC datasets served through the generic accessor.
 *  An answer grounded in one of these is a data diagnosis (the frontier stack,
 *  the investment panel, the regulatory observatory, the resilience index) —
 *  the exact kind of question the depth contract covers — so a
 *  `get_dataset:<id>` call on this set is a core tool call. The F5 overshoot
 *  (only the four CORE_TOOLS counted) let "¿Quién lidera la región en cómputo
 *  e IA?" answered from frontier-* grade non-substantive: no pilots closing,
 *  no regulation/investment correction. Entity/lookup datasets (personas,
 *  cases, pilots, elections/constitutional, documents, history, pulse layers,
 *  positions) stay OUT — pinning a persona lookup non-substantive is the F5
 *  regression this set must not reintroduce. The PER-CELL lookup forms
 *  `regulation` (instrument catalog for one pillar/country) and
 *  `ai-governance-country` (one country's AI-law status) stay out for the
 *  same reason: the prompt explicitly lists "regulation lookups" as NOT
 *  full-picture ("answer exactly what was asked, at its natural size"), so a
 *  cited instrument list or a yes/no AI-law answer must never trigger the
 *  money-read continuation or a synthesized pilots fence. Their ANALYTIC
 *  siblings (regulation-icr, regulation-observatory, the ai-governance
 *  table) are diagnoses and stay in. Full-picture answers still enforce:
 *  their retrieval floor runs get_parameter_data (core) alongside the
 *  regulation lookup. */
export const DATA_CORE_DATASETS = new Set([
  "parameter-data", // same payload as the core get_parameter_data shortcut
  "frontier-ranking", // frontier-corpus coverage per country (97 indicators × 25)
  "frontier-country", // cited per-country frontier indicators (10 domains)
  "ai-governance", // AI-law / data-protection / sandbox status table (regional)
  "markets-screener", // the 29-indicator investment/macro panel
  "financing", // blended-finance / DFI instruments — the money read itself
  "regulation-observatory",
  "regulation-icr",
  "democracy-resilience", // Índice de Resiliencia Democrática composite
]);

/** Pillar fallback for DATA_CORE datasets whose inputs carry no pillar vote.
 *  Consulted ONLY when tool-input pillar votes are empty ("no other signal");
 *  one vote per called dataset, strict-max winner, tie → undefined. Each
 *  mapping is a deliberate choice:
 *  - frontier-ranking / frontier-country and the ai-governance table →
 *    innovacion-soberania-tecnologica: frontier-corpus coverage, the cited
 *    per-country frontier indicators and AI-law status are the tech-sovereignty
 *    read. The three metadata siblings added with the 2026-08 frontier rebuild
 *    (frontier-domain = what a domain can and cannot measure, frontier-gaps =
 *    the eight verdicts on indicators that no source publishes, frontier-sources
 *    = the licence/deep-link cards) are deliberately UNMAPPED and OUT of
 *    DATA_CORE_DATASETS: they carry no cited VALUE, so an answer resting on one
 *    of them is a statement about coverage, not a data diagnosis. Classing them
 *    core would fence "no source publishes installed FLOPs" — the honest answer
 *    — with pilots and a money read nobody asked for, and mapping them would let
 *    a ride-along lookup cast a pillar vote (or force a tie) against the dataset
 *    that actually anchors the answer.
 *  - regulation-observatory / regulation-icr → gobernanza-democratica: an
 *    observatory call WITHOUT a pillar filter is about the regulatory state
 *    itself — coverage, ICR.
 *  - democracy-resilience → gobernanza-democratica.
 *  - markets-screener / financing / parameter-data: deliberately UNMAPPED —
 *    they span every pillar; guessing one would steer the correction round's
 *    recommend_action to the wrong place.
 *  - the non-core lookups (regulation, ai-governance-country) are UNMAPPED:
 *    they can't make an answer substantive, and a mapping here would let a
 *    ride-along lookup cast a fallback vote (or force a tie) against the
 *    dataset that actually anchors the answer. */
export const DATASET_PILLAR: Record<string, string> = {
  "frontier-ranking": "innovacion-soberania-tecnologica",
  "frontier-country": "innovacion-soberania-tecnologica",
  "ai-governance": "innovacion-soberania-tecnologica",
  "regulation-observatory": "gobernanza-democratica",
  "regulation-icr": "gobernanza-democratica",
  "democracy-resilience": "gobernanza-democratica",
};

const DATASET_KEY_PREFIX = "get_dataset:";

/** Is this toolsCalled key a core retrieval? (one of the four core tools, or
 *  the generic accessor over a DATA_CORE dataset). */
function isCoreToolKey(key: string): boolean {
  if (CORE_TOOLS.has(key)) return true;
  return key.startsWith(DATASET_KEY_PREFIX) && DATA_CORE_DATASETS.has(key.slice(DATASET_KEY_PREFIX.length));
}

/** Fallback dominant pillar from DATASET_PILLAR over the called datasets —
 *  used only when the input-vote map is empty. */
function datasetFallbackPillar(tracker: ProvenanceTracker): string | undefined {
  const votes = new Map<string, number>();
  for (const key of tracker.toolsCalled) {
    if (!key.startsWith(DATASET_KEY_PREFIX)) continue;
    const pillar = DATASET_PILLAR[key.slice(DATASET_KEY_PREFIX.length)];
    if (pillar) bump(votes, pillar);
  }
  return dominant(votes);
}

/** Every tool key whose class list contains `cls` (used for "was this
 *  ingredient asked for at all", independent of WHICH dataset served it). */
function calledKeysOfClass(tracker: ProvenanceTracker, cls: IngredientClass): string[] {
  return [...tracker.toolsCalled].filter((k) => (CLASS_BY_KEY[k] ?? []).includes(cls));
}

/* ── tracker ─────────────────────────────────────────────────────────────── */

export interface ProvenanceTracker {
  /** citation id → the ingredient class(es) of the tool(s) that returned it. */
  idClasses: Map<string, Set<IngredientClass>>;
  /** Every pilot slug any pilots-class tool actually returned — the only slugs
   *  a ```futuros:pilots``` fence may legitimately name. */
  returnedPilotSlugs: Set<string>;
  /** Tool keys called: `get_dataset:<dataset_id>` or the bare tool name. */
  toolsCalled: Set<string>;
  /** ISO3 → number of tool INPUTS that named it. */
  countryVotes: Map<string, number>;
  /** pillar slug → number of tool INPUTS that named it. */
  pillarVotes: Map<string, number>;
  /** Tool keys whose call came back with nothing usable (zero
   *  records/instruments). READ by the regulation and investment grades: it is
   *  what separates "n/a" (asked successfully; the corpus has nothing here)
   *  from "missing" (never asked, or asked and it failed). The handler does NOT
   *  record is_error outcomes at all, so a transport/tool failure lands in
   *  "missing" — retried by the correction round — never in "n/a". */
  returnedEmpty: Set<string>;
}

export function createTracker(): ProvenanceTracker {
  return {
    idClasses: new Map(),
    returnedPilotSlugs: new Set(),
    toolsCalled: new Set(),
    countryVotes: new Map(),
    pillarVotes: new Map(),
    returnedEmpty: new Set(),
  };
}

/** The tool key a call is classified/recorded under. Exported because
 *  server/chat/empty-note.ts names the same key in the note the MODEL reads: the
 *  prose the model gets and the telemetry the platform records must agree about
 *  which call came back empty. */
export function toolKey(toolName: string, input: unknown): string {
  if (toolName === "get_dataset") {
    const id = String((input as Record<string, unknown> | null | undefined)?.dataset_id ?? "");
    return `get_dataset:${id}`;
  }
  return toolName;
}

const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

/** Harvest country/pillar votes from a tool INPUT (country, countries[],
 *  parameter, pillar). ISO3 normalized uppercase; pillar slugs lowercase. */
function harvestVotes(tracker: ProvenanceTracker, input: unknown): void {
  if (!input || typeof input !== "object") return;
  const a = input as Record<string, unknown>;
  const isos: string[] = [];
  if (typeof a.country === "string") isos.push(a.country);
  if (Array.isArray(a.countries)) for (const c of a.countries) if (typeof c === "string") isos.push(c);
  for (const raw of isos) {
    const iso = raw.trim().toUpperCase();
    if (ISO3_RE.test(iso)) bump(tracker.countryVotes, iso);
  }
  for (const key of ["parameter", "pillar"]) {
    const v = a[key];
    if (typeof v !== "string") continue;
    const slug = v.trim().toLowerCase();
    if (PILLAR_RE.test(slug)) bump(tracker.pillarVotes, slug);
  }
}

/** Walk a result JSON collecting every `slug` string field (pilots-class tools
 *  only — the slugs a futuros:pilots fence may name). Same JSON-walking style
 *  as faithfulness.collectReturnedIds. */
function harvestSlugs(node: unknown, out: Set<string>): void {
  if (Array.isArray(node)) {
    for (const x of node) harvestSlugs(x, out);
    return;
  }
  if (!node || typeof node !== "object") return;
  const o = node as Record<string, unknown>;
  if (typeof o.slug === "string" && PILOT_SLUG_RE.test(o.slug.trim())) out.add(o.slug.trim());
  for (const v of Object.values(o)) harvestSlugs(v, out);
}

/** Walk a result JSON for {label|name, citation_id|c} objects whose label
 *  matches the spend regex — those citation ids classify as `investment`
 *  wherever they came from (a spend indicator inside get_parameter_data is
 *  investment evidence even though the tool itself is unclassified). */
function harvestSpendIds(node: unknown, out: Set<string>): void {
  if (Array.isArray(node)) {
    for (const x of node) harvestSpendIds(x, out);
    return;
  }
  if (!node || typeof node !== "object") return;
  const o = node as Record<string, unknown>;
  const label = typeof o.label === "string" ? o.label : typeof o.name === "string" ? o.name : null;
  const id = typeof o.citation_id === "string" ? o.citation_id : typeof o.c === "string" ? o.c : null;
  if (label && id && SPEND_LABEL_RE.test(label)) out.add(id);
  for (const v of Object.values(o)) harvestSpendIds(v, out);
}

/** The array fields a successful tool result carries its payload in. */
const PAYLOAD_ARRAY_KEYS = [
  "records",
  "instruments",
  "indicators",
  "items",
  "pilots",
  "rows",
  "hits",
  "discoveries",
];

/** Did the call come back with nothing usable? (error result, or the arrays a
 *  successful result would carry are empty). Feeds `returnedEmpty`, which turns
 *  a later "missing" verdict into "n/a" — asked, but the corpus has nothing.
 *  Looks inside `record` too: get_dataset's cell mode wraps its payload there
 *  (`{dataset, record:{…, indicators: []}}`) while index mode is flat.
 *
 *  Exported so server/chat/empty-note.ts decides "is this empty?" with THIS
 *  predicate and not a second one of its own: the note the model reads and the
 *  ticket the platform files have to mean the same thing by "empty". */
export function isEmptyResult(result: unknown): boolean {
  if (result == null) return true;
  if (typeof result !== "object") return false;
  const r = result as Record<string, unknown>;
  if (r.error) return true;
  if (typeof r.total_matches === "number") return r.total_matches === 0;
  for (const scope of [r, r.record]) {
    if (!scope || typeof scope !== "object") continue;
    const s = scope as Record<string, unknown>;
    for (const k of PAYLOAD_ARRAY_KEYS) if (Array.isArray(s[k])) return (s[k] as unknown[]).length === 0;
  }
  return false;
}

function addIdClass(tracker: ProvenanceTracker, id: string, cls: IngredientClass): void {
  let set = tracker.idClasses.get(id);
  if (!set) {
    set = new Set();
    tracker.idClasses.set(id, set);
  }
  set.add(cls);
}

/** Record one executed tool call. Call with the SAME arguments the handler
 *  already threads to deps.onTool: (name, input, outcome.result,
 *  outcome.citations). Never throws on malformed shapes. */
export function recordToolOutcome(
  tracker: ProvenanceTracker,
  toolName: string,
  input: unknown,
  result: unknown,
  citations: ReadonlyArray<ChatCitation | null | undefined>,
): void {
  const key = toolKey(toolName, input);
  tracker.toolsCalled.add(key);
  harvestVotes(tracker, input);
  if (isEmptyResult(result)) tracker.returnedEmpty.add(key);

  const classes = CLASS_BY_KEY[key] ?? [];
  if (classes.includes("pilots")) harvestSlugs(result, tracker.returnedPilotSlugs);

  // Spend-labeled ids are investment evidence regardless of the tool of origin.
  const spendIds = new Set<string>();
  harvestSpendIds(result, spendIds);
  for (const id of spendIds) addIdClass(tracker, id, "investment");

  const effective: IngredientClass[] = classes.length ? classes : ["other"];
  for (const c of citations) {
    if (!c || !c.id) continue;
    for (const cls of effective) addIdClass(tracker, c.id, cls);
  }
}

/* ── assessment ──────────────────────────────────────────────────────────── */

export interface CompletenessReport {
  /** True when the answer is a substantive data answer worth enforcing:
   *  ≥2 distinct [[cite:]] ids ∧ no futuros:clarify fence ∧ not refused ∧ a
   *  core retrieval ran (CORE_TOOLS or get_dataset over a DATA_CORE dataset)
   *  ∧ a strictly-dominant pillar is derivable from votes or DATASET_PILLAR. */
  substantive: boolean;
  regulation: IngredientStatus;
  investment: IngredientStatus;
  /** "model" = the answer carries a parseable futuros:pilots fence naming ≥1
   *  slug a pilots-class tool actually returned; else "missing". */
  pilots: "model" | "missing";
  /** Discretionary classes: reported for observability, never enforced. */
  ingredients: Partial<Record<IngredientClass, PresenceStatus>>;
  /** Enforceable gaps ONLY — empty unless substantive && !truncated; never
   *  contains an "n/a" ingredient. A "retrieved_uncited" ingredient IS listed
   *  (enforcement = cite what was already retrieved; the instruction differs). */
  missing: MissingKind[];
  /** Strictly-dominant country/pillar across tool inputs (ties → undefined). */
  target: { country?: string; pillar?: string };
}

/** Distinct [[cite:id]] ids in a text. */
export function citedIdsIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(new RegExp(CITE_RE.source, "g"))) out.add(m[1]);
  return out;
}

/** Strict-max winner of a vote map; undefined on empty or tie. */
function dominant(votes: Map<string, number>): string | undefined {
  let best: string | undefined;
  let bestN = 0;
  let tied = false;
  for (const [k, n] of votes) {
    if (n > bestN) {
      best = k;
      bestN = n;
      tied = false;
    } else if (n === bestN) {
      tied = true;
    }
  }
  return tied ? undefined : best;
}

function idsOfClass(tracker: ProvenanceTracker, cls: IngredientClass): Set<string> {
  const out = new Set<string>();
  for (const [id, classes] of tracker.idClasses) if (classes.has(cls)) out.add(id);
  return out;
}

const DISCRETIONARY: IngredientClass[] = [
  "cases",
  "personas",
  "elections",
  "subnational",
  "history",
  "data_health",
  "financing",
];

/** Which ingredients this answer MODE enforces (ACT-15 + ACT-22).
 *
 *  `full` is the product default: the thorough first-shot answer. It and the
 *  Deep Briefing enforce the regulatory frame, the money read and the
 *  improvement close. `brief` is the explicit short tier: enforcing regulation
 *  and the money read there is exactly what inflates it, and the investment
 *  enforcement is also the mechanism that pushed an off-topic markets-screener
 *  figure into every substantive answer. So a brief enforces ONLY the
 *  improvement close. Grading is UNAFFECTED by mode: the report still reports
 *  the true status of every ingredient, so telemetry stays comparable across
 *  modes; only the enforceable `missing` list narrows. */
const ENFORCED_BY_MODE: Record<ChatMode, ReadonlySet<MissingKind>> = {
  brief: new Set<MissingKind>(["pilots"]),
  full: new Set<MissingKind>(["regulation", "investment", "pilots"]),
  briefing: new Set<MissingKind>(["regulation", "investment", "pilots"]),
};

/** Grade the terminal answer against the tracked provenance. Pure. */
export function assessCompleteness(
  answerText: string,
  tracker: ProvenanceTracker,
  flags: { refused: boolean; truncated: boolean; mode?: ChatMode; clarified?: boolean },
  spendMetricExists?: (pillar: string) => boolean,
): CompletenessReport {
  const cited = citedIdsIn(answerText);
  // Input votes first; DATASET_PILLAR only when NO input ever named a pillar —
  // an explicit pillar/parameter argument (even a tied one) always outranks a
  // dataset's default, and a tie stays "no dominant pillar", not a guess.
  const pillar =
    tracker.pillarVotes.size === 0 ? datasetFallbackPillar(tracker) : dominant(tracker.pillarVotes);
  const country = dominant(tracker.countryVotes);

  const coreToolCalled = [...tracker.toolsCalled].some(isCoreToolKey);
  // The handler may have already normalized a clarify fence to prose (an
  // option-less specifying question renders as text, see clarify.ts), so the
  // fence is not always still in the text — it passes the fact through.
  const hasClarify = flags.clarified === true || /```futuros:clarify/.test(answerText);
  const substantive =
    cited.size >= 2 && !hasClarify && !flags.refused && coreToolCalled && pillar !== undefined;

  // ── regulation ──
  // Cited ids decide FIRST: a regulation id in the answer proves the ingredient
  // is there no matter which regulation dataset served it (regulation /
  // regulation-observatory / regulation-icr all class `regulation`).
  const regIds = idsOfClass(tracker, "regulation");
  const regKeys = calledKeysOfClass(tracker, "regulation");
  let regulation: IngredientStatus;
  if ([...regIds].some((id) => cited.has(id))) regulation = "cited";
  else if (regIds.size > 0) regulation = "retrieved_uncited";
  // Asked (successfully) and the corpus came back empty on every regulation
  // call → nothing to enforce. An ERRORED call never reaches the tracker (the
  // handler skips recording is_error outcomes), so it grades "missing" and the
  // correction round retries it — which is the right move for a transient fail.
  else if (regKeys.length > 0 && regKeys.every((k) => tracker.returnedEmpty.has(k))) regulation = "n/a";
  else regulation = "missing";

  // ── investment ──
  // markets-screener covers all 25 countries, so the money read is retrievable
  // whenever a country is known: "n/a" is reserved for the case where no path
  // exists — the screener already came back empty for this country, no
  // financing/spend id was returned, and the pillar carries no governed spend
  // metric (or the registry was unreadable, in which case we suppress rather
  // than enforce on a guess).
  const invIds = idsOfClass(tracker, "investment");
  const screenerViable =
    country !== undefined && !tracker.returnedEmpty.has("get_dataset:markets-screener");
  const spendMetricViable = pillar !== undefined && spendMetricExists ? spendMetricExists(pillar) : false;
  let investment: IngredientStatus;
  if ([...invIds].some((id) => cited.has(id))) investment = "cited";
  else if (invIds.size > 0) investment = "retrieved_uncited";
  else if (screenerViable || spendMetricViable) investment = "missing";
  else investment = "n/a";

  // ── pilots ──
  const fence = extractPilotsFence(answerText);
  const pilots: "model" | "missing" =
    fence && fence.pilots.some((p) => tracker.returnedPilotSlugs.has(p.slug)) ? "model" : "missing";

  // ── discretionary ingredients ──
  const ingredients: Partial<Record<IngredientClass, PresenceStatus>> = {};
  for (const cls of DISCRETIONARY) {
    const ids = idsOfClass(tracker, cls);
    ingredients[cls] =
      [...ids].some((id) => cited.has(id)) ? "cited" : ids.size > 0 ? "retrieved" : "absent";
  }

  // ── enforceable gaps ── (never n/a; nothing enforced on a truncated answer —
  // the budget that cut it would cut the delta turn too; narrowed by the answer
  // mode per ENFORCED_BY_MODE, which is how a brief stays a brief)
  const enforced = ENFORCED_BY_MODE[flags.mode ?? "full"] ?? ENFORCED_BY_MODE.full;
  const missing: MissingKind[] = [];
  if (substantive && !flags.truncated) {
    if (regulation === "missing" || regulation === "retrieved_uncited") missing.push("regulation");
    if (investment === "missing" || investment === "retrieved_uncited") missing.push("investment");
    if (pilots === "missing") missing.push("pilots");
  }

  return {
    substantive,
    regulation,
    investment,
    pilots,
    ingredients,
    missing: missing.filter((k) => enforced.has(k)),
    target: { ...(country ? { country } : {}), ...(pillar ? { pillar } : {}) },
  };
}

/* ── pilots fence: parse + synthesize ────────────────────────────────────── */

export interface PilotsSpec {
  lead?: string;
  pilots: { slug: string; why?: string }[];
}

/** Parse one JSON body with ChatPilots.parsePilots semantics: slug regex, cap
 *  3, dedupe; lead/why optional plain text. Null unless ≥1 plausible slug. */
function parsePilotsJson(json: string): PilotsSpec | null {
  try {
    const o = JSON.parse(json) as { lead?: unknown; pilots?: unknown };
    const seen = new Set<string>();
    const pilots: PilotsSpec["pilots"] = [];
    for (const p of Array.isArray(o.pilots) ? o.pilots : []) {
      if (pilots.length >= 3) break;
      if (typeof p !== "object" || p === null) continue;
      const { slug, why } = p as { slug?: unknown; why?: unknown };
      if (typeof slug !== "string" || !PILOT_SLUG_RE.test(slug.trim()) || seen.has(slug.trim())) continue;
      seen.add(slug.trim());
      pilots.push({
        slug: slug.trim(),
        why: typeof why === "string" && why.trim() ? why.trim() : undefined,
      });
    }
    if (!pilots.length) return null;
    return {
      lead: typeof o.lead === "string" && o.lead.trim() ? o.lead.trim() : undefined,
      pilots,
    };
  } catch {
    return null;
  }
}

/** First parseable ```futuros:pilots``` fence in the text (the client renders
 *  each fence independently; assessment needs only that one valid fence with a
 *  legitimately-returned slug exists). Null when no fence parses. */
export function extractPilotsFence(text: string): PilotsSpec | null {
  for (const m of text.matchAll(/```futuros:pilots\s*([\s\S]*?)```/g)) {
    const spec = parsePilotsJson(m[1].trim());
    if (spec) return spec;
  }
  return null;
}

/** Slugs-only ```futuros:pilots``` block — NO lead, NO why: the client renders
 *  localized defaults, and the server must never write user-language prose.
 *  Validates/dedupes/caps like parsePilots so the emitted block always parses.
 *  Returns "" when no slug survives validation. */
export function synthesizePilotsBlock(slugs: string[]): string {
  const seen = new Set<string>();
  const pilots: Array<{ slug: string }> = [];
  for (const raw of slugs) {
    if (pilots.length >= 3) break;
    if (typeof raw !== "string") continue;
    const slug = raw.trim();
    if (!PILOT_SLUG_RE.test(slug) || seen.has(slug)) continue;
    seen.add(slug);
    pilots.push({ slug });
  }
  if (!pilots.length) return "";
  return "```futuros:pilots\n" + JSON.stringify({ pilots }) + "\n```";
}

/* ── corrective instruction ──────────────────────────────────────────────── */

/** Build the corrective user turn for the delta pass. English text — the model
 *  answers in the ANSWER's language regardless (the instruction says so), which
 *  keeps this server module free of user-language prose. Lists ONLY the missing
 *  pieces, each with the exact tool call to make; "retrieved_uncited" pieces
 *  are told to use the results already returned, not to re-call the tool.
 *
 *  The tool calls named here MIRROR the prompt's retrieval floor (prompt.ts §
 *  Tool strategy): regulation via `get_dataset dataset_id=regulation`, the money
 *  read via `get_dataset dataset_id=markets-screener`, the closing via
 *  `recommend_action`. A correction turn that steered somewhere else would teach
 *  the model a second, conflicting retrieval habit. */
export function buildCompletenessInstruction(report: CompletenessReport, problem?: string): string {
  const iso = report.target.country ?? "<ISO3>";
  const pillar = report.target.pillar ?? "<pillar>";
  // The user's own words for what they are trying to solve. Threaded into
  // recommend_action/find_pilots so the closing matches THEIR problem, not the
  // pillar average (a Mexican technology minister asking about datacentres and
  // firm power must not be closed with an indigenous-language tutor). Quotes
  // and newlines are stripped so the instruction stays one clean line.
  const need = (problem ?? "").replace(/["\n\r]+/g, " ").trim().slice(0, 160);
  const parts: string[] = [
    "Your previous answer is complete and correct as far as it goes, and it must be kept EXACTLY as written — do not repeat it, do not restate it, do not rewrite any part of it. It is only missing the following required element(s). Produce ONLY the additions:",
  ];
  let n = 0;
  if (report.missing.includes("regulation")) {
    n += 1;
    parts.push(
      report.regulation === "retrieved_uncited"
        ? `${n}. Related regulation: using the regulation results already returned above — do not re-call the tool — add 1-2 sentences naming the most relevant legal instrument(s), each figure/claim tagged with its returned [[cite:id]].`
        : `${n}. Related regulation: call get_dataset dataset_id=regulation parameter=${pillar} country=${iso}, then add 1-2 sentences naming the most relevant legal instrument(s), each tagged with the [[cite:id]] the tool returns.`,
    );
  }
  if (report.missing.includes("investment")) {
    n += 1;
    parts.push(
      report.investment === "retrieved_uncited"
        ? `${n}. Investment/spend: using the spend, screener or financing results already returned above — do not re-call the tool — add one sentence with the concrete spend/investment figure, tagged with its returned [[cite:id]].`
        : `${n}. Investment/spend: call get_dataset dataset_id=markets-screener country=${iso} — the curated investment panel (total investment, FDI, fiscal balance, public debt, each with value, year and citation) — and add one sentence on what ${iso} spends or can afford here, tagged with the [[cite:id]] the tool returns. Only if the pillar's OWN spend metric is what the sentence needs, fall back to resolve_metric query="gasto ${pillar}" pillar=${pillar} and then get_parameter_data or compute for ${iso}.`,
    );
  }
  if (report.missing.includes("pilots")) {
    n += 1;
    parts.push(
      `${n}. How to improve: call recommend_action country=${iso} pillar=${pillar}${need ? ` problem="${need}"` : ""} (or find_pilots country=${iso} parameter=${pillar}${need ? ` query="${need}"` : ""}), then close with a fenced \`\`\`futuros:pilots block whose JSON is {"pilots":[{"slug":"..."}]} naming 1-3 slugs the tool actually returned — never an invented slug. Pick the pilots that attack the problem the user actually raised, not merely ones that share the pillar; if none does, say so in one clause instead of recommending an ill-fitting pilot. Where the tool returns decision_makers, name the OFFICE that controls the lever (institution + cargo) in the same closing line, and the person only when that row's \`currency\` is \`recent\`.`,
    );
  }
  parts.push(
    "Respond with ONLY the additional sentences and block, in the same language as your answer — never an acknowledgment, never a restatement.",
  );
  return parts.join("\n");
}

/* ── delta validation helpers ────────────────────────────────────────────── */

/** True when ≥40% of delta's non-empty, non-fence-delimiter trimmed lines
 *  appear verbatim (as trimmed lines) in base — the delta re-answered instead
 *  of appending. Fence DELIMITER lines (```futuros:* openers, closing ```) are
 *  structure that matches the base by construction — every closer is "```" and
 *  every pilots opener is "```futuros:pilots" — so counting them as content
 *  discarded exactly the demanded corrected-fence delta (2 delimiter lines
 *  alone cross 40% of a short delta). Fence BODY lines still count: an
 *  identically re-emitted JSON body IS a re-answer. An empty / delimiter-only
 *  delta duplicates nothing (false); the caller handles emptiness. */
export function duplicatesBase(delta: string, base: string): boolean {
  const deltaLines = delta
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("```"));
  if (!deltaLines.length) return false;
  const baseLines = new Set(base.split("\n").map((l) => l.trim()).filter(Boolean));
  const dup = deltaLines.filter((l) => baseLines.has(l)).length;
  return dup / deltaLines.length >= 0.4;
}

// Local replicas of handler.ts's private acknowledgment detectors (handler does
// NOT export REVISION_ACK_RE / isRevisionAck; if it does, delete these and
// import instead). Semantics kept byte-identical.
const ACK_RE =
  /\b(you'?re right|you are right|tienes raz[oó]n|ten[eé]s raz[oó]n|voc[eê]s?\s*tem raz[aã]o|tem raz[aã]o)\b/iu;
const APOLOGY_OPENER_RE =
  /^["'“¡¿(\s]*(?:(?:mis\s+)?disculpas|mil\s+desculpas|disculp[ae]\w*|perd[oó]n\w*|lo\s+siento|sinto\s+muito|pe[çc]o\s+desculpas?|desculp[ae]\w*|entendido|comprendido|entendi|compreendi|understood|i\s+understand|(?:i\s+)?apologi[sz]e|my\s+apologies|i'?m\s+sorry|sorry)\b/iu;
const INTENT_RE =
  /\b(?:re-?\s?(?:verific\w*|verify\w*|check\w*|examin\w*|escrib\w*|escrev\w*|visar\w*|sourc\w*)|reescrib\w*|reescrev\w*|rewrit\w*|correg\w*|corrig\w*)\b/iu;

/** A delta that acknowledges the instruction instead of adding content —
 *  "You're right…" family anywhere, or apology/compliance opener + redo-intent. */
export function isAckLike(text: string): boolean {
  return ACK_RE.test(text) || (APOLOGY_OPENER_RE.test(text) && INTENT_RE.test(text));
}
