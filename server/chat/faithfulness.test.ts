// Pure-logic tests for the faithfulness verifier — claim extraction + scoring.
// No network, no API key (the LLM judge half is exercised by the live eval,
// scripts/chat-faithfulness.ts). Run with `bun test`.

import { test, expect } from "bun:test";
import {
  collectHistoryCiteIds,
  collectReturnedIds,
  collectSourceValues,
  confirmValues,
  countContradictions,
  extractClaims,
  extractClaimsRaw,
  JUDGE_EVIDENCE_BUDGET,
  judgeClaims,
  materialFigures,
  refineCitedClaims,
  scoreFaithfulness,
  selectEvidenceForBatch,
  stripViz,
  verifyGrounding,
  type ClaimVerdict,
} from "./faithfulness.js";

test("collectSourceValues finds nested citation_id+value pairs", () => {
  const result = {
    indicators: [{ citation_id: "a", value: 97.1 }, { citation_id: "b", value: 4.1 }],
    rows: [{ indicators: [{ citation_id: "c", value: 328 }] }],
  };
  expect(collectSourceValues(result)).toEqual([
    { id: "a", value: 97.1 },
    { id: "b", value: 4.1 },
    { id: "c", value: 328 },
  ]);
});

test("confirmValues confirms cited figures that match their source value", () => {
  const src = new Map([["a", [97.117]], ["b", [0.041]], ["c", [328]]]);
  // a: "97,1" rounds to 97.1 ✓ · b: "4,1%" vs 0.041 via ×100 ✓ · c: "350" ≠ 328 (checked, not confirmed)
  const answer = "Cobertura 97,1% [[cite:a]]. Gasto 4,1% [[cite:b]]. Mortalidad 350 [[cite:c]].";
  const r = confirmValues(answer, src);
  expect(r.values_checked).toBe(3);
  expect(r.values_confirmed).toBe(2);
});

test("confirmValues skips cites with no source value or no figure in the sentence", () => {
  const src = new Map([["a", [97.1]]]);
  const answer = "El programa nacional [[cite:a]] y otro tema [[cite:zzz]].";
  expect(confirmValues(answer, src).values_checked).toBe(0);
});

test("confirmValues finds lowercased map keys under mixed-case cite ids", () => {
  // handler.ts keys sourceValues by id.toLowerCase(); the model may cite icr-BRA
  const r = confirmValues("El ICR es 62,5 [[cite:icr-BRA]].", new Map([["icr-bra", [62.5]]]));
  expect(r.values_checked).toBe(1);
  expect(r.values_confirmed).toBe(1);
});

test("confirmValues accepts multi-value sources: any recorded value confirms", () => {
  // compute endpoints record two values behind one id (e.g. delta + level)
  const r = confirmValues("La brecha es 12,4 pp [[cite:comp-x]].", new Map([["comp-x", [3.1, 12.44]]]));
  expect(r.values_checked).toBe(1);
  expect(r.values_confirmed).toBe(1);
});

test("an enumeration sentence confirms when ANY of its figures matches its cited source", () => {
  // the old rightmost-figure heuristic checked 18% against a=42 → false mismatch
  const r = confirmValues("Adopción de IA: Brasil 42%, México 18% [[cite:a]].", new Map([["a", [42]]]));
  expect(r.values_checked).toBe(1);
  expect(r.values_confirmed).toBe(1);
});

test("a sentence-level claim is counted once even with several cite ids", () => {
  // one sentence, two ids, one figure → ONE checked claim, confirmed via b
  const r = confirmValues(
    "El gasto llegó a 4,1% [[cite:a]] [[cite:b]].",
    new Map([["a", [9.9]], ["b", [4.1]]]),
  );
  expect(r.values_checked).toBe(1);
  expect(r.values_confirmed).toBe(1);
});

test("countContradictions counts only contradiction viz blocks", () => {
  const answer =
    "Intro.\n```futuros:viz\n{\"type\":\"contradiction\",\"left\":{}}\n```\n" +
    "Middle.\n```futuros:viz\n{\"type\":\"bar\",\"series\":[]}\n```\nEnd.";
  expect(countContradictions(answer)).toBe(1);
  expect(countContradictions("plain answer, no viz")).toBe(0);
});

