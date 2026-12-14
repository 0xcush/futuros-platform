// Citation label assist — the server half of the auditable-cites contract
// (grounding rule 2: "Make every cite auditable on first use").
//
// The prompt asks the model to pair the FIRST use of every [[cite:id]] with a
// short human-readable source label and its year. In the eval, critics still
// majority-flagged fake_cite on 11 answers whose only pointer was the opaque
// slug ("cite-slugs internos ... no verificables"). When the answer reaches
// post-processing, the handler holds the REAL citation records every tool
// returned this turn, so the pairing can be enforced deterministically for
// exactly the ids whose records carry a source: prepend "(source, year)"
// beside the first use of a bare token.
//
// EXTERNAL ids are the exception, and the reason this module is no longer
// first-use-only. Grounding rule 2 does not stop at first use for them:
//
//   "For an external `web-` id the pairing is mandatory on EVERY use: a bare
//    [[cite:web-…]] is never the only pointer to a claim. … A bare
//    [[cite:web-…]] standing alone, in prose or in a table cell, is
//    forbidden."
//
// The backstop enforced first use only, so it skipped precisely what the
// contract calls forbidden. Measured over the full 50-question eval artifacts:
// 247 `web-` cite occurrences, 103 of them repeat uses of an id already
// cited, and 54 of those 103 (52%) standing bare — no publication name, no
// date, no URL on the line. Four of the ten fake_cite majority answers are
// among the worst offenders (ids 11, 29, 41, 48). So an external record now
// gets its label on every prose use; corpus ids stay first-use-only, because
// the contract asks for every-use pairing on external ids specifically and
// repeating "(World Bank, 2024)" nine times is its own defect.
//
// What keeps this pass safe rather than clever:
// - The label comes from the record's `source` field ONLY — server-minted for
//   corpus tools, hostname-derived for web tools — with one server-side
//   fallback: a CORPUS record whose source arrived empty may borrow its own
//   URL's hostname (also a server field). Never from `title`, which for
//   external results is attacker-controlled page text, and never invented: an
//   id with no record, or a web record with no source, is left for the
//   existing [?]/salvage machinery.
// - It edits a token only when no source naming is already nearby (the model's
//   own pairing wins), and drops labels carrying non-year digits so the
//   figure-accounting in faithfulness.ts (which skips bare years) can never
//   see a new "figure" appear.
// - Bounded: corpus ids once each under the existing per-answer cap, external
//   repeats under their OWN separate cap so they can never starve a corpus
//   id's first-use label; windows bounded to the line/cell.
//
// Pure text shaping — no I/O, no model, no clock.

import type { ChatCitation } from "./types.js";

const CITE_TOKEN_RE = /\[\[cite:([a-zA-Z0-9_\-:.]+)\]\]/g;

/** Most labels an answer needs; past this the assist stops (an answer citing
 *  25+ distinct first-use ids is a table-heavy shape where row labels already
 *  carry the sources, and unbounded growth is its own defect). Raised from 12
 *  after the eval showed dense multi-source answers were exhausting the cap with their
 *  first table and shipping the prose ids bare. */
const MAX_ASSISTS = 28;
/** Repeat-use labels for EXTERNAL ids, budgeted separately from `MAX_ASSISTS`
 *  so a table repeating one web source down a column can never consume the
 *  budget a later corpus id's FIRST use needs. Measured worst case in the
 *  full 50-question eval set is 13 repeat `web-` uses in one answer (id=41), so
 *  this clears the real distribution while still bounding the pass. */
const MAX_EXTERNAL_REPEAT_ASSISTS = 16;
/** How far around the token to look for the model's own naming of THIS
 *  source, bounded to the same line and (inside tables) the same cell. */
const WINDOW_BEFORE = 160;
const WINDOW_AFTER = 80;
/** How close an introducer or source-family word must sit BEFORE the token to
 *  count as an existing pairing. The original 160-char window was
 *  skipping assists on random matches ("el informe" three clauses earlier);
 *  a pairing the reader can audit sits right beside the token. */
const INTRODUCER_WINDOW = 40;
const MAX_LABEL_CHARS = 60;

