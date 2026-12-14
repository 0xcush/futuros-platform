import { describe, expect, test } from "bun:test";
import { detectFinancialTerms } from "./faithfulness.js";

// The corpus holds NO rate, spread, tenor, grace period, concessionality grade or
// credit rating for any of its 64 financing instruments (verified by a key census
// across all 64 files). So any such figure in an answer is unsourceable by
// construction — no tool returned it and no correction round could re-source it.
//
// The FALSE-POSITIVE cases below matter at least as much as the true positives:
// this detector caps the confidence chip, and flagging a legitimate,
// corpus-backed figure would discredit a correct answer.

describe("flags terms the corpus cannot hold", () => {
  test("a priced sovereign loan (the single most disqualifying live answer)", () => {
    const hits = detectFinancialTerms("El BID presta a tasas de 1,5-2,5% en su ventana soberana.");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]).toContain("1,5-2,5%");
  });

  test("a credit rating asserted for an MDB", () => {
    // CAF is Aa1/AA+/AA-, and no rating field exists in the corpus either way.
    expect(detectFinancialTerms("CAF, con calificación crediticia AAA, puede anclar el tramo.").length).toBeGreaterThan(0);
  });

  test("a basis-point spread compression that no data supports", () => {
    expect(
      detectFinancialTerms("Un wrap de MIGA reduce el spread del IFI en 40-60 puntos base.").length,
    ).toBeGreaterThan(0);
  });

  test("a benchmark plus margin", () => {
    expect(detectFinancialTerms("El préstamo se fija en SOFR + 1,66% a 20 años.").length).toBeGreaterThan(0);
  });

  test("a grace period and an amortisation tenor", () => {
    expect(detectFinancialTerms("Plazo de amortización de 25 años con 5 años de gracia.").length).toBeGreaterThan(0);
  });

  test("a concessionality grade", () => {
    expect(detectFinancialTerms("La concesionalidad alcanza 35% en este instrumento.").length).toBeGreaterThan(0);
  });

  test("a terms TABLE, which stripViz would otherwise hide from the prose scan", () => {
    const answer = [
      "| Instrumento | Tasa | Plazo |",
      "| --- | --- | --- |",
      "| BID Préstamo de Inversión | 1,8% | 25 años |",
      "| CAF Infraestructura | 2,4% | 18 años |",
    ].join("\n");
    expect(detectFinancialTerms(answer).length).toBeGreaterThan(0);
  });

  test("English phrasing too", () => {
    expect(detectFinancialTerms("IDB lends at a rate of 2.1% with a 20 years tenor.").length).toBeGreaterThan(0);
  });

  test("deduped and capped, so one bad table cannot flood the event", () => {
    const answer = Array.from({ length: 12 }, (_, i) => `El BID cobra una tasa de ${i + 1},5% según el tramo.`).join(" ");
    const hits = detectFinancialTerms(answer);
    expect(hits.length).toBeLessThanOrEqual(5);
  });
});

describe("does NOT flag figures the corpus really holds", () => {
  // Every case here is a verified corpus field. A false positive on any of them
  // would cap confidence on a correct answer.
  const clean: Array<[string, string]> = [
    // economics.discount_rate is 0.07-0.14 on ALL 67 pilots.
    ["pilot discount rate", "El modelo usa una tasa de descuento del 10% sobre el horizonte del piloto."],
    // economics.horizon_years is 6-12 on all 67.
    ["project horizon", "El horizonte es de 7 años con beneficios crecientes."],
    // counterpart_pct exists on 11 instruments.
    ["counterpart share", "El BID exige una contrapartida del 20% del monto total."],
    // disbursement_lag_months exists on 14.
    ["disbursement lag", "El desembolso del BID toma 6 meses desde la aprobación."],
    // trl_min/trl_max exist on 14.
    ["TRL band", "El instrumento del BID cubre TRL 4-7."],
    // The markets-screener money read — the vocabulary here must stay disjoint
    // from the lending vocabulary, or every full-picture answer would flag.
    ["public debt", "La deuda pública alcanza 56,6% del PIB en 2026."],
    ["fiscal balance", "El balance fiscal es de -3,67% del PIB."],
    ["inflation", "La inflación anual es 4,1%."],
    ["total investment", "La inversión total representa 21,4% del PIB."],
    ["R&D spend", "El gasto en I+D es 1,2% del PIB."],
    // Ordinary indicators.
    ["broadband", "La cobertura de banda ancha fija llega a 11,7 por 100 habitantes."],
    ["homicides", "La tasa de homicidios bajó 12% en tres años."],
    ["growth", "El crecimiento del PIB fue 2,8% en 2025."],
    // Qualitative corpus prose that really does use the word.
    ["qualitative tenor", "Long-tenor concessional debt plus proprietary standards lock-in."],
    ["concessional prose", "A framework for exporting oil with concessional financing to 14 initial countries."],
    // The ticket range itself is exactly what the new prompt rule ASKS for.
    ["ticket range", "El BID Lab opera en un rango de US$500 mil a US$10 millones."],
    // A legal identifier is not a term.
    ["law number", "La Ley 31814 regula el uso de IA en Perú."],
  ];
  for (const [label, answer] of clean) {
    test(label, () => {
      expect(detectFinancialTerms(answer)).toEqual([]);
    });
  }

  test("a bare institution mention with no term token", () => {
    expect(detectFinancialTerms("El BID y la CAF son los prestamistas naturales de este piloto.")).toEqual([]);
  });

  test("empty answer", () => {
    expect(detectFinancialTerms("")).toEqual([]);
  });

  test("tier B words need an institution: 'plazo de entrega' alone is innocent", () => {
    expect(detectFinancialTerms("El plazo de entrega del sistema es de 18 meses.")).toEqual([]);
  });
});
