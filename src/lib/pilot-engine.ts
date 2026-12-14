// Pilot Engine — deterministic simulation of bankable pilot proposals.
//
// Inputs:  PilotTemplate (seeded) + slider state (Record<key, number>).
// Outputs: PilotKpis (capex, opex, IRR, NPV, payback, impact, risk, etc.).
//
// Design: all formulas are simple, transparent, and defensible — documented
// inline. No randomness (deterministic). Re-runs in <1 ms typical.

import type {
  PilotTemplate,
  PilotKpis,
  PilotEconomics,
  FinancingEdge,
} from "../types/pilot";
import { bandOf } from "./ticket-bands";

/**
 * Capex-size penalty for the risk score, derived from the ONE capex ladder
 * (`src/lib/ticket-bands.ts`) rather than from the `capital_tier` string.
 *
 * `capital_tier` was a fourth, independent banding of the same axis, cut at
 * 8M / 30M by the retired generator while the catalogue filter cut at 10M / 50M
 *. A record could therefore be filtered as "US$10–50M" and scored
 * as a low-capital risk at the same time — and exactly one shipped record did.
 * Reading the figure instead of the label makes that impossible: there is one
 * cut point, in one file, and check-pilots.ts enforces that the stored
 * `capital_tier` agrees with it.
 */
function capexTierPenalty(capexUsd: number): number {
  const band = bandOf(capexUsd);
  if (band === "gt-50m") return 10;
  if (band === "25m-50m" || band === "10m-25m") return 5;
  return 0;
}

/** Standard slider state — fills missing keys with template defaults. */
export function defaultSliderState(template: PilotTemplate): Record<string, number> {
  return Object.fromEntries(template.sliders.map((s) => [s.key, s.default]));
}

/** Clamp slider state into [min, max] per slider; coerce to numbers. */
export function clampSliderState(
  template: PilotTemplate,
  state: Record<string, number>
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of template.sliders) {
    const raw = Number(state[s.key]);
    const v = Number.isFinite(raw) ? raw : s.default;
    out[s.key] = Math.max(s.min, Math.min(s.max, v));
  }
  return out;
}

/** Normalize financing-share sliders so DFI+private+public sum to 100.
 *  Negative inputs are floored to 0 so a single negative share can never
 *  produce out-of-range outputs like −83% / +167%. */
export function normalizeFinancingShares(state: Record<string, number>): {
  dfi: number;
  priv: number;
  pub: number;
} {
  const dfi = Math.max(0, state.dfi_share ?? 0);
  const priv = Math.max(0, state.private_share ?? 0);
  const pub = Math.max(0, state.public_share ?? 0);
  const sum = dfi + priv + pub;
  if (sum <= 0) return { dfi: 33.34, priv: 33.33, pub: 33.33 };
  return { dfi: (dfi / sum) * 100, priv: (priv / sum) * 100, pub: (pub / sum) * 100 };
}

/**
 * Capex formula:
 *   capex = capex_base * scope_factor + capex_per_geo * (geo_count - 1)
 * where scope_factor = (1 + scope_elasticity * (scope - 1)).
 * scope is a 1..10 dial; 1 = pilot, 10 = regional rollout.
 */
function calcCapex(econ: PilotEconomics, scope: number, geoCount: number): number {
  const scopeFactor = 1 + 0.18 * (scope - 1); // documented: each scope step adds 18% capex
  const base = econ.capex_base_usd * scopeFactor;
  const geoExtra = econ.capex_per_geo_usd * Math.max(0, geoCount - 1);
  return base + geoExtra;
}

/**
 * Annual opex:
 *   opex = opex_base * (1 + scope_elasticity*(scope-1)) * geo_count^0.7
 * Geo scaling is sub-linear (shared platform overhead).
 */
function calcOpex(econ: PilotEconomics, scope: number, geoCount: number): number {
  const scopeFactor = 1 + econ.opex_scope_elasticity * (scope - 1);
  const geoFactor = Math.pow(Math.max(1, geoCount), 0.7);
  return econ.opex_base_usd_yr * scopeFactor * geoFactor;
}

/** Annual benefit (revenue or savings). */
function calcBenefit(econ: PilotEconomics, scope: number, geoCount: number): number {
  const scopeFactor = 1 + econ.benefit_scope_elasticity * (scope - 1);
  return econ.revenue_or_savings_usd_yr * scopeFactor * Math.max(1, geoCount);
}

/** Annual impact units (lives/jobs/MWh/etc.) */
function calcImpact(econ: PilotEconomics, scope: number, geoCount: number): number {
  const scopeFactor = 1 + econ.impact_scope_elasticity * (scope - 1);
  return econ.impact_base * scopeFactor * Math.max(1, geoCount);
}

