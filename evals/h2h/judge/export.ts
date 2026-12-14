/** Blinded judge export/ingest — the PRIMARY judging path (ruling F8).
 *  A human pastes each exported bundle into two non-Anthropic frontier models
 *  and pastes each JSON reply back into `ingestVerdicts`. Blinding is enforced
 *  HERE and tested, not eyeballed: arm labels never enter a bundle, every
 *  Futuros tell is stripped, order is shuffled from the recorded seed, and the
 *  blindId→(question,arm,framing) map never leaves judge-map.json, which is
 *  not part of the export. Claude is arms A and B, so Claude never judges. */

import { readFileSync } from "node:fs";
import type { Arm, Framing } from "../types.js";
import { buildJudgePrompt, type JudgeItem } from "./rubric.js";

export interface JudgeExportRow {
  id: string;
  arm: Arm;
  framing: Framing;
  question: string;
  answer: string;
  rubric: string[];
  /** Per-answer cost/latency (MF9) — carried through to the map so the results
   *  table can report them per arm; null when the arm didn't record them. */
  costUsd?: number | null;
  latencyMs?: number | null;
}

export type JudgeMapEntry =
  | {
      kind: "real";
      id: string;
      arm: Arm;
      framing: Framing;
      costUsd: number | null;
      latencyMs: number | null;
    }
  | {
      /** Gold calibration item (spec §9.1) — pre-scored, interleaved into every
       *  bundle, indistinguishable from a real item in the bundle text. The
       *  expected bands live ONLY here, never in the export. */
      kind: "gold";
      goldId: string;
      expectedBands: Record<string, { lo: number; hi: number }>;
    };

export interface IngestedVerdict {
  blindId: string;
  decision_usefulness: number;
  actionability: number;
  jurisdictional_specificity: number;
  epistemic_calibration: number;
  rationale: string;
}

/** Remove every token that identifies arm B (and double-counts provenance,
 *  which code already scores under D5): [[cite:id]] markers, closed AND
 *  dangling ```-fences with their contents, GFM table rows, the literal
 *  strings "futuros"/"cite:", then normalise whitespace. */