test("verifyGrounding: cited ids no tool returned are flagged unverified", () => {
  const valid = new Set(["wb-a-2024", "wb-b-2023"]);
  const answer =
    "La cobertura es 95% [[cite:wb-a-2024]]. " + // traceable
    "El gasto es 4,1% [[cite:made-up-id]]. " + // hallucinated id
    "La matrícula casi universal [[cite:wb-b-2023]]."; // traceable
  const v = verifyGrounding(answer, valid);
  expect(v.claims).toBe(3);
  expect(v.traceable).toBe(2);
  expect(v.unverified_ids).toEqual(["made-up-id"]);
  expect(v.sources).toBe(2);
  expect(v.uncited_figures).toBe(0);
});

test("verifyGrounding: all-resolving answer is fully traceable", () => {
  const v = verifyGrounding("A 10% [[cite:x]]. B 20% [[cite:y]].", new Set(["x", "y"]));
  expect(v.traceable).toBe(v.claims);
  expect(v.unverified_ids.length).toBe(0);
});

test("verifyGrounding: cited_figures counts FIGURES in cited claims, not claim units", () => {
  const answer =
    "La Ley Marco de IA está vigente [[cite:reg-1]]. " + // cited, ZERO figures
    "El PIB creció 4,2% y la inflación fue 3,1% [[cite:wb-a]]. " + // cited, 2 figures
    "La pobreza cayó al 23,4% sin fuente."; // 1 uncited figure
  const v = verifyGrounding(answer, new Set(["reg-1", "wb-a"]));
  expect(v.claims).toBe(2); // claim UNITS: the zero-figure cited sentence counts once
  expect(v.cited_figures).toBe(2); // FIGURES: 0 from the first claim + 2 from the second
  expect(v.uncited_figures).toBe(1);
});

test("verifyGrounding: case-variant cite ids count as ONE source", () => {
  // Mirrors the handler's CaseInsensitiveIdSet: probes see through case.
  class CIIdSet extends Set<string> {
    override has(id: string): boolean {
      return super.has(id.toLowerCase());
    }
  }
  const v = verifyGrounding("A 10% [[cite:icr-bra]]. B 20% [[cite:icr-BRA]].", new CIIdSet(["icr-bra"]));
  expect(v.sources).toBe(1);
  expect(v.unverified_ids).toEqual([]);
});

test("extractClaims: cited sentences become cited claims with their ids", () => {
  const answer =
    "Costa Rica alcanza una finalización primaria del 97,1% [[cite:wb-se-prm-cri-2024]]. " +
    "Chile lidera la región en cobertura terciaria [[cite:wb-se-ter-chl-2023]].";
  const ex = extractClaims(answer);
  expect(ex.cited.length).toBe(2);
  expect(ex.cited[0].ids).toEqual(["wb-se-prm-cri-2024"]);
  expect(ex.cited[0].text).not.toContain("[[cite:");
  expect(ex.uncitedFigures.length).toBe(0);
});

test("extractClaims: a material figure with no citation is flagged", () => {
  const answer =
    "La pobreza cayó al 23,4% el año pasado. " + // figure, NO cite → flagged
    "El desempleo es del 8,1% [[cite:ilo-unemp-arg-2024]]."; // cited → not flagged
  const ex = extractClaims(answer);
  expect(ex.uncitedFigures).toContain("23,4%");
  expect(ex.cited.length).toBe(1);
  expect(ex.cited[0].ids).toEqual(["ilo-unemp-arg-2024"]);
});

test("extractClaims: bare years are not treated as material figures", () => {
  const answer = "El programa arrancó en 2018 y se amplió en 2024.";
  const ex = extractClaims(answer);
  expect(ex.uncitedFigures.length).toBe(0);
});

test("stripViz removes fenced viz blocks but keeps prose", () => {
  const answer =
    "Comparación regional:\n```futuros:viz\n{\"type\":\"bar\"}\n```\nBrasil lidera [[cite:x]].";
  const stripped = stripViz(answer);
  expect(stripped).not.toContain("futuros:viz");
  expect(stripped).toContain("Brasil lidera");
});

test("scoreFaithfulness: precision weights partial at 0.5", () => {
  const ex = extractClaims("A [[cite:a]]. B [[cite:b]]. C [[cite:c]]. D [[cite:d]].");
  const verdicts: ClaimVerdict[] = [
    { claim: "A", ids: ["a"], verdict: "supported", rationale: "" },
    { claim: "B", ids: ["b"], verdict: "supported", rationale: "" },
    { claim: "C", ids: ["c"], verdict: "partial", rationale: "" },
    { claim: "D", ids: ["d"], verdict: "unsupported", rationale: "" },
  ];
  const s = scoreFaithfulness(ex, verdicts);
  expect(s.supported).toBe(2);
  expect(s.partial).toBe(1);
  expect(s.unsupported).toBe(1);
  // (2 + 0.5) / 4 = 0.625
  expect(s.precision).toBe(0.625);
});