/** Source naming already present near the token: either an explicit
 *  introducer ("según", "fonte", "source") or a recognizable source-name
 *  family. When any of these sit beside the token the model made the pairing
 *  itself (possibly in another language than the record: "el Banco Mundial"
 *  for source "World Bank Open Data"), and a second label would duplicate it.
 *  Conservative on purpose: a missed assist is a residual defect, a doubled
 *  label is a new one. */
const NEARBY_LABEL_RE =
  /\b(?:seg[uú]n|according\s+to|fuente|fonte|source|serie|s[eé]rie|informe|report|relat[oó]rio|banco\s+\p{L}|world\s+bank|cepal|eclac|\bfmi\b|\bimf\b|\bbid\b|\bidb\b|\bcaf\b|\bgcf\b|\boms\b|\bwho\b|unicef|v-?dem|prodes|deter|civicus|ember|irena|\bweo\b|\bwdi\b|\bspi\b|ocde|oecd|gdelt|boost)\b/iu;

const stripAccents = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Byte ranges covered by ``` fences (viz, pilots, any code block): tokens in
 *  there are not prose and must never be edited. */
function fencedRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const re = /```/g;
  let open = -1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (open < 0) open = m.index;
    else {
      ranges.push([open, m.index + 3]);
      open = -1;
    }
  }
  // A dangling opener fences everything after it.
  if (open >= 0) ranges.push([open, text.length]);
  return ranges;
}

/** The window around a token, bounded to the line, the table cell, and the
 *  SENTENCE (the first-use rule pairs label and token "in the same sentence or
 *  the same table cell", so a source named in the NEXT sentence must not count
 *  as this claim's pairing). A terminator only bounds when followed by
 *  whitespace, so decimals ("11.8%") don't cut the window. */
function windowAround(text: string, start: number, end: number): { before: string; after: string } {
  const isBreak = (i: number): boolean => {
    const ch = text[i];
    if (ch === "\n" || ch === "|") return true;
    return (ch === "." || ch === "!" || ch === "?") && /\s/.test(text[i + 1] ?? " ");
  };
  let lo = Math.max(0, start - WINDOW_BEFORE);
  for (let i = start - 1; i >= lo; i--) {
    if (isBreak(i)) {
      lo = i + 1;
      break;
    }
  }
  let hi = Math.min(text.length, end + WINDOW_AFTER);
  for (let i = end; i < hi; i++) {
    if (isBreak(i)) {
      hi = i;
      break;
    }
  }
  return { before: text.slice(lo, start), after: text.slice(end, hi) };
}

/** A hostname the record's own URL carries, safe to use as a publisher label
 *  for a CORPUS record whose `source` field arrived empty: the URL is a
 *  server-minted field, not page text. Internal futuros hosts label nothing
 *  (the reader needs the publisher, not our own domain). */
function safeHostname(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    const host = u.hostname.replace(/^www\./, "");
    if (!host.includes(".") || /(?:^|\.)futuros\.xyz$/i.test(host)) return null;
    return host;
  } catch {
    return null;
  }
}

/** The source string a record can honestly label with. A CORPUS record with
 *  an empty or id-shaped source falls back to its URL's hostname (a
 *  server-side field); an EXTERNAL record never does — its source is already
 *  hostname-derived upstream, and a web record arriving without one is left
 *  for the [?]/salvage machinery. Resolved ONCE per record so the label and
 *  the already-named suppression check see the same string. */
function effectiveSource(record: ChatCitation): string {
  const source = (record.source ?? "").trim();
  if (!source || source.toLowerCase() === record.id.toLowerCase()) {
    // Corpus AND external: borrow URL hostname when source is empty/id-shaped.
    // Hostname is a server-side field (web tools stamp it on the record URL);
    // never from title. Empty URL still falls through to [?]-salvage.
    return safeHostname(record.url) ?? "";
  }
  return source;
}

/** Build the short label from a record's effective source, or null when the
 *  record cannot back one honestly: no source, a source that is just the id
 *  again, or a source carrying non-year digits (which would register as a new
 *  figure). The digit guard deliberately also skips version-bearing names
 *  ("V-Dem v13"): their small numbers would enter the cited-figure scan, and
 *  a conservative miss beats a spurious figure beside a real one. */
