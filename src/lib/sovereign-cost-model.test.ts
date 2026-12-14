import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { costCountry, costRegional, investmentCase, type CostStudy } from "./sovereign-cost-model";

const study = JSON.parse(readFileSync(new URL("../../public/data/compute-sovereignty/cost-study.json", import.meta.url), "utf8")) as CostStudy;

describe("sovereign cost model", () => {
  test("covers the 33 CELAC states", () => {
    expect(study.countries).toHaveLength(33);
    expect(new Set(study.countries.map((c) => c.iso3)).size).toBe(33);
  });

  test("Brazil N3 stays a fraction of a percent of GDP and Dominica does not", () => {
    const bra = study.countries.find((c) => c.iso3 === "BRA");
    const dma = study.countries.find((c) => c.iso3 === "DMA");
    expect(bra).toBeTruthy();
    expect(dma).toBeTruthy();
    const braN3 = costCountry(bra!, "t3", study.params);
    const dmaN3 = costCountry(dma!, "t3", study.params);
    expect(braN3.pct_gdp_annual).toBeGreaterThan(0.2);
    expect(braN3.pct_gdp_annual).toBeLessThan(0.4);
    expect(dmaN3.pct_gdp_annual).toBeGreaterThan(5);
    expect(braN3.capex).toBeGreaterThan(20e9);
  });

  test("the investment case compares the annual bill with the budget, the grid and a cited rental", () => {
    const bra = study.countries.find((c) => c.iso3 === "BRA")!;
    const dma = study.countries.find((c) => c.iso3 === "DMA")!;
    const cub = study.countries.find((c) => c.iso3 === "CUB")!;
    const arg = study.countries.find((c) => c.iso3 === "ARG")!;
    expect(study.benchmarks).toBeTruthy();
    const b = study.benchmarks!;
    const braN3 = costCountry(bra, "t3", study.params);
    const caseBra = investmentCase(bra, braN3, study.params, b);
    expect(Math.abs(caseBra.debtService + caseBra.operating - braN3.annual)).toBeLessThan(1);
    expect(caseBra.expenditurePct).toBeGreaterThan(0.3);
    expect(caseBra.expenditurePct).toBeLessThan(1.5);
    expect(caseBra.spreadAssumed).toBe(false);
    expect(caseBra.cloudLowAnnual).toBeGreaterThan(1e9);
    expect(caseBra.cloudHighAnnual).toBeGreaterThan(caseBra.cloudLowAnnual);
    expect(caseBra.earGroup).toBe("B");
    const dmaN3 = costCountry(dma, "t3", study.params);
    const caseDma = investmentCase(dma, dmaN3, study.params, b);
    expect(caseDma.expenditurePct).toBeGreaterThan(10);
    // Verified 2026-10-15: ECCU micro-states carry a Damodaran B3 spread (not the 600 bp default).
    expect(caseDma.spreadAssumed).toBe(false);
    expect(caseDma.spreadBps).toBeGreaterThan(500);
    const cubN3 = costCountry(cub, "t3", study.params);
    expect(investmentCase(cub, cubN3, study.params, b).expenditurePct).toBeNull();
    expect(investmentCase(cub, cubN3, study.params, b).earGroup).toBe("D:5");
    expect(investmentCase(arg, costCountry(arg, "t3", study.params), study.params, b).earGroup).toBe("A:5");
  });

  test("a regional pool costs less than 33 separate stacks", () => {
    const reg = costRegional(study.countries, "t3", study.params);
    expect(reg.pooled_tco).toBeLessThan(reg.national_tco);
    expect(reg.savings_pct).toBeGreaterThan(5);
    expect(reg.savings_pct).toBeLessThan(30);
  });

  test("pooled TCO excludes national model programs (replaced by one regional program)", () => {
    const P = study.params;
    const H = P.horizon_years;
    const tier = "t1";
    const reg = costRegional(study.countries, tier, P);
    let nationalModelosTco = 0;
    for (const C of study.countries) {
      const r = costCountry(C, tier, P);
      nationalModelosTco += r.lines.modelos.capex + r.lines.modelos.opex * H;
    }
    const regionalModelCapex = P.tiers[tier].model_program_capex * P.regional_model_multiplier;
    const regionalModelOpex =
      P.tiers[tier].model_team_fte * P.regional_model_multiplier * P.ml_salary_usd * P.salary_loading;
    const regionalModelTco = regionalModelCapex + regionalModelOpex * H;
    // national_tco − pooled_tco == Σ national modelos TCO − regional model TCO
    // (for t1 there is no hub compute above N1, so the only pool delta is the model swap)
    expect(Math.abs(reg.national_tco - reg.pooled_tco - (nationalModelosTco - regionalModelTco))).toBeLessThan(1);
  });
});