test("collectReturnedIds gathers citation_id fields, id arrays and [[cite:]] tokens in strings", () => {
  const result = {
    indicators: [{ citation_id: "wb-abc-2024", value: 1 }, { citation_id: "" }],
    top_correlations: [{ parameter: "salud", r: -0.36, citation_id: "corr-pry-educacion-salud" }],
    claim_a: { cite_id: "indec-pobreza-s1-2024" },
    rows: [{ citation_ids: ["a-1", "b-2"], citationIds: ["c-3"] }],
    overview_md: "La tasa neta es 92% [[cite:unesco-net-pry-2023]] y sube [[cite:wb-abc-2024]].",
  };
  const ids = collectReturnedIds(result);
  expect(ids).toContain("wb-abc-2024");
  expect(ids).toContain("corr-pry-educacion-salud");
  expect(ids).toContain("indec-pobreza-s1-2024");
  expect(ids).toContain("a-1");
  expect(ids).toContain("b-2");
  expect(ids).toContain("c-3");
  expect(ids).toContain("unesco-net-pry-2023");
  expect(ids).not.toContain("");
});

test("collectReturnedIds handles primitives and empty results", () => {
  expect(collectReturnedIds(null)).toEqual([]);
  expect(collectReturnedIds("sin citas aqui")).toEqual([]);
  expect(collectReturnedIds({ error: "no data" })).toEqual([]);
});

test("collectHistoryCiteIds harvests [[cite:]] tokens and viz cite fields from assistant text", () => {
  const text =
    "La cobertura llegó al 95% [[cite:prose-id]].\n" +
    "```futuros:viz\n{\"kind\":\"bar\",\"points\":[{\"label\":\"CRI\",\"value\":97.1,\"cite\":\" padded-id \"}]}\n```\n" +
    // history clamp severed this fence mid-stream — no closing ``` ever arrives
    "```futuros:viz\n{\"kind\":\"line\",\"points\":[{\"x\":2024,\"y\":88.4,\"cite\":\"sev-1\"";
  const ids = collectHistoryCiteIds(text);
  expect(ids).toContain("prose-id");
  expect(ids).toContain("padded-id"); // whitespace inside the quotes is tolerated
  expect(ids).toContain("sev-1"); // regex-based: the unclosed fence still yields its id
});

test("collectHistoryCiteIds returns [] for citeless text", () => {
  expect(collectHistoryCiteIds("Respuesta sin citas, solo prosa con 42% y 2024.")).toEqual([]);
});

test("stripViz strips a dangling (truncated) viz fence and its numbers", () => {
  // a max_tokens cut ends INSIDE an open fence — no closing ``` ever arrives
  const truncated =
    "Costa Rica lidera la región [[cite:x]].\n" +
    "```futuros:viz\n{\"type\":\"bar\",\"series\":[{\"label\":\"CRI\",\"value\":97.1},{\"label\":\"CHL\",\"value\":88.4}";
  const stripped = stripViz(truncated);
  expect(stripped).not.toContain("futuros:viz");
  expect(stripped).not.toContain("97.1");
  expect(stripped).not.toContain("88.4");
  expect(stripped).toContain("Costa Rica lidera");
});

test("extractClaims excludes numbers from a truncated viz fence", () => {
  const truncated =
    "La cobertura sube [[cite:x]].\n```futuros:viz\n{\"series\":[{\"value\":97.1},{\"value\":88.4}";
  const ex = extractClaims(truncated);
  expect(ex.uncitedFigures).not.toContain("97.1");
  expect(ex.uncitedFigures).not.toContain("88.4");
  expect(ex.uncitedFigures.length).toBe(0);
  expect(ex.cited.length).toBe(1);
});