function labelFor(record: ChatCitation, source: string): string | null {
  if (!source || source.toLowerCase() === record.id.toLowerCase()) return null;
  if (/\d/.test(source.replace(/\b(?:19|20)\d{2}\b/g, ""))) return null;
  let label = source.replace(/\s+/g, " ");
  if (label.length > MAX_LABEL_CHARS) {
    label = label.slice(0, MAX_LABEL_CHARS).replace(/\s+\S*$/, "").trim();
    if (!label) return null;
  }
  const year =
    typeof record.year === "number"
      ? record.year
      : typeof record.date === "string" && /^\d{4}/.test(record.date)
        ? Number(record.date.slice(0, 4))
        : undefined;
  return year ? `(${label}, ${year})` : `(${label})`;
}

/** Words of the source distinctive enough to prove the label already exists in
 *  the window (accent-insensitive, length-gated). */
function sourceWords(source: string): string[] {
  return stripAccents(source.toLowerCase())
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4);
}

/** An id whose evidence is an unaudited external web result rather than the
 *  corpus. The record's own `external` flag is authoritative (the web tools
 *  stamp it); the `web-` namespace is the belt-and-braces fallback for a
 *  record that reached us without it. */
function isExternal(id: string, record: ChatCitation): boolean {
  return record.external === true || id.startsWith("web-");
}

/** Pair bare [[cite:id]] tokens with "(source, year)" from the id's real
 *  citation record: the first prose use of every id, and — per grounding rule
 *  2 — EVERY prose use of an external `web-` id. `records` is keyed by
 *  LOWERCASED id (the handler builds it from tool outcomes); ids with no
 *  record, records with no usable source, and tokens whose window already
 *  names a source are left untouched. Pure. */
export function assistCiteLabels(
  text: string,
  records: ReadonlyMap<string, ChatCitation>,
): string {
  if (!text || records.size === 0) return text;
  const fences = fencedRanges(text);
  const inFence = (i: number): boolean => fences.some(([a, b]) => i >= a && i < b);

  const seen = new Set<string>();
  const inserts: Array<{ at: number; label: string }> = [];
  let externalRepeats = 0;
  for (const m of text.matchAll(CITE_TOKEN_RE)) {
    const id = m[1].toLowerCase();
    const record = records.get(id);
    // A repeat use earns a label only for an external id, and only from its
    // own budget. An id with no record can never be external (there is nothing
    // to read the flag from), so it keeps the cheap first-use-only skip.
    const repeat = seen.has(id);
    if (repeat && !(record && isExternal(id, record))) continue;
    if (repeat && externalRepeats >= MAX_EXTERNAL_REPEAT_ASSISTS) continue;
    // `continue`, not `break`: the two budgets are independent, so a first-use
    // budget that is spent must not also cut off the external repeats.
    if (!repeat && inserts.length - externalRepeats >= MAX_ASSISTS) continue;
    const at = m.index ?? 0;
    // A fenced occurrence is not prose and does not consume the id's first
    // use: the first PROSE occurrence still deserves its label.
    if (inFence(at)) continue;
    seen.add(id);
    if (!record) continue;
    const source = effectiveSource(record);
    const label = labelFor(record, source);
    if (!label) continue;
    const { before, after } = windowAround(text, at, at + m[0].length);
    // A generic introducer or source-family word only counts as the model's
    // own pairing when it sits right BEFORE the token; the full window is
    // reserved for THIS record's distinctive words (either side, since "95%
    // [[cite:x]] según el Banco Mundial" is a real pairing too).
    if (NEARBY_LABEL_RE.test(before.slice(-INTRODUCER_WINDOW))) continue;
    const normWindow = stripAccents(`${before} ${after}`.toLowerCase());
    if (sourceWords(source).some((w) => normWindow.includes(w))) continue;
    if (repeat) externalRepeats++;
    inserts.push({ at, label });
  }
  if (!inserts.length) return text;

  // Splice back-to-front so earlier offsets stay valid.
  let out = text;
  for (let i = inserts.length - 1; i >= 0; i--) {
    const { at, label } = inserts[i];
    const sep = at > 0 && !/\s/.test(out[at - 1]) ? " " : "";
    out = `${out.slice(0, at)}${sep}${label} ${out.slice(at)}`;
  }
  return out;
}
