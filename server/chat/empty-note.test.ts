import { describe, expect, test } from "bun:test";
import { annotateEmptyResult, corpusEmptyNote, NOT_A_GAP } from "./empty-note.js";

// The measured failure this defends: a financing question logged
// `get_dataset(financing) -> 0 records` twice, filed a gap ticket, and the answer
// then printed a six-row instrument table with tenors, rates and concessionality
// grades anyway. On the wire that empty result was 68 bytes of
// `{"dataset":"financing","total_matches":0,"returned":0,"records":[]}` with no
// prose and no prohibition.

const EMPTY_INDEX = { dataset: "financing", total_matches: 0, returned: 0, records: [] };
const POPULATED = {
  dataset: "financing",
  total_matches: 4,
  returned: 4,
  records: [{ slug: "idb-lab-financing" }, { slug: "fonplata-loan" }, { slug: "unodc-line" }, { slug: "paho-health-promotion" }],
};

describe("corpusEmptyNote — a real corpus absence", () => {
  test("names the tool key and echoes the filters, not the question", () => {
    const note = corpusEmptyNote("get_dataset", { dataset_id: "financing", country: "ECU", sector: "salud" }, EMPTY_INDEX);
    expect(note).toContain("get_dataset:financing");
    expect(note).toContain("country=ECU");
    expect(note).toContain("sector=salud");
  });

  test("bans the fabrication that actually happened: a table of terms", () => {
    const note = corpusEmptyNote("get_dataset", { dataset_id: "financing" }, EMPTY_INDEX) ?? "";
    expect(note).toContain("ZERO RECORDS");
    expect(note).toContain("do not produce a table");
    for (const banned of ["rate", "tenor", "grade", "ticket size"]) expect(note).toContain(banned);
    expect(note).toContain("would be fabricated");
  });

  test("forbids the false self-claim about filing a ticket", () => {
    // A live answer asserted "Futuros registra automáticamente estos gaps en el
    // backlog público" while telemetry showed zero tickets. The model cannot
    // observe the write: it happens after the answer ends.
    const note = corpusEmptyNote("get_dataset", { dataset_id: "regulation", country: "ECU" }, EMPTY_INDEX) ?? "";
    expect(note).toContain("Do NOT claim the gap was logged");
  });

  test("fires for an empty payload array in cell mode, which nests under record", () => {
    expect(corpusEmptyNote("get_parameter_data", { parameter: "salud", country: "BRB" }, { record: { indicators: [] } })).toContain(
      "ZERO RECORDS",
    );
  });
});

describe("corpusEmptyNote — a retryable tool", () => {
  test("search_corpus emptiness is NOT presented as proof of absence", () => {
    const note = corpusEmptyNote("search_corpus", { query: "zzqqxx" }, { hits: [] }) ?? "";
    expect(note).toContain("ZERO RESULTS");
    expect(note).toContain("NOT proof");
    expect(note).toContain("phrasing alone");
    // It must NOT carry the real-absence wording, or the model would tell the
    // user the corpus lacks a topic it may well hold under other terms.
    expect(note).not.toContain("real absence in the corpus");
  });

  test("resolve_metric's own `matches: []` is NOT treated as empty here, by design", () => {
    // `matches` is deliberately absent from the shared PAYLOAD_ARRAY_KEYS, so the
    // shared emptiness predicate does not fire on it — and widening that list to
    // suit this note would change `returnedEmpty` (and therefore completeness's
    // n/a grading) across the whole product. It costs nothing: resolve_metric
    // already returns its OWN prose note saying the corpus does not track the
    // metric, which is the same instruction by another route.
    expect(corpusEmptyNote("resolve_metric", { query: "zzqqxx" }, { matches: [] })).toBeNull();
    // A shape the shared predicate DOES recognise still gets the retryable note.
    const note = corpusEmptyNote("resolve_metric", { query: "zzqqxx" }, { hits: [] }) ?? "";
    expect(note).toContain("NOT proof");
    expect(note).toContain("do not claim any gap was logged");
  });

  test("the two variants are keyed to NOT_A_GAP, one vocabulary for both readers", () => {
    // If this drifted, the note the model reads and the ticket the platform files
    // could disagree about which tools mean absence — the meta-bug being fixed.
    for (const tool of NOT_A_GAP) {
      expect(corpusEmptyNote(tool, {}, { hits: [] })).toContain("NOT proof");
    }
  });
});