test("materialFigures ignores version/ratio tokens but keeps real figures", () => {
  // version / identifier / multiplier shapes → NOT material figures
  expect(materialFigures("reducir el costo 2.5x este año")).toEqual([]);
  expect(materialFigures("actualizado a v2.0 hoy")).toEqual([]);
  expect(materialFigures("corremos GPT-4.1 en la demo")).toEqual([]);
  // real figures → still caught
  expect(materialFigures("la pobreza es 23,4%")).toContain("23,4%");
  expect(materialFigures("gasto del 8,1%")).toContain("8,1%");
  expect(materialFigures("creció 12.5 puntos")).toContain("12.5");
  expect(materialFigures("una población de 45000 personas")).toContain("45000");
  // a negative figure keeps counting (hyphen after a space, not a model name)
  expect(materialFigures("cayó -4.1% en el trimestre")).toContain("4.1%");
});

test("materialFigures excludes legal-instrument identifiers", () => {
  expect(materialFigures("la Ley 31814 y su reglamento")).toEqual([]);
  expect(materialFigures("el PL 2338 pasó el Senado")).toEqual([]);
  expect(materialFigures("Chile aprobó la Ley 21.719 en diciembre")).toEqual([]);
  expect(materialFigures("a Lei 14.129 do governo digital")).toEqual([]);
  expect(materialFigures("bajo la Resolución 1523 vigente")).toEqual([]);
  expect(materialFigures("el Decreto 1078 lo regula")).toEqual([]);
  expect(materialFigures("la norma N° 27.401 aplica")).toEqual([]);
  expect(materialFigures("importaciones bajo HS 8542")).toEqual([]);
  // the exclusion is contextual: the same digits WITHOUT a law token still count
  expect(materialFigures("una brecha de 31814 casos")).toContain("31814");
  // a real figure elsewhere in the sentence is unaffected
  expect(materialFigures("la Ley 31814 cubre al 43,8% de las empresas")).toEqual(["43,8%"]);
});

test("extractClaims does not flag version/ratio tokens as uncited figures", () => {
  const answer = "Recomiendo reducir el costo 2.5x con el modelo v2.0 y GPT-4.1.";
  const ex = extractClaims(answer);
  expect(ex.uncitedFigures).toEqual([]);
});

test("duplicate uncited figures within one claim unit count once", () => {
  const ex = extractClaims("El PIB creció 5,2% y la meta era 5,2% con inflación de 3,1%.");
  expect(ex.uncitedFigures).toEqual(["5,2%", "3,1%"]);
});

test("the same uncited figure in two sentences still counts per sentence", () => {
  const ex = extractClaims("La meta es 5,2%. El resultado fue 5,2%.");
  expect(ex.uncitedFigures).toEqual(["5,2%", "5,2%"]);
});

test("extractClaims flags uncited material table cells as uncited figures", () => {
  // The prompt mandates a cite after EVERY figure, table cells included: a
  // comparison table whose cells carry no cites is the answer's main numeric
  // payload shipping unsourced, and must not slip past the uncited-figure scan
  // (it previously counted 0 claims AND 0 uncited figures — invisible).
  const answer =
    "Comparación de cobertura educativa [[cite:lead]]:\n" +
    "| País | Cobertura | Año |\n" +
    "|---|---|---|\n" +
    "| Costa Rica | 97.1% | 2024 |\n" +
    "| Chile | 88.4% | 2023 |\n" +
    "| Brasil | 79.2% | 2024 |";
  const ex = extractClaims(answer);
  // Figure cells are flagged; label cells and bare-year cells are not.
  expect(ex.uncitedFigures).toEqual(["97.1%", "88.4%", "79.2%"]);
  expect(ex.cited.length).toBe(1); // only the prose lead carries the cite
});

test("a fully cited table contributes claims and zero uncited figures", () => {
  const answer =
    "Comparativo [[cite:lead]]:\n" +
    "| País | Cobertura |\n" +
    "|---|---|\n" +
    "| Costa Rica | 97.1% [[cite:a]] |\n" +
    "| Chile | 88.4% [[cite:b]] |";
  const ex = extractClaims(answer);
  expect(ex.uncitedFigures).toEqual([]);
  expect(ex.cited.length).toBe(3); // prose lead + 2 cited cells
});