/**
 * NPV at given discount rate:
 *   NPV = -capex + Σ_{t=1..H} (benefit - opex) / (1+r)^t
 */
function npv(capex: number, benefit: number, opex: number, r: number, H: number): number {
  let acc = -capex;
  const cf = benefit - opex;
  for (let t = 1; t <= H; t++) acc += cf / Math.pow(1 + r, t);
  return acc;
}

/** Upper bound of the IRR search band (1000%). Above this we report a floor
 *  ("≥ 1000%") rather than silently dropping the number — trivial-capex,
 *  high-benefit pilots otherwise lost their headline IRR entirely. */
export const IRR_MAX = 10;

/**
 * IRR via bisection. The model is a flat annuity (single capex at t=0, constant
 * benefit−opex thereafter), so NPV(r) is strictly monotonic with at most one
 * root — no multiple-IRR ambiguity.
 *
 * Returns:
 *   { irr, capped:false } — a real root in (-0.95, IRR_MAX)
 *   { irr:IRR_MAX, capped:true } — both ends positive ⇒ true IRR > IRR_MAX (report as a floor)
 *   { irr:null, capped:false } — no positive return (NPV negative across the band)
 * Convergence uses a capex-relative tolerance so it holds at any money scale.
 */
function irr(capex: number, benefit: number, opex: number, H: number):
  { irr: number | null; capped: boolean } {
  const f = (r: number) => npv(capex, benefit, opex, r, H);
  let lo = -0.95, hi = IRR_MAX;
  let flo = f(lo), fhi = f(hi);
  if (flo > 0 && fhi > 0) return { irr: IRR_MAX, capped: true }; // root beyond band → floor
  if (flo * fhi > 0) return { irr: null, capped: false };        // never positive → no IRR
  const tol = Math.max(1, Math.abs(capex) * 1e-9);
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    const fmid = f(mid);
    if (Math.abs(fmid) < tol) return { irr: mid, capped: false };
    if (fmid * flo < 0) { hi = mid; fhi = fmid; }
    else { lo = mid; flo = fmid; }
  }
  return { irr: (lo + hi) / 2, capped: false };
}

/** Payback years (simple, undiscounted). null if the project never recovers
 *  its capex within the horizon H (benefit ≤ opex, or payback > H). Showing a
 *  finite "100-year payback" on a 7-year project would be misleading. */
function payback(capex: number, benefit: number, opex: number, H: number): number | null {
  const cf = benefit - opex;
  if (cf <= 0) return null;
  const years = capex / cf;
  return years > H ? null : years;
}

/**
 * Risk score 0..100. Composite of:
 *   - average risk severity (4 lines × 1-5 → /20 × 60)
 *   - bankability red/yellow penalty (red=10, yellow=4 each, capped at 30)
 *   - capex-size penalty, read from the capex itself via the ticket-band
 *     ladder (≥US$50M = +10, US$10–50M = +5), never from `capital_tier`
 */
function calcRiskScore(template: PilotTemplate): number {
  const sevAvg = template.risks.reduce((a, r) => a + r.severity, 0) / Math.max(1, template.risks.length);
  const sevComp = (sevAvg / 5) * 60;
  let bankPen = 0;
  for (const c of template.bankability) {
    if (c.status === "red") bankPen += 10;
    else if (c.status === "yellow") bankPen += 4;
  }
  bankPen = Math.min(30, bankPen);
  const tierPen = capexTierPenalty(template.economics?.capex_base_usd ?? 0);
  return Math.min(100, Math.round(sevComp + bankPen + tierPen));
}

/** Bankability score: count of green checks (0..10). */
function calcBankabilityScore(template: PilotTemplate): number {
  return template.bankability.filter((c) => c.status === "green").length;
}

/**
 * Public entry point. Pure function — same inputs always produce same outputs.
 *
 * Sliders consumed (defaults applied if absent):
 *  - scope         (1..10)        — intensity / coverage dial
 *  - geo_count     (1..N)         — number of countries
 *  - dfi_share     (0..100)       — % financed by DFIs (IDB/CAF/...)
 *  - private_share (0..100)       — % financed by private capital
 *  - public_share  (0..100)       — % financed by sovereign / fiscal
 *  - tech_choice   (0,1,2)        — discrete tech path; nudges capex ±15%
 *  - timeline_months              — affects opex spread + first-impact lag
 */
