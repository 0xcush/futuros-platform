// faithfulness.ts — claim-level grounding verification for the data assistant.
//
// The existing eval (scripts/chat-eval.ts) checks that cited ids RESOLVE — that
// the model didn't invent a citation id. That is necessary but not sufficient:
// a model can attach a real, resolvable id to a claim the source doesn't
// actually support ("citation hallucination" / mis-attribution). The frontier
// systems (Perplexity, Claude, AlphaSense, RAGAS/FActScore) guard this with
// CLAIM-LEVEL faithfulness: decompose the answer, then verify each claim against
// the evidence actually retrieved. This module is that verifier.
//
// Two halves:
//   - extractClaims(): pure, deterministic — splits an answer into cited claims
//     (sentences carrying ≥1 [[cite:id]]) and flags material figures that appear
//     with NO citation (the recall side). No network, fully unit-testable.
//   - judgeClaims(): a few-shot LLM-as-judge (FaithJudge) that grades each cited
//     claim SUPPORTED / PARTIAL / UNSUPPORTED against the evidence digest the
//     model saw. Few-shot (not zero-shot) per the research: materially higher
//     agreement with human faithfulness labels.
//
// Used by scripts/chat-faithfulness.ts. Kept in server/chat (not scripts) so the
// pure half is covered by `bun test server/chat` and the judge can later power a
// runtime self-check if we choose to.

import { createChatClient, followupModel } from "./provider.js";
import type { ChatLang } from "./types.js";

const CITE_RE = /\[\[cite:([a-zA-Z0-9_\-:.]+)\]\]/g;

export interface CitedClaim {
  /** The sentence text, with [[cite:id]] tokens stripped for readability. */
  text: string;
  /** Citation ids referenced within this sentence. */
  ids: string[];
}

export interface ClaimExtraction {
  cited: CitedClaim[];
  /** Material figures (percentages, decimals, large numbers — not bare years)
   *  appearing OUTSIDE any cited sentence: candidate ungrounded claims. */
  uncitedFigures: string[];
  figureCount: number;
}

/** Reduce an answer to its PROSE for grounding checks. Removes, in order:
 *   1. paired ```futuros:viz …``` blocks and generic ``` … ``` blocks — viz
 *      datapoints are verified by `extractVizClaims` (id membership + value
 *      match against the source), so the prose scan must not double-count their
 *      JSON numbers; here we judge the PROSE answer;
 *   2. a DANGLING/unclosed trailing fence — a max_tokens-truncated answer ends
 *      inside an open ```futuros:viz / ```futuros:pilots block, so its JSON
 *      numbers would otherwise survive and be miscounted as "uncited figures".
 *      After (1) removes every CLOSED fence, any ``` left is by definition
 *      unclosed, so this safely runs to end-of-string;
 *   3. whole GFM table rows — `tableClaims` (below) owns them: it harvests each
 *      cited cell as a grounded claim AND each uncited material cell as an
 *      uncited figure, so the prose scan must not see the row at all. A row is a
 *      leading `|` plus at least one interior `|` — the SAME predicate
 *      `tableClaims` uses. They MUST agree: GFM lets a row omit its trailing
 *      pipe, so the stricter `| … |` shape would leak such a row into the prose
 *      scan while tableClaims still harvested it — counting the cell twice.
 *      With one shared predicate every table cell is counted exactly once. */
export function stripViz(text: string): string {
  return text
    .replace(/```futuros:viz[\s\S]*?```/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/```[\w:]*[\s\S]*$/i, " ")
    .replace(/^[ \t]*\|.*\|.*$/gm, " ");
}

/** A "material" figure worth a citation: a percentage, a decimal, or a number
 *  with ≥4 digits — but NOT a bare 1900-2099 year (years are context, not the
 *  claim), and NOT a version / identifier / ratio token that only looks numeric
 *  (`v2.0`, `GPT-4.1`, `2.5x`). Returns the matched figure strings. */
export function materialFigures(s: string): string[] {
  const out: string[] = [];
  // percentages and decimals: 97, 97.1, 43,8%, 12.5 %
  const re = /\d{1,3}(?:[.,]\d+)?\s*%|\d+[.,]\d+|\d{4,}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    const tok = m[0].trim();
    const start = m.index;
    const end = m.index + m[0].length;
    const before = start > 0 ? s[start - 1] : "";
    const after = end < s.length ? s[end] : "";
    // version/identifier guard: a genuine figure is not glued to a letter/digit
    // (a trailing "x" multiplier like 2.5x, a leading tag like v2.0), nor
    // prefixed like a model name (GPT-4.1 — a letter, then a hyphen, then digits).
    if (/[A-Za-z0-9]/.test(before) || /[A-Za-z0-9]/.test(after)) continue;
    if (before === "-" && start >= 2 && /[A-Za-z]/.test(s[start - 2])) continue;
    // legal-instrument identifiers are names, not statistics: "Ley 31814",
    // "PL 2338", "Lei 14.129", "DS 115", "Resolución 1523", "N° 27.401" carry
    // no measurable claim, so they never need a citation of their own.
    const lead = s.slice(Math.max(0, start - 14), start);
    if (/(?:\b(?:ley|lei|law|bill|pl|ds|dl|decreto|resoluci[oó]n|resolu[çc][aã]o|norma|nom|acuerdo|hs)|n[°º]|no\.)\s*$/i.test(lead)) continue;
    // exclude a bare 4-digit year
    if (/^\d{4}$/.test(tok)) {
      const y = Number(tok);
      if (y >= 1900 && y <= 2099) continue;
    }
    out.push(tok);
  }
  return out;
}

/** Split into sentences, keeping [[cite:id]] tokens attached to their sentence.
 *  Tuned for ES/EN/PT: break on . ! ? followed by whitespace + an uppercase /
 *  digit / opening-punctuation start, and on hard newlines / list bullets.
 *  `\p{Lu}` (not a hand-rolled A-Z class) so PT/FR capitals (À Â Ã Ç Ê Ô Õ)
 *  break too, and a digit start ("… [[cite:a]]. 45% de los hogares…") breaks —
 *  otherwise the two sentences fuse and a cite in the first half shields an
 *  uncited figure in the second from the uncited-figure scan. */
function sentences(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?])\s+(?=[\p{Lu}0-9¿¡"“•\-*])/u)
    .map((s) => s.replace(/^[\s•\-*]+/, "").trim())
    .filter((s) => s.length > 0);
}

/** Strip markdown emphasis / code markers so a cell like `**81,4**` is judged
 *  on its readable text. Does not strip letters or digits. Pure. */
function stripMarkdownMarkers(s: string): string {
  return s.replace(/[*_`~]/g, "").replace(/\s+/g, " ").trim();
}

/** True when `s` is only a source/attribution parenthetical
 *  (`(World Bank Open Data, 2024)`). Those are not claims. Pure. */
export function isPureSourceParenthetical(s: string): boolean {
  return /^\([^)]*\)\.?$/.test(s.trim());
}

/** Table "Fuente" column cells: a publisher name with no proposition and no
 *  figure (`World Bank`, `UNESCO UIS`). Same harness noise as a source
 *  parenthetical — not a claim. Pure. */