test("a row with ONE trailing cite covers every numeric cell in that row", () => {
  // The dominant well-cited table shape: the model closes each row with one
  // cite. Per-cell counting used to read every other numeric cell as "sin
  // fuente"; the ROW is the citation unit, so those cells inherit the row's ids.
  const answer =
    "Comparación de cobertura [[cite:lead]]:\n" +
    "| País | Cobertura | Año |\n" +
    "|---|---|---|\n" +
    "| Costa Rica | 97.1% | 2024 [[cite:a]] |\n" +
    "| Chile | 88.4% | 2023 [[cite:b]] |";
  const ex = extractClaims(answer);
  expect(ex.uncitedFigures).toEqual([]); // zero false "cifras sin fuente"
  // Bare figure cells are prefixed with the row label so they keep letters and
  // survive the fragment filter ("97.1%" alone would be dropped as no-letters).
  const inherited = ex.cited.filter((c) => c.text === "Costa Rica 97.1%" || c.text === "Chile 88.4%");
  expect(inherited.map((c) => c.ids)).toEqual([["a"], ["b"]]);
  // …and the inherited cells are value-checked against the row's source.
  const r = confirmValues(answer, new Map([["a", [97.06]], ["b", [88.4]]]));
  expect(r.values_checked).toBe(2); // year cells carry no figure → not checked
  expect(r.values_confirmed).toBe(2);
});

test("a row with zero cites anywhere keeps per-cell uncited behavior", () => {
  const answer =
    "| País | Cobertura |\n" +
    "|---|---|\n" +
    "| Costa Rica | 97.1% |\n" +
    "| Chile | 88.4% [[cite:b]] |";
  const ex = extractClaims(answer);
  expect(ex.uncitedFigures).toEqual(["97.1%"]); // its row has no cite at all
  expect(ex.cited.length).toBe(1);
});

test("a doubly-cited corroborated cell counts once and confirms on either id", () => {
  const answer =
    "| Indicador | Valor |\n|---|---|\n| Esperanza de vida | 78,3 [[cite:a]] [[cite:b]] |";
  // Per-id counting scored this one match + one mismatch (78.3 vs b's 80.1);
  // the cell is ONE claim, confirmed because a's value matches.
  const r = confirmValues(answer, new Map([["a", [78.3]], ["b", [80.1]]]));
  expect(r.values_checked).toBe(1);
  expect(r.values_confirmed).toBe(1);
});

test("confirmValues picks the metric, not a trailing year, before a cite", () => {
  const r = confirmValues("la cobertura fue del 92% en 2024 [[cite:a]]", new Map([["a", [92]]]));
  expect(r.values_checked).toBe(1);
  expect(r.values_confirmed).toBe(1);
});

test("confirmValues still confirms an unambiguous dot-decimal", () => {
  const r = confirmValues("cobertura de 97.1% [[cite:a]]", new Map([["a", [97.1]]]));
  expect(r.values_checked).toBe(1);
  expect(r.values_confirmed).toBe(1);
});

test("confirmValues treats the ambiguous ES-thousands shape as unparseable (no check)", () => {
  // "1.234" is 1234 (miles) or 1.234 (decimal)? parseFigure returns null → skipped
  const r = confirmValues("el presupuesto fue de 1.234 [[cite:a]]", new Map([["a", [1234]]]));
  expect(r.values_checked).toBe(0);
  expect(r.values_confirmed).toBe(0);
});

test("extractClaims counts CITED table cells as grounded claims", () => {
  const answer =
    "Comparativo de salud en el Caribe:\n" +
    "| Indicador | Cuba | Haití |\n" +
    "|---|---|---|\n" +
    "| Esperanza de vida | 78,3 [[cite:wb-le-cub-2024]] | 65,1 [[cite:wb-le-hti-2024]] |\n" +
    "| Médicos /1k | 9,5 [[cite:wb-md-cub-2023]] | 0,3 [[cite:wb-md-hti-2023]] |";
  const ex = extractClaims(answer);
  // 4 CITED data cells become claims; the label/header cells (no cite) do not.
  expect(ex.cited.length).toBe(4);
  const ids = ex.cited.flatMap((c) => c.ids);
  expect(ids).toContain("wb-le-cub-2024");
  expect(ids).toContain("wb-md-hti-2023");
  // The table's display cells must NOT inflate uncited figures (the asymmetry).
  expect(ex.uncitedFigures).toEqual([]);
});

test("verifyGrounding counts cited table cells toward claims and sources", () => {
  const valid = new Set(["wb-le-cub-2024", "wb-md-cub-2023"]);
  const answer =
    "Cuba lidera el Caribe en salud [[cite:wb-le-cub-2024]].\n" +
    "| Indicador | Cuba |\n" +
    "|---|---|\n" +
    "| Esperanza de vida | 78,3 [[cite:wb-le-cub-2024]] |\n" +
    "| Médicos /1k | 9,5 [[cite:wb-md-cub-2023]] |";
  const g = verifyGrounding(answer, valid);
  expect(g.claims).toBe(3); // 1 prose + 2 table-cell claims
  expect(g.traceable).toBe(3);
  expect(g.unverified_ids).toEqual([]);
  expect(g.sources).toBe(2); // two distinct ids
});