describe("corpusEmptyNote — silent when there is nothing to say", () => {
  test("a populated result gets NO note (a hedge on good data teaches hedging)", () => {
    expect(corpusEmptyNote("get_dataset", { dataset_id: "financing" }, POPULATED)).toBeNull();
  });

  test("a non-object result does not throw and is not annotated", () => {
    expect(corpusEmptyNote("compute", {}, "some string")).toBeNull();
    expect(corpusEmptyNote("compute", {}, 42)).toBeNull();
  });

  test("null is empty (isEmptyResult says so) and is handled without spreading", () => {
    expect(corpusEmptyNote("get_dataset", { dataset_id: "financing" }, null)).toContain("ZERO RECORDS");
    const out = annotateEmptyResult("get_dataset", { dataset_id: "financing" }, null) as Record<string, unknown>;
    expect(out.empty).toBe(true);
    expect(typeof out.corpus_empty_note).toBe("string");
  });
});

describe("corpusEmptyNote — a FAILED call is never presented as absence", () => {
  // The handler already refuses to record is_error outcomes (no returnedEmpty,
  // no "n/a" grade, no gap ticket) precisely so an outage cannot masquerade as
  // absence — but every error result is `{error: …}`, which the shared
  // emptiness predicate counts as empty, so the WIRE used to stamp the
  // "real absence" note on it and the compliant model opened with "Futuros no
  // tiene ese dato" over a transient failure or an argument typo.
  test("a handler-synthesized outage gets the failed-call note, not the absence note", () => {
    const note = corpusEmptyNote("get_dataset", { dataset_id: "regulation", country: "BRA" }, { error: "tool execution failed" }, true) ?? "";
    expect(note).toContain("CALL FAILED");
    expect(note).toContain("NOT evidence of absence");
    expect(note).toContain("could not retrieve");
    expect(note).not.toContain("real absence in the corpus");
    expect(note).not.toContain("ZERO RECORDS");
  });

  test("even an err()-phrased no-data message is 'could not retrieve', not proven absence", () => {
    // tools.ts err("no news for …") sets isError, so the handler never records
    // it as returnedEmpty either; the wire must agree with that verdict.
    const note = corpusEmptyNote("get_news", { parameter: "salud", country: "ECU" }, { error: "no news for parameter=salud country=ECU" }, true) ?? "";
    expect(note).toContain("CALL FAILED");
    expect(note).not.toContain("real absence in the corpus");
  });

  test("the failed-call note still bans fabrication and the ticket self-claim", () => {
    const note = corpusEmptyNote("get_parameter_data", { parameter: "salud", country: "BRA" }, { error: "time budget exhausted" }, true) ?? "";
    expect(note).toContain("Do not fabricate");
    expect(note).toContain("do not claim any gap was logged");
  });

  test("isError defaults to false: every existing caller keeps the absence semantics", () => {
    expect(corpusEmptyNote("get_dataset", { dataset_id: "financing" }, EMPTY_INDEX)).toContain("ZERO RECORDS");
  });
});

describe("annotateEmptyResult", () => {
  test("a failed call never carries `empty: true` (prompt rule 0 keys on it as PROOF)", () => {
    const out = annotateEmptyResult("get_dataset", { dataset_id: "regulation", country: "BRA" }, { error: "tool execution failed" }, true) as Record<string, unknown>;
    expect(out.empty).toBeUndefined();
    expect(out.corpus_empty_note).toBeUndefined();
    expect(out.call_failed_note).toContain("NOT evidence of absence");
    expect(out.error).toBe("tool execution failed");
  });

  test("returns the SAME object untouched when not empty", () => {
    expect(annotateEmptyResult("get_dataset", { dataset_id: "financing" }, POPULATED)).toBe(POPULATED);
  });

  test("annotates a COPY, leaving the original result for the provenance path", () => {
    const original = { ...EMPTY_INDEX };
    const out = annotateEmptyResult("get_dataset", { dataset_id: "financing" }, original) as Record<string, unknown>;
    expect(out).not.toBe(original);
    expect(original).not.toHaveProperty("corpus_empty_note");
    expect(out.empty).toBe(true);
    expect(out.total_matches).toBe(0);
  });

  test("never clobbers a tool's own `note`", () => {
    // search_corpus, resolve_metric and find_pilots all set `note`/`match_note`
    // already; overwriting one would trade a silent failure for a silent failure.
    const withNote = { hits: [], note: "No corpus matches. Say so plainly." };
    const out = annotateEmptyResult("search_corpus", { query: "x" }, withNote) as Record<string, unknown>;
    expect(out.note).toBe("No corpus matches. Say so plainly.");
    expect(out.corpus_empty_note).toContain("NOT proof");
  });
});
