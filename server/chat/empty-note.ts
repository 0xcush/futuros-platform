// What the MODEL sees when the corpus comes back empty.
//
// The emptiness signal already reached three places: the telemetry tracker
// (`returnedEmpty`), the public backlog (a gap ticket), and the client (the gap
// chip). It never reached the one consumer that decides what gets written. A
// measured consequence: a financing question logged `get_dataset(financing) → 0
// records` twice, filed a ticket, and the answer then printed a fully specified
// six-row instrument table with tenors, rates and concessionality grades —
// because on the wire a zero-match result is
// `{"dataset":"financing","total_matches":0,"returned":0,"records":[]}`, 68
// bytes with no prose, no note and no prohibition. An empty array reads as
// "nothing to add here", not as "you have nothing to write this from".
//
// So the tool_result gets an explicit note. Three variants, because "empty"
// means three different things:
//
//  - a gap-eligible corpus tool is ADDRESSED: it was asked a specific question
//    about a specific cell and the corpus holds nothing → the absence is real,
//    and writing anything for that dataset would be fabrication;
//  - a retryable tool (search_corpus, resolve_metric, the web tools) can come
//    back empty on PHRASING alone → the absence is not proven, and the honest
//    moves are to retry or to say it was not found;
//  - the call FAILED (`isError`: a thrown executor, an exhausted budget, bad
//    arguments) → there is no corpus verdict at all. Every other consumer
//    already treats errored calls as non-evidence (the handler never records an
//    is_error outcome, so no `returnedEmpty`, no "n/a" grade, no gap ticket) —
//    but an error result is `{error: …}`, which the shared emptiness predicate
//    counts as empty, so without the isError gate the WIRE told the model the
//    opposite: a transient failure carried the "real absence" note, and the
//    compliant model opened with "Futuros no tiene ese dato" about data the
//    corpus holds. A failed call gets a failed-call note, never an absence one.
//
// The variants share ONE definition of emptiness and ONE definition of which
// tools mean absence, both imported rather than re-declared. That coupling is
// the point: a note that disagreed with the ticket about what "empty" means
// would reintroduce exactly the class of defect this module exists to fix.

import { isEmptyResult, toolKey } from "./completeness.js";

/** Tool keys whose emptiness is NOT a corpus gap. Single definition, two
 *  readers: this module (which note to write) and server/backlog/gaps.ts (which
 *  emptiness may file a ticket). They must never drift apart.
 *
 *  - `search_corpus` returns `hits: []` for a bad phrasing as often as for a
 *    real hole, and the model routinely retries with better terms.
 *  - the external tools are not the corpus; their emptiness is a web result.
 *  - `resolve_metric` failing means the words did not map, which the metric
 *    registry lane owns, not the ingestion backlog. */
export const NOT_A_GAP = new Set(["search_corpus", "web_search", "fetch_url", "perplexity_search", "resolve_metric"]);

/** Argument keys worth echoing back so the model can tell WHICH query came back
 *  empty when several tools ran in the same round. Deliberately a short
 *  allow-list of platform vocabulary — never the user's text. */
const ECHO_KEYS = [
  "dataset_id",
  "country",
  "countries",
  "parameter",
  "sector",
  "type",
  "status",
  "slug",
  "id",
  "indicator",
  "state",
  "outcome",
  "capex_max_usd",
  "capex_min_usd",
  "readiness",
];

/** `country=ECU parameter=salud` — the filters, not the question. */
function echoArgs(input: unknown): string {
  if (!input || typeof input !== "object") return "no filters";
  const a = input as Record<string, unknown>;
  const parts: string[] = [];
  for (const k of ECHO_KEYS) {
    const v = a[k];
    if (v == null || v === "") continue;
    parts.push(`${k}=${Array.isArray(v) ? v.join(",") : String(v).slice(0, 60)}`);
  }
  return parts.length ? parts.join(" ") : "no filters";
}