test("confirmValues confirms cited table-cell figures against their source", () => {
  const src = new Map([["wb-le-cub-2024", [78.26]], ["wb-le-hti-2024", [65.12]]]);
  const answer =
    "Salud comparada:\n" +
    "| Indicador | Cuba | Haití |\n" +
    "|---|---|---|\n" +
    "| Esperanza de vida | 78,3 [[cite:wb-le-cub-2024]] | 65,1 [[cite:wb-le-hti-2024]] |";
  const r = confirmValues(answer, src);
  expect(r.values_checked).toBe(2);
  expect(r.values_confirmed).toBe(2);
});

test("a trailing-pipe-less GFM table row is counted exactly once (no double-count)", () => {
  // Valid GFM lets a row omit its outer trailing pipe. stripViz and tableCitedClaims
  // must AGREE it's a table row, or the same cited cell is counted twice (prose + table)
  // — which would also flip the confidence value-sample gate (checked 2 vs 4).
  const answer =
    "Salud comparada:\n" +
    "| Indicador | Cuba\n" +
    "|---|---\n" +
    "| Esperanza de vida | 78,3 [[cite:a]]\n" +
    "| Médicos /1k | 9,5 [[cite:b]]";
  const ex = extractClaims(answer);
  expect(ex.cited.length).toBe(2); // 2 cited cells, NOT 4
  const r = confirmValues(answer, new Map([["a", [78.3]], ["b", [9.5]]]));
  expect(r.values_checked).toBe(2); // NOT 4
  expect(r.values_confirmed).toBe(2);
});

// ── extraction noise filter ──────────────────────────────────────────────────

test("extractClaims drops figure fragments, empties, source parentheticals; keeps labeled table rows; merges duplicates", () => {
  // Fragments the harness used to emit as separate claim units (and multiply
  // one bad row into many unsupported verdicts).
  const answer =
    "Paraguay en PISA [[cite:pisa-pry]]:\n" +
    "| País | PISA | Fuente |\n" +
    "|---|---|---|\n" +
    "| Paraguay | **81,4** | (World Bank Open Data, 2024) [[cite:pisa-pry]] |\n" +
    "| Paraguay | **81,4** | (World Bank Open Data, 2024) [[cite:pisa-pry]] |\n" +
    "|  |  |  [[cite:empty-row]] |\n";
  const raw = extractClaimsRaw(answer);
  // Parenthetical / empty cells are not emitted; the figure cell is labeled.
  expect(raw.cited.some((c) => c.text === "**81,4**" || c.text === "(World Bank Open Data, 2024)" || c.text === "")).toBe(false);
  expect(raw.cited.some((c) => c.text === "Paraguay **81,4**" && c.ids.includes("pisa-pry"))).toBe(true);

  const ex = extractClaims(answer);
  // Duplicate labeled rows merge to one claim.
  const pisa = ex.cited.filter((c) => c.ids.includes("pisa-pry") && c.text.includes("81,4"));
  expect(pisa.length).toBe(1);
  expect(pisa[0].text).toBe("Paraguay **81,4**");
  // refine drops the classic fragment shapes when they appear as prose units.
  const { dropped } = refineCitedClaims([
    { text: "**81,4**", ids: ["x"] },
    { text: "", ids: ["y"] },
    { text: "(World Bank Open Data, 2024)", ids: ["z"] },
    { text: "World Bank", ids: ["wb-x"] },
    { text: "Paraguay alcanza 81,4 en lectura", ids: ["pisa-pry"] },
  ]);
  expect(dropped.map((d) => d.text)).toEqual([
    "**81,4**",
    "",
    "(World Bank Open Data, 2024)",
    "World Bank",
  ]);
});