export function isSourceLabelFragment(s: string): boolean {
  const t = stripMarkdownMarkers(s).trim();
  if (!t || materialFigures(t).length > 0) return false;
  if (isPureSourceParenthetical(t)) return true;
  if (t.length > 48 || /[.!?…]/.test(t)) return false;
  return /^(World Bank|Banco Mundial|UNESCO(?:\s+UIS)?|IMF|FMI|CEPAL|OCDE|OECD|OPS(?:\/PAHO)?|PAHO|Our World in Data|OWID|INE(?:\s+Paraguay)?|BOOST|EdStats(?:\s*\/\s*World Bank)?|BID|IDB|OpenAlex|TeleGeography|World Bank HCI|World Bank HLOS|World Bank \/ UNESCO)([\s·\-/,].*)?$/iu.test(
    t,
  );
}

/** A cited unit worth judging: non-empty, has ≥1 letter after markdown strip,
 *  and is not a bare source parenthetical / Fuente-column label. Figure-only
 *  fragments (`**81,4**`) fail this — tableClaims prefixes the row label so
 *  the ROW still yields a claim. Pure. */
export function isKeepableClaimText(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (isSourceLabelFragment(t)) return false;
  const stripped = stripMarkdownMarkers(t);
  if (!stripped) return false;
  return /\p{L}/u.test(stripped);
}

/** Drop empty / fragment / parenthetical claim units, then merge exact
 *  duplicates (same normalized text + same id set). Pure. */
export function refineCitedClaims(cited: CitedClaim[]): {
  kept: CitedClaim[];
  dropped: CitedClaim[];
} {
  const dropped: CitedClaim[] = [];
  const keptRaw: CitedClaim[] = [];
  for (const c of cited) {
    if (isKeepableClaimText(c.text)) keptRaw.push(c);
    else dropped.push(c);
  }
  const seen = new Set<string>();
  const kept: CitedClaim[] = [];
  for (const c of keptRaw) {
    const key = `${c.text.replace(/\s+/g, " ").trim().toLowerCase()}||${[...c.ids].sort().join("\0")}`;
    if (seen.has(key)) {
      dropped.push(c);
      continue;
    }
    seen.add(key);
    kept.push(c);
  }
  return { kept, dropped };
}

/** Claims carried by GFM table cells. `stripViz` strips whole table rows before
 *  the prose scan, so this scan is the ONLY one that sees them — it must account
 *  for every cell exactly once, in both directions:
 *    - a cell like `| 78,3 [[cite:wb-…]] |` IS a grounded claim: its figure
 *      traces to a source, so it counts toward claims / sources / traceable;
 *    - the ROW is the citation unit: a numeric cell with no cite of its own
 *      inherits every id cited anywhere in its row. The common "one trailing
 *      cite covers the row" shape (`| CRI | 97.1% | 2024 [[cite:a]] |`) must
 *      read as grounded, not as N uncited figures — that false positive is what
 *      made the trust panel report "cifras sin fuente" on well-cited tables;
 *    - a material-figure cell in a row with ZERO cites anywhere violates the
 *      prompt contract ("Every number still carries its [[cite:id]]" — table
 *      cells included) and counts as an uncited figure (deduped per cell).
 *      Without this, a comparison table — the mandated format for 3+ country
 *      comparisons, and the answer's main numeric payload — could ship fully
 *      unsourced while the confidence chip still read Alta from two cited
 *      prose sentences alongside it.
 *  Label cells carry no figure and bare years are excluded by materialFigures,
 *  so a well-formed cited table contributes nothing to uncitedFigures. Skips the
 *  separator row and any fenced block. Pure.
 *
 *  When a cited/inherited cell has no letters of its own (bare figure, markdown
 *  figure), the row label is prefixed so the claim unit is the row — not a
 *  fragment that refineCitedClaims would drop. Empty cells and pure source
 *  parentheticals are never emitted. */
