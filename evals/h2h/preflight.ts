/** Print the freeze-checklist gates that can be decided from the tree.
 *  Does not lock. Does not spend. */
import { readFile } from "node:fs/promises";
import { loadQuestionSet } from "./questions/load.js";
import { r2Violations } from "./questions/audit-r2.js";
import { D1_TARGETS, D2_TARGETS } from "./questions/sample-anchors.js";
import { drawR1 } from "./r1-pilot.js";
import type { QuestionSet } from "./types.js";

export interface Gate {
  id: string;
  ok: boolean;
  detail: string;
}

export function languageMix(set: QuestionSet): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const t of set.jobTasks) {
    out[t.dimension] ??= { es: 0, en: 0, pt: 0 };
    out[t.dimension]![t.lang]++;
  }
  return out;
}

export async function preflight(): Promise<Gate[]> {
  const prereg = await readFile("evals/h2h/prereg/PREREGISTRATION.md", "utf8");
  const freezeHits = [...prereg.matchAll(/questions\.json`?\s+SHA-256\s*=\s*`?([^`\r\n]+)/g)];
  const freezeHex = freezeHits[0] ? /^[0-9a-f]{64}$/.test(freezeHits[0][1]!.trim()) : false;
  const { set } = await loadQuestionSet("evals/h2h/questions/seed.json", "public/data/citations.json");
  const raw = JSON.parse(await readFile("public/data/citations.json", "utf8")) as unknown;
  const citeIds = Array.isArray(raw)
    ? (raw as { id: string }[]).map((r) => r.id)
    : Object.keys(raw as Record<string, unknown>);
  const r2 = r2Violations(set.jobTasks, citeIds);
  const mix = languageMix(set);
  const d3pt = mix.D3?.pt ?? 0;
  const d4pt = mix.D4?.pt ?? 0;
  const d6pt = mix.D6?.pt ?? 0;
  const d1n = set.anchors.filter((a) => a.dimension === "D1").length;
  const d2n = set.anchors.filter((a) => a.dimension === "D2").length;
  let r1ok = false;
  let r1detail = "";
  try {
    const draw = drawR1(set.jobTasks);
    r1ok = draw.length === 20;
    r1detail = `draw ready (${draw.length} items); live score not run`;
  } catch (e) {
    r1detail = e instanceof Error ? e.message : String(e);
  }
  const p65 = prereg.includes("[FILLED AT PILOT COMPLETION, BEFORE THE LOCK]");
  return [
    {
      id: "freeze-unlocked",
      ok: freezeHits.length === 1 && freezeHex,
      detail: freezeHex ? `frozen ${freezeHits[0]![1]!.trim().slice(0, 12)}…` : `${freezeHits.length} freeze line(s)`,
    },
    {
      id: "anchors-d1",
      ok: d1n === Object.values(D1_TARGETS).reduce((a: number, b: number) => a + b, 0),
      detail: `D1 n=${d1n}`,
    },
    {
      id: "anchors-d2",
      ok: d2n === Object.values(D2_TARGETS).reduce((a: number, b: number) => a + b, 0),
      detail: `D2 n=${d2n}`,
    },
    { id: "r2", ok: r2.length === 0, detail: r2.length ? r2.map((v) => v.id).join(",") : "clean" },
    {
      id: "r3-pt-d3",
      ok: d3pt === 7,
      detail: `D3 pt=${d3pt}/75 (frozen seed; R3 20% target unmet)`,
    },
    { id: "r3-pt-d4", ok: d4pt === 9, detail: `D4 pt=${d4pt}/44 (frozen seed)` },
    { id: "r3-pt-d6", ok: d6pt === 7, detail: `D6 pt=${d6pt}/41 (frozen seed; R3 20% target unmet)` },
    { id: "r1-draw", ok: r1ok, detail: r1detail },
    {
      id: "p6-slots",
      ok: !p65,
      detail: p65
        ? "§P.6.5/§P.6.6 still empty — live 360-gen sweep required before lock"
        : "slots filled",
    },
    {
      id: "lock",
      ok: freezeHex,
      detail: freezeHex
        ? "§5 is a 64-hex; lock.json is the committed record"
        : "human-only; lockPreregVerified must keep refusing until §5 is a 64-hex",
    },
    {
      id: "spend",
      ok: false,
      detail: "R1 --live, robustness --live, Vast.ai rent, phase-0: human spend gates",
    },
    {
      id: "vast-credit",
      ok: false,
      detail: "Vast.ai credit is spendable (`credit`, not `balance`); rent is still post-lock. Check: bun evals/h2h/box/vast-status.ts",
    },
  ];
}

if (import.meta.main) {
  const gates = await preflight();
  for (const g of gates) console.log(`${g.ok ? "OK " : "NO "} ${g.id} — ${g.detail}`);
  const readyToLock = gates.filter((g) => !["p6-slots", "lock", "spend", "r1-draw"].includes(g.id)).every((g) => g.ok);
  console.log(readyToLock ? "tree-ready for paid pilots" : "tree not yet ready for paid pilots");
}