test("selectEvidenceForBatch prefers a late-cited id over a naive 14k prefix; absent ids stay absent", () => {
  const pad = "x".repeat(JUDGE_EVIDENCE_BUDGET);
  const early = `=== early ===\n${JSON.stringify({ citation_id: "early-id", value: 1, note: pad })}`;
  const late = `=== late ===\n${JSON.stringify({ citation_id: "owid-tax-revenue-pry-2023", value: 12.5 })}`;
  const selected = selectEvidenceForBatch([early, late], ["owid-tax-revenue-pry-2023"], JUDGE_EVIDENCE_BUDGET);
  expect(selected.includes("owid-tax-revenue-pry-2023")).toBe(true);
  // A naive evidence.slice(0, 14000) on the joined digest would miss the late id.
  const joined = [early, late].join("\n\n");
  expect(joined.slice(0, JUDGE_EVIDENCE_BUDGET).includes("owid-tax-revenue-pry-2023")).toBe(false);

  const absent = selectEvidenceForBatch(
    [`=== only ===\n${JSON.stringify({ citation_id: "early-id", value: 1 })}`],
    ["never-returned-id"],
    JUDGE_EVIDENCE_BUDGET,
  );
  expect(absent.includes("never-returned-id")).toBe(false);
  // Filler still present — we do not invent the missing id.
  expect(absent.includes("early-id")).toBe(true);
});

test("selectEvidenceForBatch pulls a nested citation_id out of a bulky parent object", () => {
  const pad = "z".repeat(JUDGE_EVIDENCE_BUDGET);
  const bulky = `=== compare ===\n${JSON.stringify({
    decoy: pad,
    rows: [
      { citation_id: "imf-weo-ggxcnl-ngdp-pry-2025", value: -1.4 },
      { citation_id: "owid-tax-revenue-pry-2023", value: 11.3 },
    ],
  })}`;
  const selected = selectEvidenceForBatch([bulky], ["owid-tax-revenue-pry-2023"], JUDGE_EVIDENCE_BUDGET);
  expect(selected.includes("owid-tax-revenue-pry-2023")).toBe(true);
  expect(selected.includes("11.3")).toBe(true);
  // Naive prefix of the raw entry cannot see past the decoy pad.
  expect(bulky.slice(0, JUDGE_EVIDENCE_BUDGET).includes("owid-tax-revenue-pry-2023")).toBe(false);
});

// ── judgeClaims batching ─────────────────────────────────────────────────────

function stubJudge(respond: (claimIdx: number[], call: number) => string) {
  const calls: Array<{ idx: number[]; max_tokens: number; evidence: string }> = [];
  const client = {
    messages: {
      create: async (req: { max_tokens: number; messages: Array<{ content: string }> }) => {
        const content = req.messages[0].content;
        const idx = [...content.matchAll(/Claim \[(\d+)\]/g)].map((m) => Number(m[1]));
        const ev = content.match(/EVIDENCE \(tool outputs the assistant retrieved\):\n([\s\S]*?)\n\nCLAIMS to judge:/)?.[1] ?? "";
        calls.push({ idx, max_tokens: req.max_tokens, evidence: ev });
        return { content: [{ type: "text", text: respond(idx, calls.length) }] };
      },
    },
  };
  return { client: client as never, calls };
}

const verdictsJson = (idx: number[], verdict = "supported") =>
  JSON.stringify({ verdicts: idx.map((index) => ({ index, verdict, rationale: "ok" })) });

test("judgeClaims: 157 claims → 8 batches, original order and claims preserved", async () => {
  const claims = Array.from({ length: 157 }, (_, i) => ({ text: `claim ${i}`, ids: [`id-${i}`] }));
  const { client, calls } = stubJudge((idx) => verdictsJson(idx));
  const out = await judgeClaims({ apiKey: "k", claims, evidence: "e", client });
  expect(calls.length).toBe(8);
  expect(calls.map((c) => c.idx.length)).toEqual([20, 20, 20, 20, 20, 20, 20, 17]);
  for (const c of calls) expect(c.max_tokens).toBeLessThan(8192);
  expect(out.length).toBe(157);
  out.forEach((v, i) => {
    expect(v.claim).toBe(`claim ${i}`);
    expect(v.ids).toEqual([`id-${i}`]);
    expect(v.verdict).toBe("supported");
  });
});

test("judgeClaims: verdicts are mapped back from batch-local to original indices", async () => {
  const claims = Array.from({ length: 25 }, (_, i) => ({ text: `claim ${i}`, ids: [] }));
  // Mark local index 2 of every batch unsupported: originals 2 and 22.
  const { client } = stubJudge((idx) =>
    JSON.stringify({ verdicts: idx.map((index) => ({ index, verdict: index === 2 ? "unsupported" : "supported", rationale: "r" })) }),
  );
  const out = await judgeClaims({ apiKey: "k", claims, evidence: "e", client });
  expect(out.flatMap((v, i) => (v.verdict === "unsupported" ? [i] : []))).toEqual([2, 22]);
});