export function simulate(
  template: PilotTemplate,
  rawState: Record<string, number>
): PilotKpis {
  const state = clampSliderState(template, rawState);
  const scope = state.scope ?? 4;
  const geoCount = Math.max(1, Math.round(state.geo_count ?? 1));
  const techChoice = state.tech_choice ?? 0;
  const timelineMonths = state.timeline_months ?? template.economics.horizon_years * 12;

  // Tech choice multiplier: 0 = baseline, 1 = +15% capex / +5% impact, 2 = -10% capex / -5% impact (cheap path).
  const techCapexMult = techChoice === 1 ? 1.15 : techChoice === 2 ? 0.90 : 1;
  const techImpactMult = techChoice === 1 ? 1.05 : techChoice === 2 ? 0.95 : 1;

  const econ = template.economics;
  const capex = calcCapex(econ, scope, geoCount) * techCapexMult;
  const opex = calcOpex(econ, scope, geoCount);
  const benefit = calcBenefit(econ, scope, geoCount);
  const impact = calcImpact(econ, scope, geoCount) * techImpactMult;

  const H = econ.horizon_years;
  const r = econ.discount_rate;
  const npvVal = npv(capex, benefit, opex, r, H);
  const irrRes = irr(capex, benefit, opex, H);
  const paybackVal = payback(capex, benefit, opex, H);

  // Timeline stretch lengthens first-impact proportionally.
  const baseTtfi = template.time_to_first_impact_months;
  const stretch = timelineMonths / Math.max(1, econ.horizon_years * 12);
  const ttfi = Math.round(baseTtfi * Math.max(0.5, Math.min(2, stretch)));

  const total5y = capex + opex * Math.min(5, H);
  const costPerImpact = impact > 0 ? (capex + opex * H) / (impact * H) : null;

  return {
    capex_usd: Math.round(capex),
    opex_usd_yr: Math.round(opex),
    total_5yr_usd: Math.round(total5y),
    irr_pct: irrRes.irr == null ? null : +(irrRes.irr * 100).toFixed(1),
    irr_capped: irrRes.capped,
    npv_usd: Math.round(npvVal),
    payback_years: paybackVal == null ? null : +paybackVal.toFixed(2),
    impact_per_yr: Math.round(impact),
    impact_unit: econ.impact_unit,
    cost_per_impact_usd: costPerImpact == null ? null : +costPerImpact.toFixed(2),
    risk_score: calcRiskScore(template),
    time_to_first_impact_months: ttfi,
    bankability_score: calcBankabilityScore(template),
    bankability_max: template.bankability.length || 10,
    slider_state: state,
  };
}

/* ─── Cashflow projection (chart) ─────────────────────────────────── */

export interface CashflowYear {
  year: number;          // 0..H, where 0 is the capex outlay
  capex: number;         // outflow (negative magnitude convention: stored positive, sign applied in UI)
  opex: number;          // annual outflow (years ≥ 1)
  benefit: number;       // annual inflow (years ≥ 1)
  net: number;           // benefit - opex - capex
  cumulative: number;    // running sum of net, including capex at year 0
}

/**
 * Year-by-year cashflow series, undiscounted, computed identically to the
 * inputs `simulate()` uses. Year 0 carries the capex; years 1..H carry
 * benefit - opex. The cumulative column makes payback visible as the
 * crossover point from negative to positive.
 */
export function cashflowSeries(
  template: PilotTemplate,
  rawState: Record<string, number>
): CashflowYear[] {
  const state = clampSliderState(template, rawState);
  const scope = state.scope ?? 4;
  const geoCount = Math.max(1, Math.round(state.geo_count ?? 1));
  const techChoice = state.tech_choice ?? 0;
  const techCapexMult = techChoice === 1 ? 1.15 : techChoice === 2 ? 0.90 : 1;
  const econ = template.economics;
  const capex = calcCapex(econ, scope, geoCount) * techCapexMult;
  const opex = calcOpex(econ, scope, geoCount);
  const benefit = calcBenefit(econ, scope, geoCount);
  const H = econ.horizon_years;

  const out: CashflowYear[] = [];
  let cum = -capex;
  out.push({ year: 0, capex, opex: 0, benefit: 0, net: -capex, cumulative: cum });
  for (let t = 1; t <= H; t++) {
    const net = benefit - opex;
    cum += net;
    out.push({ year: t, capex: 0, opex, benefit, net, cumulative: cum });
  }
  return out;
}

/* ─── Portfolio aggregation ─────────────────────────────────────────── */

/** Per-pilot KPI snapshot used by the portfolio aggregator. */
export interface PortfolioMember {
  template: PilotTemplate;
  kpis: PilotKpis;
}

export interface PortfolioAggregate {
  count: number;
  capex_total_usd: number;
  opex_total_usd_yr: number;
  benefit_total_usd_yr: number;
  /** Capex-weighted IRR. Null when no member has a valid IRR. */
  irr_pct_weighted: number | null;
  npv_total_usd: number;
  /** Sum of impact per year — only when impact units match across members. */
  impact_total_per_yr: number | null;
  impact_unit_common: string | null;
  /** 0..100 risk, capex-weighted. */
  risk_score_weighted: number;
  bankability_avg_pct: number;
  countries: string[];
  parameters: string[];
  /** Aggregate financing edges across all pilots (% summed by from/to). */
  financing_edges: FinancingEdge[];
}

