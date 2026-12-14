import { createHash } from "node:crypto";
import type { QuestionSet } from "./types.js";

/** Deterministic JSON: object keys sorted recursively, so a re-serialised set
 *  with different insertion order hashes identically. Arrays keep their order —
 *  question order is part of the instrument. */
function canonical(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(canonical);
  if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o).sort()) out[k] = canonical(o[k]);
    return out;
  }
  return node;
}

export function freezeQuestionSet(set: QuestionSet): { json: string; sha256: string } {
  const json = JSON.stringify(canonical(set));
  return { json, sha256: createHash("sha256").update(json).digest("hex") };
}