test("judgeClaims: an unparseable batch is retried once and recovers", async () => {
  const claims = Array.from({ length: 30 }, (_, i) => ({ text: `claim ${i}`, ids: [] }));
  const { client, calls } = stubJudge((idx, call) =>
    call === 1 ? '{"verdicts":[{"index":0,"verdict":"supp' : verdictsJson(idx), // first call truncated
  );
  const out = await judgeClaims({ apiKey: "k", claims, evidence: "e", client });
  expect(calls.length).toBe(3); // batch 1 twice, batch 2 once
  expect(out.every((v) => v.verdict === "supported")).toBe(true);
});

test("judgeClaims: a batch that stays unparseable → judge_error, never unsupported; other batches judged", async () => {
  const claims = Array.from({ length: 30 }, (_, i) => ({ text: `claim ${i}`, ids: [] }));
  const { client, calls } = stubJudge((idx, call) =>
    call <= 2 ? '{"verdicts":[{"index":0,"verdict":"supp' : verdictsJson(idx), // batch 1 fails twice
  );
  const out = await judgeClaims({ apiKey: "k", claims, evidence: "e", client });
  expect(calls.length).toBe(3); // failed batch: initial + one retry; second batch: once
  expect(out.slice(0, 20).every((v) => v.verdict === "judge_error" && v.rationale.startsWith("judge error:"))).toBe(true);
  expect(out.slice(20).every((v) => v.verdict === "supported")).toBe(true);
  expect(out.some((v) => v.verdict === "unsupported")).toBe(false);
});

test("judgeClaims: a response missing verdicts is a judge_error, not unsupported", async () => {
  const claims = [{ text: "a", ids: [] }, { text: "b", ids: [] }];
  const { client } = stubJudge(() => verdictsJson([0]));
  const out = await judgeClaims({ apiKey: "k", claims, evidence: "e", client });
  expect(out.map((v) => v.verdict)).toEqual(["judge_error", "judge_error"]);
});

test("judgeClaims: an id present only past char 14000 still reaches that batch's evidence", async () => {
  const pad = "y".repeat(JUDGE_EVIDENCE_BUDGET);
  const entries = [
    `=== bulky ===\n${JSON.stringify({ citation_id: "bulky-id", blob: pad })}`,
    `=== tax ===\n${JSON.stringify({ citation_id: "owid-tax-revenue-pry-2023", value: 12.5 })}`,
  ];
  const claims = [{ text: "Paraguay tax revenue was 12.5%", ids: ["owid-tax-revenue-pry-2023"] }];
  const { client, calls } = stubJudge((idx) => verdictsJson(idx));
  await judgeClaims({ apiKey: "k", claims, evidence: entries.join("\n\n"), evidenceEntries: entries, client });
  expect(calls.length).toBe(1);
  expect(calls[0].evidence.includes("owid-tax-revenue-pry-2023")).toBe(true);
});

test("judgeClaims: an absent id is not invented into the evidence digest", async () => {
  const entries = [`=== only ===\n${JSON.stringify({ citation_id: "real-id", value: 1 })}`];
  const claims = [{ text: "invented figure", ids: ["hallucinated-id"] }];
  const { client, calls } = stubJudge((idx) => verdictsJson(idx, "unsupported"));
  await judgeClaims({ apiKey: "k", claims, evidence: entries.join("\n\n"), evidenceEntries: entries, client });
  expect(calls[0].evidence.includes("hallucinated-id")).toBe(false);
  expect(calls[0].evidence.includes("real-id")).toBe(true);
});

test("scoreFaithfulness: judge errors are counted separately and excluded from precision", () => {
  const ex = extractClaims("A [[cite:a]]. B [[cite:b]]. C [[cite:c]].");
  const verdicts: ClaimVerdict[] = [
    { claim: "A", ids: ["a"], verdict: "supported", rationale: "" },
    { claim: "B", ids: ["b"], verdict: "judge_error", rationale: "judge error: x" },
    { claim: "C", ids: ["c"], verdict: "judge_error", rationale: "judge error: x" },
  ];
  const s = scoreFaithfulness(ex, verdicts);
  expect(s.judge_errors).toBe(2);
  expect(s.unsupported).toBe(0);
  expect(s.precision).toBe(1);
});