function tableClaims(answer: string): { cited: CitedClaim[]; uncitedFigures: string[] } {
  const cited: CitedClaim[] = [];
  const uncitedFigures: string[] = [];
  // Drop fenced blocks first (a viz JSON line can legitimately start with '|').
  const noFences = answer
    .replace(/```futuros:viz[\s\S]*?```/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/```[\w:]*[\s\S]*$/i, " ");
  for (const raw of noFences.split("\n")) {
    const line = raw.trim();
    // A table row: starts with '|' and has ≥1 interior '|'. Skip the |---|:-:| rule.
    if (!line.startsWith("|") || !line.slice(1).includes("|")) continue;
    if (/^\|?[\s:|-]+\|[\s:|-]*$/.test(line) && line.includes("-")) continue;
    const cells = line.replace(/^\||\|$/g, "").split("|");
    const rowIds = [...new Set([...line.matchAll(CITE_RE)].map((m) => m[1]))];
    const rowLabel = (cells[0] ?? "").replace(CITE_RE, "").replace(/\s+/g, " ").trim();
    for (const cell of cells) {
      const ids = [...cell.matchAll(CITE_RE)].map((m) => m[1]);
      const clean = cell.replace(CITE_RE, "").replace(/\s+/g, " ").trim();
      if (!clean || isSourceLabelFragment(clean)) {
        // Empty / attribution-only cells are not claims. Their cites still
        // populate rowIds for sibling numeric cells above.
        continue;
      }
      const ownIds = [...new Set(ids)];
      const claimIds = ownIds.length > 0 ? ownIds : rowIds.length > 0 && materialFigures(clean).length > 0 ? rowIds : null;
      if (!claimIds) {
        if (rowIds.length === 0) uncitedFigures.push(...new Set(materialFigures(clean)));
        continue;
      }
      // Bare figures (`81,4`, `**97.1%**`) get the row label so the unit has
      // letters and survives refineCitedClaims — drop fragments, not rows.
      const needsLabel =
        rowLabel &&
        clean !== rowLabel &&
        !/\p{L}/u.test(stripMarkdownMarkers(clean));
      const text = needsLabel ? `${rowLabel} ${clean}`.replace(/\s+/g, " ").trim() : clean;
      cited.push({ text, ids: claimIds });
    }
  }
  return { cited, uncitedFigures };
}

/** Pure decomposition BEFORE noise-filter / dedupe — eval seam for sampling
 *  what refineCitedClaims drops. Prefer extractClaims for scoring. */
export function extractClaimsRaw(answer: string): ClaimExtraction {
  const prose = stripViz(answer);
  const cited: CitedClaim[] = [];
  let figureCount = 0;
  const uncitedFigures: string[] = [];

  for (const sent of sentences(prose)) {
    const ids = [...sent.matchAll(CITE_RE)].map((m) => m[1]);
    const clean = sent.replace(CITE_RE, "").replace(/\s+/g, " ").trim();
    const figs = materialFigures(clean);
    figureCount += figs.length;
    if (ids.length > 0) {
      cited.push({ text: clean, ids: [...new Set(ids)] });
    } else {
      // a sentence with material figures but no cite → potential ungrounded
      // claim; identical figure strings within ONE claim unit count once
      // ("5,2% … y la meta de 5,2%" is one distinct uncited figure, not two)
      uncitedFigures.push(...new Set(figs));
    }
  }
  // Table cells: the prose scan above strips table rows, so the table scan owns
  // them — each CITED cell counts toward claims / sources / traceable, and each
  // uncited material cell counts as an uncited figure (see tableClaims).
  const table = tableClaims(answer);
  cited.push(...table.cited);
  uncitedFigures.push(...table.uncitedFigures);
  figureCount += table.uncitedFigures.length;
  return { cited, uncitedFigures, figureCount };
}

/** Pure decomposition of an answer into cited claims + uncited figures.
 *  Drops empty / no-letter / source-parenthetical units and merges exact
 *  duplicates so one bad table row does not count many times. */
export function extractClaims(answer: string): ClaimExtraction {
  const raw = extractClaimsRaw(answer);
  const { kept } = refineCitedClaims(raw.cited);
  return { cited: kept, uncitedFigures: raw.uncitedFigures, figureCount: raw.figureCount };
}

/** Recursively collect every {citation_id, value} pair from a tool result —
 *  the ground-truth value behind each citation the model can cite. Pure. */
export function collectSourceValues(result: unknown): Array<{ id: string; value: number }> {
  const out: Array<{ id: string; value: number }> = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node && typeof node === "object") {
      const o = node as Record<string, unknown>;
      if (typeof o.citation_id === "string" && typeof o.value === "number" && Number.isFinite(o.value)) {
        out.push({ id: o.citation_id, value: o.value });
      }
      for (const v of Object.values(o)) walk(v);
    }
  };
  walk(result);
  return out;
}

/** Recursively collect every citation id STRING a tool result carries —
 *  `citation_id` / `cite_id` fields, `citation_ids` / `citationIds` string
 *  arrays, and `[[cite:id]]` tokens embedded in string values (parameter-cache
 *  `overview_md` narratives carry these). Broader than collectSourceValues
 *  (which requires a numeric value): grounding must accept any id the model
 *  could have read out of a tool result, even when that id never resolved to a
 *  citations.json record. Pure. */
export function collectReturnedIds(result: unknown): string[] {
  const out: string[] = [];
  const walk = (node: unknown) => {
    if (typeof node === "string") {
      for (const m of node.matchAll(new RegExp(CITE_RE.source, "g"))) out.push(m[1]);
      return;
    }
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node && typeof node === "object") {
      const o = node as Record<string, unknown>;
      for (const key of ["citation_id", "cite_id"]) {
        const v = o[key];
        if (typeof v === "string" && v) out.push(v);
      }
      for (const key of ["citation_ids", "citationIds"]) {
        const v = o[key];
        if (Array.isArray(v)) for (const x of v) if (typeof x === "string" && x) out.push(x);
      }
      for (const v of Object.values(o)) walk(v);
    }
  };
  walk(result);
  return out;
}

/** Citation ids a PRIOR ASSISTANT TURN's resent text carries: `[[cite:id]]`
 *  tokens plus viz-JSON `"cite":"id"` datapoint fields (padding-tolerant, and
 *  regex rather than a fence parse so a fence severed by the history clamp
 *  still yields its ids). The prompt licenses reusing any id "a tool result in
 *  THIS conversation gave you", but requests are stateless and the client
 *  resends only {role, content} — so ids the assistant already cited are
 *  harvested from exactly the clamped text the model itself re-reads, and
 *  count as returned. Feed it ONLY assistant-role turns: a [[cite:...]] token
 *  pasted into a user message must never license itself. Pure. */
export function collectHistoryCiteIds(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(new RegExp(CITE_RE.source, "g"))) out.push(m[1]);
  for (const m of text.matchAll(/"cite"\s*:\s*"\s*([a-zA-Z0-9_\-:.]+)\s*"/g)) out.push(m[1]);
  return out;
}

/** Parse a figure as written in prose ("97,1", "1.234,5", "4,1", "328") into a
 *  number + its stated decimal precision. Handles ES/EN locale separators;
 *  returns null when genuinely ambiguous so we neither confirm nor flag it. */
function parseFigure(raw: string): { value: number; decimals: number } | null {
  let s = raw.trim().replace(/\s/g, "");
  if (/^-?\d{4}$/.test(s)) { const y = Number(s); if (y >= 1900 && y <= 2099) return null; } // bare year
  const hasDot = s.includes("."), hasComma = s.includes(",");
  // Genuinely ambiguous ES-thousands vs decimal: "1.234" is either 1234 (miles)
  // or 1.234 (decimal) with no separator to disambiguate. Per this function's
  // contract, return null rather than mis-scale it (keeps confirmValues from a
  // false mismatch — it simply skips the figure).
  if (hasDot && !hasComma && /^-?\d{1,3}\.\d{3}$/.test(s)) return null;
  if (hasDot && hasComma) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (hasComma) {
    const after = s.slice(s.lastIndexOf(",") + 1);
    if (s.indexOf(",") === s.lastIndexOf(",") && after.length <= 2) s = s.replace(",", ".");
    else s = s.replace(/,/g, "");
  }
  const value = Number(s);
  if (!Number.isFinite(value)) return null;
  const dot = s.indexOf(".");
  return { value, decimals: dot >= 0 ? s.length - dot - 1 : 0 };
}

/** Does a cited figure match its source value, allowing rounding to the cited
 *  precision? The ×/÷100 percentage-scale alternates (4,1% written for a source
 *  stored as 0.041) are GATED, not unconditional: an unconditional wildcard
 *  green-ticks a figure that is off by exactly two orders of magnitude ("450"
 *  cited against source 4.5), and a false "values match source" badge is worse
 *  than no badge. ×100 is plausible only when the figure was WRITTEN as a
 *  percent or the source is fraction-sized (|source| < 1, a share stored 0-1);
 *  ÷100 only when the figure was written as a percent (a percent quoted from a
 *  source stored at a larger scale). Everything else must match exactly at the
 *  cited precision. */
function figureMatches(cited: { value: number; decimals: number; percent?: boolean }, source: number): boolean {
  const f = Math.pow(10, cited.decimals);
  const target = Math.round(cited.value * f);
  const candidates = [source];
  if (cited.percent) candidates.push(source * 100, source / 100);
  else if (Math.abs(source) < 1) candidates.push(source * 100);
  return candidates.some((s) => Math.round(s * f) === target);
}

/** Every parseable non-year figure in one claim unit (a sentence or a table
 *  cell), in written order. Bare 1900-2099 years are skipped ("…del 92% en 2024"
 *  yields only 92). Whether each figure carried a % sign travels with it —
 *  figureMatches only trusts a ×/÷100 scale flip for a figure written as a
 *  percent. Returns [] when there is no parseable non-year figure (confirmValues
 *  then neither confirms nor flags the unit — positive-only). Pure. */
function claimFigures(text: string): Array<{ value: number; decimals: number; percent: boolean }> {
  const re = /(-?\d[\d.,]*)(\s*%)?/g;
  const out: Array<{ value: number; decimals: number; percent: boolean }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const t = m[1].trim();
    if (/^-?\d{4}$/.test(t)) { const y = Number(t); if (y >= 1900 && y <= 2099) continue; } // bare year
    const parsed = parseFigure(t);
    if (parsed) out.push({ ...parsed, percent: Boolean(m[2]) });
  }
  return out;
}

/** A viz datapoint as the model wrote it: the citation id it carries and its
 *  figure parsed to value + stated precision, ready for figureMatches. */
export interface VizDatapoint {
  id: string;
  figure: { value: number; decimals: number; percent: boolean } | null;
  /** Label-ish text for the claim ("Brasil: 75.9") — display/judging only. */
  text: string;
}

export interface VizExtraction {
  /** Datapoints carrying a `cite` — each is a grounded claim to verify. */
  cited: VizDatapoint[];
  /** Numeric datapoints with NO cite (bare-year values excluded): violations of
   *  the viz HARD RULE that every chart value carries its exact cite. */
  uncitedFigures: string[];
}

/** How many decimals a JSON number states as written (75.9 → 1). The viz spec
 *  carries real number literals, so String() round-trips the author's precision;
 *  scientific notation (never a plausible chart value) falls back to 0. */
function decimalsOf(n: number): number {
  const s = String(n);
  if (/[eE]/.test(s)) return 0;
  const dot = s.indexOf(".");
  return dot >= 0 ? s.length - dot - 1 : 0;
}

/** Walk a parsed viz spec collecting datapoints. The `cite` fields are plain
 *  JSON strings — never [[cite:]] tokens — so the prose scans cannot see them;
 *  this walk is the ONLY structural check a viz gets. Generic recursion (rather
 *  than per-kind shapes) because the spec is lenient LLM output: any object
 *  carrying a `cite` is a datapoint, and its own number is `value` (bar point /
 *  stat / matrix cell) or `y` (line point) — `x` is the axis position (usually
 *  a year) and `delta` is decoration, neither is the claim being charted. A
 *  `%` unit (spec-level, overridable per stat) marks figures as percent for
 *  the scale-flip gate in figureMatches. */
function walkViz(node: unknown, percent: boolean, out: VizExtraction): void {
  if (Array.isArray(node)) {
    for (const x of node) walkViz(x, percent, out);
    return;
  }
  if (!node || typeof node !== "object") return;
  const o = node as Record<string, unknown>;
  const pct = typeof o.unit === "string" ? o.unit.includes("%") : percent;
  const raw = "value" in o ? o.value : "y" in o ? o.y : undefined;
  let figure: { value: number; decimals: number; percent: boolean } | null = null;
  let rawText = "";
  if (typeof raw === "number" && Number.isFinite(raw)) {
    figure = { value: raw, decimals: decimalsOf(raw), percent: pct };
    rawText = String(raw);
  } else if (typeof raw === "string" && raw.trim()) {
    // Matrix cells / stats may carry string values ("97,1", "4,1 %"): parse
    // them like prose figures; anything unparseable ("n.d.", ranges) is
    // neither confirmed nor flagged, matching parseFigure's contract.
    const s = raw.trim();
    const hasPct = /%\s*$/.test(s);
    const parsed = parseFigure(s.replace(/\s*%\s*$/, ""));
    if (parsed) {
      figure = { ...parsed, percent: pct || hasPct };
      rawText = s;
    }
  }
  const cite = typeof o.cite === "string" && o.cite.trim() ? o.cite.trim() : null;
  if (cite) {
    const label =
      typeof o.label === "string" ? o.label : typeof o.text === "string" ? o.text : "x" in o ? String(o.x) : "";
    out.cited.push({ id: cite, figure, text: [label, rawText].filter(Boolean).join(": ") });
  } else if (figure && !(figure.decimals === 0 && !figure.percent && figure.value >= 1900 && figure.value <= 2099)) {
    // An uncited chart number. Bare-year values are excluded for the same
    // reason materialFigures excludes years: they are context, not the claim.
    out.uncitedFigures.push(rawText);
  }
  for (const v of Object.values(o)) walkViz(v, pct, out);
}

/** Extract every datapoint from the answer's CLOSED ```futuros:viz``` fences.
 *  Malformed JSON is skipped: ChatMarkdown drops such a block silently, so
 *  nothing renders and there is nothing to verify (the required prose lead
 *  carries the answer). Pure. */
export function extractVizClaims(answer: string): VizExtraction {
  const out: VizExtraction = { cited: [], uncitedFigures: [] };
  for (const m of answer.matchAll(/```futuros:viz([\s\S]*?)```/g)) {
    let spec: unknown;
    try {
      spec = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    walkViz(spec, false, out);
  }
  return out;
}

export interface ValueConfirmation {
  /** Cited figures whose number matches the cited source's actual value. */
  values_confirmed: number;
  /** Cited figures that had both a source value and a parseable figure. */
  values_checked: number;
}

/** Value-level grounding (Elicit/AlphaSense "show the working"): verify the
 *  NUMBERS the model wrote match the cited sources' actual values (not just that
 *  the citation ids resolve). The unit of account is the CLAIM (a sentence, a
 *  table cell, a viz datapoint), counted ONCE each: checked when it carries ≥1
 *  parseable figure AND ≥1 of its ids has recorded source values; confirmed when
 *  ANY of its figures matches ANY recorded value of ANY of its ids. Per-id/
 *  per-occurrence counting is exactly what produced false "7/18 coinciden"
 *  panels — a doubly-cited corroborated number scored one mismatch, and an
 *  enumeration ("Brasil 42%, México 18% [[cite:a]]") checked only its rightmost
 *  figure. Sources record value ARRAYS because one id can back several figures
 *  (compute endpoints emit two values per id). Conservative + POSITIVE-only:
 *  it counts confirmations, and skips anything ambiguous rather than flagging a
 *  false mismatch (a wrong "suspect" badge would be worse than none). Pure. */
export function confirmValues(answer: string, sourceValues: ReadonlyMap<string, number[]>): ValueConfirmation {
  // Tolerate a legacy scalar entry at runtime (Map<string, number>) so a
  // half-migrated caller degrades to the old behavior instead of crashing.
  const valuesFor = (id: string): number[] => {
    // The handler keys sourceValues by LOWERCASED citation id while the answer
    // text can carry mixed-case ids (icr-BRA); probe raw first, then lowercase.
    const v = (sourceValues.get(id) ?? sourceValues.get(id.toLowerCase())) as
      number[] | number | undefined;
    return v == null ? [] : Array.isArray(v) ? v : [v];
  };
  let confirmed = 0, checked = 0;
  const confirm = (figs: Array<{ value: number; decimals: number; percent: boolean }>, ids: string[]): void => {
    const values = ids.flatMap(valuesFor);
    if (figs.length === 0 || values.length === 0) return;
    checked++;
    if (figs.some((f) => values.some((v) => figureMatches(f, v)))) confirmed++;
  };
  // Prose: each cited SENTENCE is one claim.
  for (const sent of sentences(stripViz(answer))) {
    const ids = [...new Set([...sent.matchAll(CITE_RE)].map((m) => m[1]))];
    if (ids.length === 0) continue;
    confirm(claimFigures(sent.replace(CITE_RE, " ")), ids);
  }
  // Table cells: `| 78,3 [[cite:id]] |`. The prose scan skips tables (stripViz), but
  // a table figure is the most directly grounded number in the answer — it came
  // straight from compare_countries / get_dataset. Confirm each cited cell's figure
  // against its source so a well-sourced table lifts the value ratio instead of
  // leaving it to a handful of fuzzy prose figures.
  for (const cell of tableClaims(answer).cited) confirm(claimFigures(cell.text), cell.ids);
  // Viz datapoints: `{"value":75.9,"cite":"<id>"}` claims to come straight from
  // a tool result (the prompt's HARD RULE), yet its cite is plain JSON the prose
  // scan never sees — so verify the chart's numbers here, against the source
  // values behind each cited id. A fabricated chart must never lift the green
  // "values match source" ratio; a faithful one now raises it.
  for (const d of extractVizClaims(answer).cited) {
    if (d.figure) confirm([d.figure], [d.id]);
  }
  return { values_confirmed: confirmed, values_checked: checked };
}

/** Count contradiction visualizations the answer surfaced — fenced futuros:viz
 *  blocks of type "contradiction". A grounded assistant over a verified corpus
 *  SURFACES source disagreement (the Consensus "Mixed" stance) instead of
 *  flattening it into one confident answer; this makes that visible + honest.
 *  Pure/deterministic. */
export function countContradictions(answer: string): number {
  const blocks = answer.match(/```futuros:viz[\s\S]*?```/g) ?? [];
  // The prompt/ChatViz spec keys the shape as "kind"; accept the legacy "type"
  // key too so older transcripts keep counting.
  return blocks.filter((b) => /"(?:kind|type)"\s*:\s*"contradiction"/.test(b)).length;
}

export interface GroundingVerification {
  /** Cited factual claims (sentences carrying ≥1 [[cite:id]]). */
  claims: number;
  /** Of those, claims where EVERY cited id was actually returned by a tool. */
  traceable: number;
  /** Distinct sources (corpus + external) the answer actually cites. */
  sources: number;
  /** Citation ids the model emitted that NO tool returned — hallucinated ids. */
  unverified_ids: string[];
  /** Material figures stated with no citation at all. */
  uncited_figures: number;
  /** Material figures INSIDE cited claims (prose sentences, table cells, viz
   *  datapoints). Same unit as `uncited_figures`, so
   *  cited_figures / (cited_figures + uncited_figures) is a real figure-
   *  coverage ratio — `claims` counts claim UNITS (a cited sentence with zero
   *  figures counts once, one with five counts once) and must never be mixed
   *  with figure counts. */
  cited_figures: number;
}

/** Deterministic RUNTIME grounding check (no LLM): every [[cite:id]] in the
 *  answer must be an id a tool actually returned (`validIds`). This is the cheap,
 *  defensible hallucination kill every frontier grounded system relies on —
 *  AlphaSense/Elicit/Consensus all validate the model's citations against the
 *  retrieval set rather than trusting them. Pure id-set membership over the
 *  extracted claims, so it runs inline with zero added latency and is fully
 *  unit-testable. Surfaced to the client as a per-answer traceability badge. */
export function verifyGrounding(answer: string, validIds: Set<string>): GroundingVerification {
  const { cited, uncitedFigures } = extractClaims(answer);
  // Viz datapoints are claims too — the chart is the most visually authoritative
  // element of the answer, and its `cite` fields are plain JSON strings the
  // prose scans never see. Fold each cite-carrying datapoint in as a one-id
  // claim, so a chart citing an id no tool returned reads as a hallucinated
  // citation (feeding unverified_ids and the same correction pass as prose),
  // and each uncited chart number counts as an uncited figure.
  const viz = extractVizClaims(answer);
  const all = [...cited, ...viz.cited.map((d): CitedClaim => ({ text: d.text, ids: [d.id] }))];
  let traceable = 0;
  const unverified = new Set<string>();
  const sources = new Set<string>();
  for (const claim of all) {
    let ok = claim.ids.length > 0;
    for (const id of claim.ids) {
      // Lowercased so a model-upcased variant ([[cite:icr-BRA]]) and the
      // canonical id count as ONE source in the trust panel. `unverified`
      // keeps raw casing: stripCiteIds matches its tokens exactly as written.
      if (validIds.has(id)) sources.add(id.toLowerCase());
      else { ok = false; unverified.add(id); }
    }
    if (ok) traceable++;
  }
  // Figures inside cited claims, in the SAME unit as uncited_figures (deduped
  // per claim unit, exactly like the uncited scan dedupes per sentence/cell).
  // Viz: each cite-carrying datapoint with a numeric value is one cited figure.
  let citedFigures = 0;
  for (const claim of cited) citedFigures += new Set(materialFigures(claim.text)).size;
  for (const d of viz.cited) if (d.figure) citedFigures += 1;
  return {
    claims: all.length,
    traceable,
    sources: sources.size,
    unverified_ids: [...unverified],
    uncited_figures: uncitedFigures.length + viz.uncitedFigures.length,
    cited_figures: citedFigures,
  };
}

/* ── fabricated financing terms ───────────────────────────────────────────── */

// The corpus holds an instrument's issuer, its type bucket, its ticket range, its
// eligibility text and its application URL. It holds NO rate, spread, tenor,
// grace period, concessionality grade or credit rating — verified by a key census
// across all 64 instrument files. So when an answer prices IDB sovereign money at
// "1.5-2.5%", calls CAF "AAA-rated", or invents a mechanism where a guarantee
// compresses a board-set lending spread by 40-60 bp, no tool result is behind any
// of it: the model is filling a shape the prompt implies and the data lacks.
// Those are the numbers most likely to be lifted straight into a term sheet.
//
// This detector is ADVISORY: it reports on the verify event and the confidence
// chip drops. It does NOT rewrite the answer. A false positive would silently
// retract a correct, well-cited figure, which is worse than the bug — so matching
// takes three conjuncts, and the vocabulary is kept strictly DISJOINT from the
// spend vocabulary a legitimate affordability read uses (SPEND_LABEL_RE in
// completeness.ts: gasto, inversión, presupuesto, capex, % del PIB…).

/** Tier A: lending vocabulary with no innocent reading. Fires on its own. */
const TERM_KEYWORD_A =
  /(spread|sobretasa|margen\s+sobre|puntos?\s+base|\bbps\b|SOFR|LIBOR|EURIBOR|concesionalidad|concessionality|elemento\s+de\s+donaci[oó]n|grant\s+element|plazo\s+de\s+amortizaci[oó]n|plazo\s+del\s+pr[eé]stamo|per[ií]odo\s+de\s+gracia|a[nñ]os\s+de\s+gracia|grace\s+period|car[eê]ncia|tenor|calificaci[oó]n\s+crediticia|credit\s+rating|grado\s+de\s+inversi[oó]n|investment\s+grade|Moody'?s|Fitch)/iu;

/** Tier B: words with legitimate non-lending senses ("tasa de homicidios",
 *  "plazo de entrega"). Only counts when an INSTITUTION is named in the same
 *  claim unit — that is what makes it a financing assertion rather than prose. */
const TERM_KEYWORD_B =
  /(\btasas?\b|\btaxa\b|\brate\b|concesional|concessional|blando|soft\s+loan|\bplazo\b|\bgracia\b|maturity|vencimiento)/iu;

/** The catalog's 48 `issuer` strings reduced to the tokens an answer writes.
 *  Case-sensitive for acronyms: a lowercase "bid" is an English verb. */
const INSTITUTION_RE =
  /\b(?:BID|IDB|CAF|FONPLATA|BCIE|MIGA|IFC|BIRF|BNDES|FINEP|CORFO|ANII|EMBRAPII|CDB|AFD|KfW|DEG|GCF|GEF)\b|(?:Banco\s+Mundial|World\s+Bank|Banco\s+Interamericano|China\s+Development\s+Bank|Minciencias)/;

/** A TERM token, not any number: a percentage, a basis-point figure, a
 *  benchmark-plus-margin, a duration, or a rating grade. A bare count, a bare
 *  year, a USD ticket and an index score are NOT term tokens. */
const TERM_TOKEN =
  /(?:\d{1,3}(?:[.,]\d+)?\s*%|\d+\s*(?:pb|bps|puntos\s+base|basis\s+points)\b|(?:SOFR|LIBOR|EURIBOR)\s*\+|\d{1,2}\s*(?:a[nñ]os|anos|years|meses|months)\b|\b(?:AAA|AA[+-]?|A[+-]|BBB[+-]?|Aaa|Aa[123]|Baa[123])\b)/iu;

/** Context that makes a percentage or duration innocent even beside a keyword.
 *  `discount_rate` (0.07-0.14) and `horizon_years` are on ALL 67 pilots, and
 *  `counterpart_pct` / `disbursement_lag_months` / `trl_*` are real instrument
 *  fields — so "tasa de descuento del 10%", "horizonte de 7 años",
 *  "contrapartida del 20%" and "desembolso en 6 meses" are corpus-backed and must
 *  never be flagged. Nor may any affordability indicator. */
const INNOCENT_CONTEXT =
  /(descuento|discount|desconto|horizonte|horizon|contrapartida|counterpart|desembolso|disbursement|TRL|cobertura|coverage|penetraci[oó]n|inflaci[oó]n|inflation|PIB|GDP|deuda\s+p[uú]blica|public\s+debt|balance\s+fiscal|fiscal\s+balance|inversi[oó]n\s+total|total\s+investment|informalidad|informal|crecimiento|growth|homicidio|homicide|desercion|deserci[oó]n)/iu;

const MAX_TERM_FINDINGS = 5;
const SNIPPET_CHARS = 160;

/**
 * Claims that state a financing term the corpus cannot hold.
 *
 * Returns the offending snippets (deduped, capped); empty when clean. Pure.
 *
 * All conjuncts must hold within ONE claim unit: a lending keyword, a term token,
 * and — for the ambiguous Tier B words — a named institution. Units carrying
 * innocent context are excluded by construction rather than by lookahead, because
 * those figures really are in the corpus.
 */
export function detectFinancialTerms(answer: string): string[] {
  const units = [...sentences(stripViz(answer)), ...tableClaimUnits(answer)];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const unit of units) {
    if (!TERM_TOKEN.test(unit)) continue;
    if (INNOCENT_CONTEXT.test(unit)) continue;
    const hitA = TERM_KEYWORD_A.test(unit);
    const hitB = !hitA && TERM_KEYWORD_B.test(unit) && INSTITUTION_RE.test(unit);
    if (!hitA && !hitB) continue;
    const snippet = unit.replace(CITE_RE, "").replace(/\s+/g, " ").trim().slice(0, SNIPPET_CHARS);
    if (!snippet || seen.has(snippet)) continue;
    seen.add(snippet);
    out.push(snippet);
    if (out.length >= MAX_TERM_FINDINGS) break;
  }
  return out;
}

/** Claim units for GFM table cells. `stripViz` removes whole table rows before the
 *  prose scan, so without this the most dangerous shape of all — a tidy six-row
 *  table of rates, tenors and concessionality grades — would never be examined.
 *
 *  A table splits one claim across three places: the COLUMN HEADER carries the
 *  vocabulary ("Tasa", "Plazo"), a DATA CELL carries the value ("1,8%", "25
 *  años"), and the ROW LABEL carries the entity ("BID Préstamo de Inversión").
 *  Scanning cells in isolation therefore sees a keyword with no number, then a
 *  number with no keyword, and flags nothing. So each unit is
 *  `header + row label + cell`, which is what the reader actually reads. */
function tableClaimUnits(answer: string): string[] {
  const out: string[] = [];
  let fenced = false;
  let headers: string[] | null = null;
  let prevRow: string[] | null = null;
  const cellsOf = (line: string): string[] => {
    const cells = line.split("|").map((c) => c.trim());
    while (cells.length && cells[0] === "") cells.shift();
    while (cells.length && cells[cells.length - 1] === "") cells.pop();
    return cells;
  };
  for (const line of answer.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      headers = null;
      prevRow = null;
      continue;
    }
    if (fenced || !line.includes("|")) {
      headers = null;
      prevRow = null;
      continue;
    }
    // The separator row is what marks the line above it as the header row.
    if (/^[\s:-]+$/.test(line.replace(/\|/g, ""))) {
      headers = prevRow;
      continue;
    }
    const cells = cellsOf(line);
    if (!cells.length) continue;
    prevRow = cells;
    const label = cells[0] ?? "";
    cells.forEach((cell, i) => {
      if (!cell) return;
      const header = headers?.[i] ?? "";
      out.push(`${header} ${label} ${cell}`.trim());
    });
  }
  return out;
}

/** "judge_error" = the judge could not grade the claim (call failed or output
 *  unparseable after a retry). It says nothing about the claim itself. */
export type Verdict = "supported" | "partial" | "unsupported" | "judge_error";
export interface ClaimVerdict {
  claim: string;
  ids: string[];
  verdict: Verdict;
  rationale: string;
}

const VERDICT_SCHEMA = {
  type: "object" as const,
  properties: {
    verdicts: {
      type: "array" as const,
      items: {
        type: "object" as const,
        properties: {
          index: { type: "integer" as const },
          verdict: { type: "string" as const, enum: ["supported", "partial", "unsupported"] },
          rationale: { type: "string" as const },
        },
        required: ["index", "verdict", "rationale"],
        additionalProperties: false,
      },
    },
  },
  required: ["verdicts"],
  additionalProperties: false,
};

// Few-shot FaithJudge. The examples teach the boundary cases that zero-shot
// judges get wrong: exact-figure match = supported; figure absent from evidence
// = unsupported; right metric / wrong year or rounded-too-far = partial;
// faithful paraphrase with no number = supported when the evidence backs it.
const JUDGE_SYSTEM =
  `You are a strict faithfulness judge for a grounded data assistant about Latin American development indicators, pilots, personas, and governance. ` +
  `You receive EVIDENCE (the exact tool outputs the assistant retrieved) and a numbered list of CLAIMS it wrote, each tagged with the citation ids it attached. ` +
  `For each claim, decide whether the EVIDENCE supports it:\n` +
  `- "supported": every figure and assertion in the claim is directly backed by the evidence (exact or correctly-rounded figures; faithful paraphrase). The cited id should correspond to evidence that contains the figure.\n` +
  `- "partial": the right indicator/entity but a mismatched detail — wrong year, a figure rounded so far it changes meaning, or an over-broad qualifier the evidence only partly supports.\n` +
  `- "unsupported": the figure or assertion does NOT appear in the evidence, contradicts it, or the cited id points to unrelated evidence. Be strict: if you cannot find the number in the evidence, it is unsupported.\n` +
  `Judge ONLY against the provided evidence — never your own world knowledge. Reply via the schema: one verdict per claim index, with a one-line rationale quoting the evidence figure when relevant.\n\n` +
  `EXAMPLES\n` +
  `Evidence: {"indicator":"Tasa de finalización primaria","value":97.1,"year":2024,"id":"wb-se-prm-cri-2024"}\n` +
  `Claim [0] (ids: wb-se-prm-cri-2024): "Costa Rica alcanza una finalización primaria del 97,1%." → supported (evidence value 97.1 matches).\n` +
  `Claim [1] (ids: wb-se-prm-cri-2024): "Costa Rica tiene finalización primaria del 88%." → unsupported (evidence says 97.1, not 88).\n` +
  `Claim [2] (ids: wb-se-prm-cri-2024): "En 2018 la finalización primaria era 97,1%." → partial (figure matches but evidence year is 2024, not 2018).\n` +
  `Claim [3] (ids: wb-se-prm-cri-2024): "La educación primaria está casi universalizada." → supported (faithful paraphrase of ~97%, no unbacked figure).`;

/** Claims judged per call. A verdict (index + label + one-line rationale) costs
 *  ~100 output tokens, so a case that cites 150+ claims cannot fit one response
 *  and the JSON came back cut off mid-string. */
export const JUDGE_BATCH_SIZE = 20;

/** Soft cap on evidence chars per judge call — sized so system + claims +
 *  evidence fit the cheap judge model without truncating mid-id. */
export const JUDGE_EVIDENCE_BUDGET = 14000;

type JudgeClient = Pick<ReturnType<typeof createChatClient>, "messages">;
type RawVerdict = { index: number; verdict: Verdict; rationale: string };

const VERDICT_LABELS = new Set<string>(["supported", "partial", "unsupported"]);

/** Does a tool-output unit mention this citation id (as a JSON string value or
 *  a [[cite:id]] token)? Avoids bare substring matches on id prefixes. Pure. */
function unitMentionsId(unit: string, id: string): boolean {
  if (!id) return false;
  if (unit.includes(`[[cite:${id}]]`)) return true;
  // JSON string value: "citation_id":"…" / "id":"…" / array membership
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`"${escaped}"`).test(unit);
}

/** How strongly a unit grounds `id`: a structured citation_id/cite_id field
 *  with a value beats a bare mention inside a citation_ids[] index stub —
 *  preferring the stub was why the judge still said "id listed but no data". */
function unitCiteStrength(unit: string, id: string): number {
  if (!id || !unitMentionsId(unit, id)) return 0;
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const structured = new RegExp(`"(?:citation_id|cite_id)"\\s*:\\s*"${escaped}"`).test(unit);
  if (structured && /"value"\s*:/.test(unit)) return 3;
  if (structured) return 2;
  return 1;
}

/** Walk a tool-result JSON tree and emit every object that carries a citation
 *  id field (or sits in an array of plain objects). Nested compare/catalog
 *  payloads are otherwise one multi-100k entry — too big for the judge budget
 *  even when preferred. Pure. */
function collectJsonRecords(node: unknown, out: unknown[], seen: Set<unknown>): void {
  if (node == null || typeof node !== "object") return;
  if (seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    const objs = node.filter((x) => x && typeof x === "object" && !Array.isArray(x));
    // Homogeneous object arrays (compare rows, catalog hits): one unit each.
    if (objs.length === node.length && objs.length > 0) {
      for (const o of objs) {
        out.push(o);
        collectJsonRecords(o, out, seen);
      }
      return;
    }
    for (const x of node) collectJsonRecords(x, out, seen);
    return;
  }
  const o = node as Record<string, unknown>;
  const hasCite =
    (typeof o.citation_id === "string" && o.citation_id) ||
    (typeof o.cite_id === "string" && o.cite_id) ||
    (typeof o.id === "string" && o.id && (o.value != null || o.year != null || o.indicator != null));
  if (hasCite) out.push(o);
  for (const v of Object.values(o)) collectJsonRecords(v, out, seen);
}

/** Expand tool-output entries into selectable units. JSON arrays/objects are
 *  broken into citation-bearing records (header preserved) so a cited id
 *  buried past the global char cap can still be preferred and packed. Pure. */
export function expandEvidenceUnits(entries: string[]): string[] {
  const units: string[] = [];
  for (const entry of entries) {
    const m = entry.match(/^(===[^\n]*===\n?)([\s\S]*)$/);
    const header = m?.[1] ?? "";
    const body = (m?.[2] ?? entry).trim();
    if (!body) {
      units.push(entry);
      continue;
    }
    try {
      const parsed = JSON.parse(body) as unknown;
      const records: unknown[] = [];
      collectJsonRecords(parsed, records, new Set());
      // Dedup by JSON text while preserving order.
      const seen = new Set<string>();
      const pieces: string[] = [];
      for (const rec of records) {
        const s = JSON.stringify(rec);
        if (seen.has(s)) continue;
        seen.add(s);
        pieces.push(`${header}${s}`);
      }
      if (pieces.length > 0) {
        units.push(...pieces);
        // Keep the full entry too (last, as filler) so narrative fields that
        // mention [[cite:id]] without a structured citation_id still exist.
        units.push(entry);
        continue;
      }
    } catch {
      /* keep whole entry */
    }
    units.push(entry);
  }
  return units;
}

/** Split a joined evidence digest (script joins with `\n\n`) back into
 *  tool-output entries. Prefer passing `evidenceEntries` when available. */
export function splitEvidenceEntries(evidence: string): string[] {
  if (!evidence) return [];
  // Entries start with === name ===; split before each subsequent header.
  const parts = evidence.split(/\n\n(?=== )/);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** Fit one unit into `budget`, preferring a window that still contains the
 *  first cited id when the unit itself is larger than the budget. Pure. */
function fitEvidenceUnit(unit: string, citedIds: string[], budget: number): string {
  if (unit.length <= budget) return unit;
  for (const id of citedIds) {
    if (!id) continue;
    const token = `"${id}"`;
    let idx = unit.indexOf(token);
    if (idx < 0) idx = unit.indexOf(`[[cite:${id}]]`);
    if (idx < 0) continue;
    const start = Math.max(0, idx - Math.floor(budget / 4));
    return unit.slice(start, start + budget);
  }
  return unit.slice(0, budget);
}

/** Build the evidence digest for one judge batch: units that contain the
 *  batch's cited ids first, then the rest in order, under `budget` chars.
 *  A cited id present in no unit is NOT invented — it stays missing so the
 *  judge still marks the claim unsupported. Pure. */
export function selectEvidenceForBatch(
  entries: string[],
  citedIds: string[],
  budget: number = JUDGE_EVIDENCE_BUDGET,
): string {
  if (budget <= 0) return "";
  const units = expandEvidenceUnits(entries);
  if (!units.length) return "";
  const ids = [...new Set(citedIds.filter(Boolean))];
  const primary: string[] = [];
  const rest: string[] = [];
  for (const u of units) {
    if (ids.some((id) => unitMentionsId(u, id))) primary.push(u);
    else rest.push(u);
  }
  // Strongest grounding first (citation_id+value over citation_ids[] stubs),
  // then smallest — so a batch that cites many ids packs real records instead
  // of burning the budget on one bulky blob or an index-only stub.
  primary.sort((a, b) => {
    const sa = Math.max(0, ...ids.map((id) => unitCiteStrength(a, id)));
    const sb = Math.max(0, ...ids.map((id) => unitCiteStrength(b, id)));
    if (sb !== sa) return sb - sa;
    return a.length - b.length;
  });
  const primarySet = new Set(primary);
  const ordered = [...primary, ...rest];
  const sep = "\n\n";
  let out = "";
  const covered = new Set<string>();
  for (const u of ordered) {
    const remaining = budget - (out ? out.length + sep.length : 0);
    if (remaining <= 0) break;
    const isPrimary = primarySet.has(u);
    // Primary units always try to contribute (windowed if huge); fillers only
    // when they fit whole — skipping an oversized filler lets later small ones in.
    if (!isPrimary && u.length > remaining) continue;
    // Once every cited id that appears anywhere is already in `out`, stop
    // adding more primary duplicates of the same records.
    if (isPrimary && ids.length > 0 && ids.every((id) => covered.has(id) || !units.some((x) => unitMentionsId(x, id)))) {
      // All findable cited ids covered — remaining budget goes to fillers.
      continue;
    }
    const piece = isPrimary ? fitEvidenceUnit(u, ids, remaining) : u;
    if (!piece) continue;
    out = out ? out + sep + piece : piece;
    for (const id of ids) if (unitMentionsId(piece, id)) covered.add(id);
  }
  return out;
}

/** One judge call for one batch. Throws on API errors, unparseable output or a
 *  batch that doesn't return a valid verdict for every claim (batch-local index). */
async function judgeBatch(
  client: JudgeClient,
  model: string,
  evidence: string,
  batch: CitedClaim[],
): Promise<Map<number, RawVerdict>> {
  const numbered = batch
    .map((c, i) => `Claim [${i}] (ids: ${c.ids.join(", ") || "none"}): "${c.text}"`)
    .join("\n");
  const res = await client.messages.create({
    model,
    max_tokens: Math.min(8192, 400 + 200 * batch.length),
    system: JUDGE_SYSTEM,
    messages: [
      {
        role: "user",
        content: `EVIDENCE (tool outputs the assistant retrieved):\n${evidence}\n\nCLAIMS to judge:\n${numbered}\n\nReturn one verdict per claim index.`,
      },
    ],
    output_config: { format: { type: "json_schema", schema: VERDICT_SCHEMA } },
  });
  const text = res.content.find((b) => b.type === "text");
  if (!text || text.type !== "text") throw new Error("no judge output");
  const parsed = JSON.parse(text.text) as { verdicts?: RawVerdict[] };
  const byIndex = new Map<number, RawVerdict>();
  for (const v of parsed.verdicts ?? []) {
    if (Number.isInteger(v?.index) && VERDICT_LABELS.has(v.verdict)) byIndex.set(v.index, v);
  }
  if (batch.some((_, i) => !byIndex.has(i))) throw new Error("judge returned no verdict for some claims");
  return byIndex;
}

/** Grade each cited claim against the evidence digest, in batches of
 *  JUDGE_BATCH_SIZE (cheap model). Returns one verdict per claim, order-aligned
 *  with `claims` (batch-local indices are mapped back to the original ones). A
 *  batch that fails — API error, unparseable or incomplete JSON — is retried
 *  once; if it fails again its claims are marked "judge_error", never
 *  "unsupported": a judge outage must not read as a (fake) faithfulness score.
 *  Callers report judge errors separately and fail when they are too many.
 *
 *  Evidence is selected PER BATCH: tool-output entries (or JSON records inside
 *  them) that contain the batch's cited ids are preferred, then the remainder
 *  fills the budget in order — so an id past a naive 14k prefix still reaches
 *  the judge when its tool output exists. */
export async function judgeClaims(opts: {
  apiKey: string;
  claims: CitedClaim[];
  evidence: string;
  /** Preferred: one entry per tool call (`=== name ===\n<json>`). When set,
   *  used instead of splitting `evidence`. */
  evidenceEntries?: string[];
  lang?: ChatLang;
  model?: string;
  /** Test seam: replaces the provider client. */
  client?: JudgeClient;
}): Promise<ClaimVerdict[]> {
  const { apiKey, claims, evidence } = opts;
  if (!claims.length) return [];

  const entries =
    opts.evidenceEntries && opts.evidenceEntries.length > 0
      ? opts.evidenceEntries
      : splitEvidenceEntries(evidence);
  // Fall back to the whole digest as a single unit when it has no === headers
  // (unit tests pass a short stub string).
  const units = entries.length > 0 ? entries : evidence ? [evidence] : [];
  const model = opts.model ?? followupModel();
  const client = opts.client ?? createChatClient(apiKey);
  const out: ClaimVerdict[] = [];

  for (let start = 0; start < claims.length; start += JUDGE_BATCH_SIZE) {
    const batch = claims.slice(start, start + JUDGE_BATCH_SIZE);
    const batchIds = batch.flatMap((c) => c.ids);
    const evidenceCapped = selectEvidenceForBatch(units, batchIds, JUDGE_EVIDENCE_BUDGET);
    let byIndex: Map<number, RawVerdict> | null = null;
    let lastError = "";
    for (let attempt = 0; attempt < 2 && !byIndex; attempt++) {
      try {
        byIndex = await judgeBatch(client, model, evidenceCapped, batch);
      } catch (e) {
        lastError = (e as Error).message;
      }
    }
    batch.forEach((c, i) => {
      const v = byIndex?.get(i);
      out.push({
        claim: c.text,
        ids: c.ids,
        verdict: v ? v.verdict : "judge_error",
        rationale: v ? v.rationale : `judge error: ${lastError}`,
      });
    });
  }
  return out;
}

export interface FaithfulnessScore {
  cited_claims: number;
  supported: number;
  partial: number;
  unsupported: number;
  /** Claims the judge could not grade; excluded from `precision`. */
  judge_errors: number;
  uncited_figures: number;
  /** Attribution precision: supported / judged (partial counts as 0.5; judge
   *  errors are not judged). 1 = every judged claim is backed by its evidence. */
  precision: number;
  verdicts: ClaimVerdict[];
}

/** Roll verdicts + extraction into a single per-answer faithfulness score. */
export function scoreFaithfulness(extraction: ClaimExtraction, verdicts: ClaimVerdict[]): FaithfulnessScore {
  const supported = verdicts.filter((v) => v.verdict === "supported").length;
  const partial = verdicts.filter((v) => v.verdict === "partial").length;
  const unsupported = verdicts.filter((v) => v.verdict === "unsupported").length;
  const judgeErrors = verdicts.filter((v) => v.verdict === "judge_error").length;
  const denom = verdicts.length - judgeErrors || 1;
  return {
    cited_claims: verdicts.length,
    supported,
    partial,
    unsupported,
    judge_errors: judgeErrors,
    uncited_figures: extraction.uncitedFigures.length,
    precision: Math.round(((supported + 0.5 * partial) / denom) * 1000) / 1000,
    verdicts,
  };
}
