// evals/h2h/groundtruth.ts
import type { JobTask } from "./types.js";

export type CitationRecord = { id: string; [k: string]: unknown };

export function resolveExpected(
  tasks: JobTask[],
  citations: CitationRecord[],
): { ok: true } | { ok: false; missing: string[] } {
  const known = new Set(citations.map((c) => c.id));
  const knownLower = new Set(citations.map((c) => c.id.toLowerCase()));
  const missing: string[] = [];
  for (const t of tasks) {
    for (const ev of t.expectedValues) {
      if (!known.has(ev.corpusCitationId) && !knownLower.has(ev.corpusCitationId.toLowerCase())) {
        missing.push(`${t.id}:${ev.corpusCitationId}`);
      }
    }
  }
  return missing.length ? { ok: false, missing } : { ok: true };
}
