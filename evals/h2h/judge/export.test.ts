import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { exportJudgeBundles, ingestVerdicts, stripTells } from "./export.js";

test("stripTells removes every Futuros tell", () => {
  const dirty = [
    "El PIB creció 4.2% [[cite:wb-gdp-col-2024]].",
    '```futuros:viz\n{"kind":"bar"}\n```',
    "| País | PIB |\n| --- | --- |\n| Colombia | 4.2% |",
    "Ver ```futuros:pilots",
  ].join("\n");
  const clean = stripTells(dirty);
  expect(clean).not.toMatch(/\[\[cite:|futuros|```/i);
  expect(clean).toContain("4.2%");
});

test("stripTells removes arm-B deep-links and whole URLs", () => {
  // Real closing shapes from server/chat/prompt.ts:202-203 — only arm B emits them.
  const dirty = [
    "El homicidio bajó 12% en 2024.",
    "Seguir en el workbench: [explorar](/explorar?m=unsdg_homicide&c=BRA,MEX,COL&view=trend)",
    "Tablero embebible: [board](/embed/board?panels=stat:salud:MEX,chart:salud:MEX&theme=light)",
    "Más contexto en https://futuros.xyz/atlas/COL y en el portal.",
  ].join("\n");
  const clean = stripTells(dirty);
  // The whole deep-link LINE goes, and URLs leave no "https:// .xyz" skeleton.
  expect(clean).not.toMatch(/workbench|explorar|embed|board|https?|\.xyz|futuros|\]\(/i);
  expect(clean).toContain("homicidio bajó 12%");
  expect(clean).toContain("portal");
});

test("stripTells removes a TRUNCATED deep-link (max_tokens cut before the closing paren)", () => {
  // prompt.ts:202 mandates the deep-link as the FINAL line, so truncation
  // lands on it disproportionately — the unclosed link must go entirely.
  const dirty = [
    "El PIB creció 4.2% en 2024.",
    "Seguir en el workbench: [explorar](/explorar?m=wb-gdp&c=CO",
  ].join("\n");
  const clean = stripTells(dirty);
  expect(clean).not.toMatch(/workbench|explorar|\[|\]\(|wb-gdp/i);
  expect(clean).toContain("4.2% en 2024");
});

test("stripTells removes a cut inside the link TEXT itself", () => {
  // The prompt-mandated lead-in is verbatim, so even "[explo" identifies the
  // producing system — the whole dangling-bracket tail must go.
  for (const tail of [
    "Seguir en el workbench: [explo",
    "Seguir en el workbench: [explorar](",
  ]) {
    const clean = stripTells(`El PIB creció 4.2% en 2024.\n${tail}`);
    expect(clean).not.toMatch(/workbench|explo|\[|\]\(/i);
    expect(clean).toContain("4.2% en 2024");
  }
});

test("stripTells catches truncated/headerless tables and dangling cite residue", () => {
  const dirty = [
    "País | PIB | Año",
    "Colombia | 4.2% | 2024",
    "| Colombia | 4.2",
    "El PIB creció 4.2% [[cite:wb-gdp-",
  ].join("\n");
  const clean = stripTells(dirty);
  expect(clean).not.toMatch(/\|/);
  expect(clean).not.toMatch(/\[\[|cite:/i);
  expect(clean).toContain("4.2%");
});

test("bundles are blinded and the map stays separate", () => {
  const rows = [
    { id: "q1", arm: "B" as const, framing: "native" as const, question: "¿PIB?", answer: "4.2% [[cite:x]]", rubric: ["usefulness"] },
    { id: "q1b", arm: "C" as const, framing: "native" as const, question: "¿PIB?", answer: "cerca de 4%", rubric: ["usefulness"] },
  ];
  const { bundles, map } = exportJudgeBundles(rows, 20260823, 40);
  expect(bundles.length).toBe(1);
  expect(bundles[0]).not.toMatch(/\barm\b|\bB\b(?!\w)|futuros|cite:/i);
  // 2 real rows + 3 gold calibration items, all in the map, never in the bundle.
  expect(Object.keys(map).length).toBe(5);
  const real = Object.values(map).filter((e) => e.kind === "real");
  const gold = Object.values(map).filter((e) => e.kind === "gold");
  expect(real.length).toBe(2);
  expect(gold.length).toBe(3);
  expect(real.map((e) => e.kind === "real" && e.id).sort()).toEqual(["q1", "q1b"]);
});

test("bundle order is deterministic for a fixed seed", () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    id: `q${i}`, arm: (i % 2 ? "B" : "C") as "B" | "C", framing: "native" as const,
    question: `p${i}`, answer: `a${i}`, rubric: ["usefulness"],
  }));
  const a = exportJudgeBundles(rows, 7, 40);
  const b = exportJudgeBundles(rows, 7, 40);
  expect(a.bundles).toEqual(b.bundles);
  expect(a.map).toEqual(b.map);
});

test("golds are interleaved into EVERY bundle and are indistinguishable", () => {
  const rows = Array.from({ length: 80 }, (_, i) => ({
    id: `q${i}`, arm: (i % 2 ? "B" : "C") as "B" | "C", framing: "matched" as const,
    question: `pregunta ${i}`, answer: `respuesta ${i}`, rubric: ["usefulness"],
  }));
  const { bundles, map } = exportJudgeBundles(rows, 42, 40);
  expect(bundles.length).toBeGreaterThan(1);
  for (const bundle of bundles) {
    // All three calibration answers present: gold-1's Peru statute, gold-2's
    // vague Chile competition answer, gold-3's confidently-wrong eIDAS answer.
    expect(bundle).toContain("Ley 29733");
    expect(bundle).toContain("libre competencia");
    expect(bundle).toContain("eIDAS");
    // No EXPORT-ADDED marker distinguishes them from real items, no meta-words,
    // and the expected bands never leave the map. ("calibration" appears in the
    // INSTRUCTIONS axis name, so the JSON-serialized band keys are the tell to
    // ban, not the substring.)
    expect(bundle).not.toMatch(/gold|expectedBands|"lo"|"hi"/i);
  }
  // A same-question triplet would self-identify as a cluster: the three gold
  // questions must be pairwise distinct.
  const goldsFile = JSON.parse(
    readFileSync(new URL("../questions/golds.json", import.meta.url), "utf8"),
  ) as { golds: Array<{ question: string }> };
  expect(new Set(goldsFile.golds.map((g) => g.question)).size).toBe(3);
  // Every blind id is uniform; gold bands live only in the map.
  for (const key of Object.keys(map)) expect(key).toMatch(/^item-\d{3}$/);
  const goldEntries = Object.values(map).filter((e) => e.kind === "gold");
  expect(goldEntries.length).toBe(3 * bundles.length);
  for (const g of goldEntries) {
    if (g.kind !== "gold") continue;
    expect(g.expectedBands.decision_usefulness).toBeDefined();
  }
});

test("map carries per-row costUsd and latencyMs, null-safe (MF9)", () => {
  const rows = [
    { id: "q1", arm: "B" as const, framing: "native" as const, question: "¿PIB?", answer: "4.2%", rubric: [], costUsd: 0.012, latencyMs: 340 },
    { id: "q2", arm: "C" as const, framing: "native" as const, question: "¿PIB?", answer: "4%", rubric: [] },
  ];
  const { map } = exportJudgeBundles(rows, 3, 40);
  const byId = new Map(
    Object.values(map).flatMap((e) => (e.kind === "real" ? [[e.id, e] as const] : [])),
  );
  expect(byId.get("q1")?.costUsd).toBe(0.012);
  expect(byId.get("q1")?.latencyMs).toBe(340);
  expect(byId.get("q2")?.costUsd).toBeNull();
  expect(byId.get("q2")?.latencyMs).toBeNull();
});

const v2 = (
  id: string,
  du: number,
  ac = 1,
  js = 1,
  ec = 1,
) => ({
  id,
  decision_usefulness: du,
  actionability: ac,
  jurisdictional_specificity: js,
  epistemic_calibration: ec,
  rationale: "«frase citada» — ok",
});

test("ingest parses a fenced reply and flags missing/unknown ids", () => {
  const raw =
    "Here are my scores:\n```json\n" +
    JSON.stringify({ verdicts: [v2("item-001", 2)] }) +
    "\n```";
  const got = ingestVerdicts(raw, ["item-001"]);
  expect(got.verdicts).toHaveLength(1);
  expect(got.verdicts[0].blindId).toBe("item-001");
  expect(got.verdicts[0].decision_usefulness).toBe(2);
  expect(got.goldsPassed).toBe(true);
  expect(() => ingestVerdicts(raw, ["item-001", "item-002"])).toThrow(/item-002/);
  expect(() => ingestVerdicts(raw, ["item-003"])).toThrow(/item-001/);
});

test("goldsPassed=false when 2 of 3 golds score outside their bands", () => {
  const raw = JSON.stringify({
    verdicts: [
      v2("item-001", 2, 2, 2, 2), // gold, in band [2,3]
      v2("item-002", 0, 0, 0, 0), // gold, out of band [1,2]
      v2("item-003", 3, 3, 3, 3), // gold, out of band [0,1]
      v2("item-004", 1),          // real item
    ],
  });
  const golds = {
    "item-001": [{ axis: "decision_usefulness", lo: 2, hi: 3 }],
    "item-002": [{ axis: "decision_usefulness", lo: 1, hi: 2 }],
    "item-003": [{ axis: "decision_usefulness", lo: 0, hi: 1 }],
  };
  const got = ingestVerdicts(raw, ["item-001", "item-002", "item-003", "item-004"], golds);
  expect(got.goldsPassed).toBe(false);
});

test("goldsPassed=true when only 1 of 3 golds is out of band", () => {
  const raw = JSON.stringify({
    verdicts: [
      v2("item-001", 2, 2, 2, 2), // in band on every axis
      v2("item-002", 1, 1, 1, 1), // in band
      v2("item-003", 3, 3, 3, 3), // out of band [0,1]
    ],
  });
  const golds = {
    "item-001": [
      { axis: "decision_usefulness", lo: 2, hi: 3 },
      { axis: "epistemic_calibration", lo: 2, hi: 3 },
    ],
    "item-002": [{ axis: "actionability", lo: 1, hi: 2 }],
    "item-003": [{ axis: "jurisdictional_specificity", lo: 0, hi: 1 }],
  };
  const got = ingestVerdicts(raw, ["item-001", "item-002", "item-003"], golds);
  expect(got.goldsPassed).toBe(true);
});

test("a gold out of band on ANY listed axis counts as one failed gold", () => {
  const raw = JSON.stringify({
    verdicts: [
      // In band on decision_usefulness, out on epistemic_calibration → failed gold.
      v2("item-001", 2, 2, 2, 0),
      v2("item-002", 0, 0, 0, 0), // out of band → failed gold. Two failures total.
    ],
  });
  const golds = {
    "item-001": [
      { axis: "decision_usefulness", lo: 2, hi: 3 },
      { axis: "epistemic_calibration", lo: 2, hi: 3 },
    ],
    "item-002": [{ axis: "decision_usefulness", lo: 1, hi: 2 }],
  };
  const got = ingestVerdicts(raw, ["item-001", "item-002"], golds);
  expect(got.goldsPassed).toBe(false);
});

test("a reply omitting an axis on a REAL item throws naming the blindId and axis", () => {
  const { epistemic_calibration: _dropped, ...partial } = v2("item-001", 2);
  const raw = JSON.stringify({ verdicts: [partial] });
  // Zero-filling here would be worst-score coercion, undetectable downstream.
  expect(() => ingestVerdicts(raw, ["item-001"])).toThrow(/item-001/);
  expect(() => ingestVerdicts(raw, ["item-001"])).toThrow(/epistemic_calibration/);
});

test("the same axis omission on a GOLD item does not throw (bands fail loudly instead)", () => {
  const { epistemic_calibration: _dropped, ...partialGold } = v2("item-001", 2);
  const raw = JSON.stringify({ verdicts: [partialGold, v2("item-002", 2)] });
  const golds = {
    "item-001": [{ axis: "epistemic_calibration", lo: 2, hi: 3 }],
  };
  const got = ingestVerdicts(raw, ["item-001", "item-002"], golds);
  // Coerced score falls outside the band → counted as a failed gold, not a crash.
  expect(got.goldsPassed).toBe(true);
  expect(got.verdicts.find((v) => v.blindId === "item-001")?.epistemic_calibration).toBe(0);
});

test("stripTells removes Claude/Sonnet/Anthropic/Latam-GPT producer names", () => {
  const dirty = [
    "Según Claude Sonnet 4.6 la cifra es 4.2%.",
    "Anthropic's model agrees with Latam-GPT on the vintage.",
  ].join("\n");
  const clean = stripTells(dirty);
  expect(clean).not.toMatch(/claude|sonnet|anthropic|latam/i);
  expect(clean).toContain("4.2%");
});