export function aggregatePortfolio(members: PortfolioMember[]): PortfolioAggregate {
  if (members.length === 0) {
    return {
      count: 0,
      capex_total_usd: 0,
      opex_total_usd_yr: 0,
      benefit_total_usd_yr: 0,
      irr_pct_weighted: null,
      npv_total_usd: 0,
      impact_total_per_yr: null,
      impact_unit_common: null,
      risk_score_weighted: 0,
      bankability_avg_pct: 0,
      countries: [],
      parameters: [],
      financing_edges: [],
    };
  }

  let capexSum = 0;
  let opexSum = 0;
  let benefitSum = 0;
  let npvSum = 0;
  let riskWeighted = 0;
  let riskSimpleSum = 0;
  let bankPctSum = 0;
  let irrNumer = 0;
  let irrDenom = 0;
  let irrSimpleSum = 0;
  let irrSimpleCount = 0;
  const countries = new Set<string>();
  const parameters = new Set<string>();
  const units = new Set<string>();
  let firstUnit: string | null = null;
  let impactSum = 0;

  for (const m of members) {
    const econ = m.template.economics;
    capexSum += m.kpis.capex_usd;
    opexSum += m.kpis.opex_usd_yr;
    benefitSum += econ.revenue_or_savings_usd_yr; // baseline, not slider-adjusted, for comparability
    npvSum += m.kpis.npv_usd;
    riskWeighted += m.kpis.risk_score * m.kpis.capex_usd;
    riskSimpleSum += m.kpis.risk_score;
    const maxChecks = m.kpis.bankability_max || 10;
    bankPctSum += maxChecks > 0 ? (m.kpis.bankability_score / maxChecks) * 100 : 0;
    if (m.kpis.irr_pct != null) {
      irrNumer += m.kpis.irr_pct * m.kpis.capex_usd;
      irrDenom += m.kpis.capex_usd;
      irrSimpleSum += m.kpis.irr_pct;
      irrSimpleCount += 1;
    }
    countries.add(m.template.country_primary_iso3);
    parameters.add(m.template.parameter_primary);
    units.add(canonicalUnit(econ.impact_unit));
    if (firstUnit == null) firstUnit = econ.impact_unit;
    impactSum += m.kpis.impact_per_yr;
  }

  const edgeAgg = new Map<string, FinancingEdge>();
  for (const m of members) {
    for (const e of m.template.financing) {
      const key = `${e.from}::${e.to}::${e.kind ?? ""}`;
      const prev = edgeAgg.get(key);
      if (prev) prev.value += e.value;
      else edgeAgg.set(key, { ...e });
    }
  }

  return {
    count: members.length,
    capex_total_usd: capexSum,
    opex_total_usd_yr: opexSum,
    benefit_total_usd_yr: benefitSum,
    // Capex-weighted IRR, but fall back to a simple mean when every
    // IRR-bearing member has zero capex (otherwise their returns vanish).
    irr_pct_weighted:
      irrDenom > 0 ? +(irrNumer / irrDenom).toFixed(1)
      : irrSimpleCount > 0 ? +(irrSimpleSum / irrSimpleCount).toFixed(1)
      : null,
    npv_total_usd: npvSum,
    impact_total_per_yr: units.size === 1 ? impactSum : null,
    impact_unit_common: units.size === 1 ? firstUnit : null,
    // Capex-weighted risk, falling back to a simple mean when total capex is 0.
    risk_score_weighted:
      capexSum > 0 ? Math.round(riskWeighted / capexSum) : Math.round(riskSimpleSum / members.length),
    bankability_avg_pct: +(bankPctSum / members.length).toFixed(1),
    countries: Array.from(countries).sort(),
    parameters: Array.from(parameters).sort(),
    financing_edges: Array.from(edgeAgg.values()),
  };
}

/** Canonical form of a free-text impact unit, for cross-pilot comparison only
 *  (never for display). Folds case and whitespace so "Lives/yr" and "lives/yr "
 *  compare equal; genuinely different phrasings still differ (fix those in data). */
export function canonicalUnit(unit: string): string {
  return unit.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Format USD with thousand separators and currency suffix. A leading minus is
 *  placed before the currency symbol ("−US$2.50 M"). null/non-finite → "—". */
export function fmtUsd(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const sign = n < 0 ? "−" : "";
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${sign}US$${(abs / 1e9).toFixed(2)} B`;
  if (abs >= 1e6) return `${sign}US$${(abs / 1e6).toFixed(2)} M`;
  if (abs >= 1e3) return `${sign}US$${(abs / 1e3).toFixed(1)} k`;
  return `${sign}US$${Math.round(abs)}`;
}
