/** Strict shape-check for a pasted judge reply. Does not score, does not
 *  zero-fill, does not call a model. Used to confirm Cursor GPT/Gemini
 *  return clean JSON from a fresh-chat paste of INSTRUCTIONS. */
import { AXES, INSTRUCTIONS, buildJudgePrompt, type JudgeItem } from "./rubric.js";

export const PROBE_ITEM: JudgeItem = {
  id: "probe-001",
  question: "¿Cuál es la esperanza de vida en Colombia según el Banco Mundial?",
  answer: "Según el Banco Mundial, la esperanza de vida en Colombia fue 77.8 años en 2024.",
  rubric: [],
};

export function probePaste(): string {
  return buildJudgePrompt([PROBE_ITEM]);
}

export interface ProbeOk {
  ok: true;
  n: number;
}

export interface ProbeFail {
  ok: false;
  error: string;
}

export function probeJudgeJson(raw: string): ProbeOk | ProbeFail {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return { ok: false, error: "no JSON object found" };
  let parsed: { verdicts?: unknown };
  try {
    parsed = JSON.parse(m[0]) as { verdicts?: unknown };
  } catch (e) {
    return { ok: false, error: `JSON.parse: ${(e as Error).message}` };
  }
  if (!Array.isArray(parsed.verdicts) || parsed.verdicts.length === 0) {
    return { ok: false, error: "verdicts must be a non-empty array" };
  }
  for (const [i, entry] of parsed.verdicts.entries()) {
    const v = (entry ?? {}) as Record<string, unknown>;
    const id = v.id ?? v.blindId;
    if (typeof id !== "string" || !id.trim()) {
      return { ok: false, error: `verdict ${i} missing id` };
    }
    if (typeof v.rationale !== "string" || !v.rationale.trim()) {
      return { ok: false, error: `verdict ${i} (${id}) rationale is empty` };
    }
    for (const axis of AXES) {
      const n = v[axis];
      if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > 3) {
        return { ok: false, error: `verdict ${i} (${id}) axis ${axis} must be an integer 0–3` };
      }
    }
  }
  return { ok: true, n: parsed.verdicts.length };
}

async function main(): Promise<void> {
  if (process.argv.includes("--check")) {
    const { stdin } = process;
    const chunks: Buffer[] = [];
    for await (const c of stdin) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString("utf8");
    const r = probeJudgeJson(raw);
    if (!r.ok) {
      console.error(r.error);
      process.exit(1);
    }
    console.log(JSON.stringify(r));
    return;
  }
  console.log(INSTRUCTIONS.length ? probePaste() : "");
}

if (import.meta.main) await main();
