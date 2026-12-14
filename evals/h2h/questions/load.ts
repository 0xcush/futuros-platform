// evals/h2h/questions/load.ts
import { readFile } from "node:fs/promises";
import { freezeQuestionSet } from "../manifest.js";
import { resolveExpected, type CitationRecord } from "../groundtruth.js";
import type { JobTask, QuestionSet } from "../types.js";

/** Dimension-conditional EV shape. Numeric accuracy is binary, so a scored
 *  item carries at most one expected value. Abstention items (D6 fabrication
 *  test) carry none. `corpusAgrees: false` is a G3 defect and is refused
 *  pre-lock. Zero-EV non-abstention D3/D4 items are legal — they are scored
 *  on mustMention / the 4-axis rubric, not the numeric primary. */
export function assertExpectedValueShape(tasks: readonly JobTask[]): void {
  const multi = tasks.filter((t) => t.expectedValues.length > 1).map((t) => t.id);
  if (multi.length) throw new Error(`more than one expectedValue on: ${multi.join(", ")}`);

  const abstentionWithEv = tasks
    .filter((t) => t.expectAbstention && t.expectedValues.length > 0)
    .map((t) => t.id);
  if (abstentionWithEv.length) {
    throw new Error(`abstention items must carry zero expectedValues: ${abstentionWithEv.join(", ")}`);
  }

  const disagreed = tasks.flatMap((t) =>
    t.expectedValues.filter((ev) => ev.corpusAgrees === false).map((ev) => `${t.id}:${ev.corpusCitationId}`),
  );
  if (disagreed.length) {
    throw new Error(`corpusAgrees:false must be dropped pre-lock: ${disagreed.join(", ")}`);
  }
}

export async function loadQuestionSet(
  path: string,
  citationsPath: string,
): Promise<{ set: QuestionSet; sha256: string }> {
  const set = JSON.parse(await readFile(path, "utf8")) as QuestionSet;
  const raw = JSON.parse(await readFile(citationsPath, "utf8")) as unknown;
  // citations.json is either an array of records or an object keyed by id.
  const citations: CitationRecord[] = Array.isArray(raw)
    ? (raw as CitationRecord[])
    : Object.entries(raw as Record<string, Record<string, unknown>>).map(([id, v]) => ({ ...v, id }));

  assertExpectedValueShape(set.jobTasks);

  const r = resolveExpected(set.jobTasks, citations);
  if (!r.ok) throw new Error(`unknown citation ids: ${r.missing.join(", ")}`);

  return { set, sha256: freezeQuestionSet(set).sha256 };
}