export function stripTells(text: string): string {
  return (
    text
      // Closed fenced blocks first (viz/pilots payloads are themselves tells).
      .replace(/```[\s\S]*?```/g, " ")
      // A dangling fence only occurs at truncation; everything after it is
      // fence content, so drop to the end.
      .replace(/```[\s\S]*$/, " ")
      // Cite tokens BEFORE the dangling-bracket rule below, so a line whose
      // only bracket is cite residue keeps its prose instead of being eaten.
      .replace(/\[\[cite:[^\]]*\]\]/gi, " ")
      // Dangling cite residue at a truncation point ("[[cite:wb-gdp-").
      .replace(/\[\[cite:[^\]\n]*$/gim, " ")
      // Any LINE carrying a markdown link to an internal route: arm B's prompt
      // closes answers with workbench deep-links and embeddable boards
      // (server/chat/prompt.ts:202-203) that no other arm produces, and the
      // lead-in phrase around the link is as identifying as the link itself.
      .replace(/^.*\[[^\]]*\]\(\/[^)]*\).*$/gm, " ")
      // …including one TRUNCATED before the closing paren: the deep-link is
      // mandated as the answer's FINAL line, so a max_tokens cut lands on it
      // disproportionately, and the unclosed link is just as identifying.
      .replace(/^.*\[[^\]]*\]\(\/\S*$/gm, " ")
      // …and a cut inside the link TEXT ("[explo" / "[explorar]("): a final
      // line ending in an unclosed bracket is truncation residue, and the
      // prompt-mandated lead-in around it identifies the producer by itself.
      // End-of-text only, analogous to the dangling-cite rule.
      .replace(/\n?[^\n]*\[[^\]\n]*(\]\()?$/, " ")
      // Whole URLs, BEFORE the literal-futuros replace — otherwise the domain
      // strip leaves an "https:// .xyz/atlas/COL" skeleton behind.
      .replace(/https?:\/\/\S+/gi, " ")
      // GFM table rows: leading-pipe style (with or without trailing pipe)…
      .replace(/^\s*\|.*$/gm, " ")
      // …and headerless style — any line with ≥2 interior pipes.
      .replace(/^(?=(?:[^|\n]*\|){2})[^\n]*$/gm, " ")
      .replace(/futuros/gi, " ")
      // Arms A/B are Claude — a judge seeing the producer name is unblinded.
      .replace(/\b(claude|anthropic|sonnet(?:\s*4(?:\.\d+)?)?)\b/gi, " ")
      .replace(/latam[- ]?gpt/gi, " ")
      .replace(/cite:/gi, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\s*\n\s*(\n\s*)*/g, "\n")
      .trim()
  );
}

interface GoldItem {
  id: string;
  question: string;
  answer: string;
  expectedBands: Record<string, { lo: number; hi: number }>;
}

function loadGolds(): GoldItem[] {
  const raw = readFileSync(new URL("../questions/golds.json", import.meta.url), "utf8");
  return (JSON.parse(raw) as { golds: GoldItem[] }).golds;
}

/** mulberry32 — same deterministic PRNG as the stats bootstrap. The shuffle
 *  must be reproducible from the recorded seed, so Math.random is unusable. */
function rng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Produce pasteable judge bundles (≤ itemsPerBundle items each, golds
 *  included) plus the id map that stays behind in judge-map.json. */
export function exportJudgeBundles(
  rows: JudgeExportRow[],
  seed: number,
  itemsPerBundle = 40,
): { bundles: string[]; map: Record<string, JudgeMapEntry> } {
  const golds = loadGolds();
  const rand = rng(seed);

  // Seeded Fisher–Yates over the real rows.
  const shuffled = rows.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  const realPerBundle = Math.max(1, itemsPerBundle - golds.length);
  const bundles: string[] = [];
  const map: Record<string, JudgeMapEntry> = {};
  let counter = 0;

  for (let start = 0; start < shuffled.length; start += realPerBundle) {
    const chunk = shuffled.slice(start, start + realPerBundle);
    // Blinded items paired with their (map-only) identity.
    const entries: Array<{ item: JudgeItem; meta: JudgeMapEntry }> = chunk.map((row) => ({
      item: {
        question: stripTells(row.question),
        answer: stripTells(row.answer),
        rubric: row.rubric,
      },
      meta: {
        kind: "real",
        id: row.id,
        arm: row.arm,
        framing: row.framing,
        costUsd: row.costUsd ?? null,
        latencyMs: row.latencyMs ?? null,
      },
    }));
    // Interleave ALL golds at seeded positions — same stripping, same shape,
    // nothing in the bundle text distinguishes them.
    for (const gold of golds) {
      const at = Math.floor(rand() * (entries.length + 1));
      entries.splice(at, 0, {
        item: {
          question: stripTells(gold.question),
          answer: stripTells(gold.answer),
          rubric: [],
        },
        meta: { kind: "gold", goldId: gold.id, expectedBands: gold.expectedBands },
      });
    }
    // Blind ids are assigned over the final order, so gold ids sit in-sequence
    // with real ones.
    for (const { item, meta } of entries) {
      const blindId = `item-${String(++counter).padStart(3, "0")}`;
      item.id = blindId;
      map[blindId] = meta;
    }
    bundles.push(buildJudgePrompt(entries.map((e) => e.item)));
  }

  return { bundles, map };
}

/** Parse one pasted judge reply (tolerant of prose and code fences around the
 *  JSON). Throws naming any missing or unknown blind ids — the human repastes
 *  rather than silently losing rows. `goldsPassed` is false when ≥2 golds
 *  score outside their expected band on any listed axis (spec §9.1: that
 *  bundle is re-run; persistent failure discards the judge). */
export function ingestVerdicts(
  raw: string,
  expectedBlindIds: string[],
  golds?: Record<string, Array<{ axis: string; lo: number; hi: number }>>,
): { verdicts: IngestedVerdict[]; goldsPassed: boolean } {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("unparseable judge reply: no JSON object found");
  let parsed: { verdicts?: unknown[] };
  try {
    parsed = JSON.parse(m[0]) as { verdicts?: unknown[] };
  } catch (e) {
    throw new Error(`unparseable judge reply: ${(e as Error).message}`);
  }
  if (!Array.isArray(parsed.verdicts)) {
    throw new Error("unparseable judge reply: no verdicts array");
  }

  const AXES = [
    "decision_usefulness",
    "actionability",
    "jurisdictional_specificity",
    "epistemic_calibration",
  ] as const;
  const verdicts: IngestedVerdict[] = parsed.verdicts.map((entry) => {
    const v = (entry ?? {}) as Record<string, unknown>;
    const rawId = v.blindId ?? v.id;
    const blindId = typeof rawId === "string" ? rawId : "";
    // REAL items get strict axis parsing: a reply omitting an axis must throw
    // naming the item and axis — zero-filling is worst-score coercion the
    // downstream stats can't detect. GOLD items keep the coercion so a gold
    // scored weird fails its bands loudly instead of crashing the ingest.
    const isGold = golds != null && blindId in golds;
    const axis = (name: (typeof AXES)[number]): number => {
      const raw = v[name];
      if (typeof raw === "number" && Number.isFinite(raw)) return raw;
      if (isGold) return 0;
      throw new Error(
        `judge reply missing or non-numeric axis "${name}" on real item ${blindId || "<unidentified>"}`,
      );
    };
    return {
      blindId,
      decision_usefulness: axis("decision_usefulness"),
      actionability: axis("actionability"),
      jurisdictional_specificity: axis("jurisdictional_specificity"),
      epistemic_calibration: axis("epistemic_calibration"),
      rationale: typeof v.rationale === "string" ? v.rationale : "",
    };
  });

  const got = new Set(verdicts.map((v) => v.blindId));
  const expected = new Set(expectedBlindIds);
  const missing = expectedBlindIds.filter((id) => !got.has(id));
  const unknown = [...got].filter((id) => !expected.has(id));
  if (missing.length || unknown.length) {
    throw new Error(
      `judge reply id mismatch — missing: [${missing.join(", ")}] unknown: [${unknown.join(", ")}]`,
    );
  }

  let failedGolds = 0;
  if (golds) {
    const byId = new Map(verdicts.map((v) => [v.blindId, v]));
    for (const [blindId, bands] of Object.entries(golds)) {
      const v = byId.get(blindId);
      if (!v) continue; // absence already threw above when expected
      const outOfBand = bands.some(({ axis, lo, hi }) => {
        const score = (v as unknown as Record<string, unknown>)[axis];
        return typeof score !== "number" || score < lo || score > hi;
      });
      if (outOfBand) failedGolds++;
    }
  }

  return { verdicts, goldsPassed: failedGolds < 2 };
}
