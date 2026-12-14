/** R2: no corpus-internal identifier in question text. */
import type { JobTask } from "../types.js";

const DENY = [
  /\bfuturos\b/i,
  /\bindice-futuros\b/i,
  /\bcorpusCitationId\b/i,
  /\bpublic\/data\//i,
  /\bcitations\.json\b/i,
];

export function r2Violations(
  tasks: readonly JobTask[],
  citationIds: readonly string[],
): { id: string; reason: string }[] {
  const cites = citationIds.filter((id) => id.length >= 6);
  const out: { id: string; reason: string }[] = [];
  for (const t of tasks) {
    for (const re of DENY) {
      if (re.test(t.question)) out.push({ id: t.id, reason: `denylist ${re}` });
    }
    for (const cid of cites) {
      if (t.question.includes(cid)) out.push({ id: t.id, reason: `citation id ${cid}` });
    }
  }
  return out;
}