/**
 * The note to attach to an empty tool result, or null when the result is not
 * empty (the overwhelmingly common case, and the one where a note would be
 * actively harmful — a hedge attached to good data teaches the model to hedge).
 *
 * Pure. `toolName` + `input` + `result` + `isError` are exactly what the
 * handler's tool loop already holds at the point the tool_result block is
 * built; `isError` is the SAME gate the handler applies before
 * `recordToolOutcome`, so the wire and the telemetry agree about what counts
 * as evidence. This includes the err()-phrased "no data for …" shapes: an
 * is_error result is at most "could not retrieve", never proven absence, and
 * the failed-call note still bans fabrication either way.
 */
export function corpusEmptyNote(
  toolName: string,
  input: unknown,
  result: unknown,
  isError = false,
): string | null {
  if (!isEmptyResult(result)) return null;

  const key = toolKey(toolName, input);
  const filters = echoArgs(input);

  if (isError) {
    return `CALL FAILED for ${key} (${filters}). The result above is an error, not corpus content, and it is NOT evidence of absence: the corpus may well hold this. Fix the arguments and retry, or answer from the results you already have; if you cannot retrieve it, say plainly that you could not retrieve it, WITHOUT claiming Futuros lacks the data. Do not fabricate records either way, and do not claim any gap was logged.`;
  }

  if (NOT_A_GAP.has(toolName)) {
    return `ZERO RESULTS for ${key} (${filters}). This is NOT proof the corpus lacks the topic: this tool can come back empty on phrasing alone. Either retry with different terms or with a specific get_dataset call, or say plainly that you could not find it. Do not fabricate records either way, and do not claim any gap was logged.`;
  }

  return `ZERO RECORDS. The Futuros corpus holds nothing for ${key} with these arguments (${filters}). This is a real absence in the corpus, not a formatting or phrasing problem. You therefore have NOTHING to write this dataset from: do not produce a table, a row, a figure, a name, a date, a rate, a tenor, a grade, a ticket size or a count for it, from memory or from general knowledge. Any such value would be fabricated. Say plainly, in the first sentence, that Futuros does not hold this; name precisely what is missing (country, axis, measure); name the primary source that would publish it; then give only adjacent data you actually retrieved, labelled as adjacent rather than as the answer. Do NOT claim the gap was logged, ticketed or registered: the platform records it after your answer and shows the user its own backlog link, so you cannot observe whether that happened.`;
}

/**
 * The tool result as it should go ON THE WIRE to the model: the untouched result
 * when there is nothing to say, else a copy carrying `empty: true` and the note.
 *
 * A COPY, always. `outcome.result` itself must keep flowing unmodified to
 * `recordToolOutcome`, `collectReturnedIds` and `collectSourceValues` — the note
 * is model-facing prose, not provenance.
 *
 * The note lands under `corpus_empty_note`, never `note`: `search_corpus`,
 * `resolve_metric` and `find_pilots` already set their own `note`/`match_note`,
 * and clobbering an existing instruction would trade one silent failure for
 * another.
 *
 * A FAILED call never gets `empty: true` or `corpus_empty_note`: prompt rule 0
 * defines `empty: true` as PROOF the corpus holds nothing, so stamping it on an
 * error would license a fabricated absence claim. The failed-call note travels
 * under its own key.
 */
export function annotateEmptyResult(
  toolName: string,
  input: unknown,
  result: unknown,
  isError = false,
): unknown {
  const note = corpusEmptyNote(toolName, input, result, isError);
  if (note === null) return result;
  const extra = isError
    ? { call_failed_note: note }
    : { empty: true as const, corpus_empty_note: note };
  if (result && typeof result === "object" && !Array.isArray(result)) {
    return { ...(result as Record<string, unknown>), ...extra };
  }
  // `isEmptyResult(null)` is true, and a non-object result must not be spread.
  return { ...extra, ...(result == null ? {} : { result }) };
}
