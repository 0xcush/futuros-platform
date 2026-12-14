// Runtime validation for pilot data fetched at request time.
//
// Pilot JSON is authored by hand and by generators, then fetched and consumed
// by components that index into arrays and enum-keyed lookup maps. A single
// missing array or out-of-enum value otherwise white-screens the detail page
// (no error boundary catches a synchronous render throw). These guards turn
// "crash" into "graceful degrade":
//   - parsePilotTemplate: REJECTS (returns null) when a load-bearing field the
//     engine dereferences is absent/invalid — the caller shows its error shell.
//     Cosmetic enums are sanitized in place rather than rejected.
//   - sanitizeArchetype: never rejects; drops sub-entries with out-of-enum keys
//     so no section component dereferences an undefined lookup.
//
// No validation library is used (the codebase is plain TS with hand guards);
// this matches that style. The same predicates back the build-time checker
// (scripts/check-pilots.ts) so authored data is validated before deploy too.

import type { PilotTemplate, PilotArchetype } from "@/types/pilot";

const MATURITY = new Set(["concept", "mvp", "scaling"]);
const CAPITAL = new Set(["low", "medium", "high"]);
const READINESS = new Set(["12mo", "24mo", "36mo"]);
const RISKCOLOR = new Set(["green", "yellow", "red"]);
const RISKTYPE = new Set(["exo", "endo", "reputational", "capture"]);
const TOC_KIND = new Set(["inputs", "activities", "outputs", "outcomes", "impact"]);
const TIER = new Set(["direct", "indirect", "system"]);
const EDGE_KIND = new Set([
  "funds", "signs_off", "implements", "accountable_to", "depends_on", "blocks",
]);
const CADENCE = new Set([
  "continuous", "daily", "weekly", "monthly", "quarterly", "annual",
]);
const SCOPE_KIND = new Set(["country", "multi-country", "regional"]);

const ECON_NUM_FIELDS = [
  "capex_base_usd", "capex_per_geo_usd", "opex_base_usd_yr", "opex_scope_elasticity",
  "revenue_or_savings_usd_yr", "benefit_scope_elasticity", "impact_base",
  "impact_scope_elasticity", "horizon_years", "discount_rate",
] as const;

const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isArr = Array.isArray;
const isObj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);

/** Structural reasons a template is unusable, for logging/build output. */
export function pilotTemplateErrors(raw: unknown): string[] {
  const errs: string[] = [];
  if (!isObj(raw)) return ["not an object"];
  if (typeof raw.slug !== "string") errs.push("missing slug");
  const e = raw.economics;
  if (!isObj(e)) {
    errs.push("missing economics");
  } else {
    for (const k of ECON_NUM_FIELDS) if (!isNum(e[k])) errs.push(`economics.${k} not a finite number`);
    if (typeof e.impact_unit !== "string") errs.push("economics.impact_unit not a string");
    if (isNum(e.horizon_years) && (e.horizon_years as number) <= 0) errs.push("economics.horizon_years must be > 0");
    // r ≤ 0 or ≥ 1 turns npv()/irr() into Infinity/NaN KPIs (division by
    // (1+r)^t). Same band the build-time checker enforces.
    if (isNum(e.discount_rate) && ((e.discount_rate as number) <= 0 || (e.discount_rate as number) >= 1)) {
      errs.push(`economics.discount_rate ${e.discount_rate} out of (0,1)`);
    }
  }
  for (const arr of ["sliders", "bankability", "risks", "financing"]) {
    if (!isArr(raw[arr])) errs.push(`${arr} not an array`);
  }
  return errs;
}

/**
 * Validate a fetched pilot template. Returns the template (with cosmetic enums
 * sanitized and bad-status bankability rows dropped) or null when a field the
 * engine cannot run without is missing/invalid.
 */
export function parsePilotTemplate(raw: unknown): PilotTemplate | null {
  if (pilotTemplateErrors(raw).length > 0) return null;
  const p = raw as Record<string, unknown>;
  // Sanitize cosmetic enums so cards/labels still render on a typo.
  if (!MATURITY.has(p.maturity as string)) p.maturity = "concept";
  if (!CAPITAL.has(p.capital_tier as string)) p.capital_tier = "low";
  if (!READINESS.has(p.readiness as string)) p.readiness = "24mo";
  if (!isNum(p.time_to_first_impact_months)) p.time_to_first_impact_months = 12;
  // Drop bankability rows whose status would crash the renderer's lookup map.
  p.bankability = (p.bankability as Array<Record<string, unknown>>).filter(
    (c) => isObj(c) && RISKCOLOR.has(c.status as string),
  );
  // Drop slider rows the engine can't clamp with (defaultSliderState would
  // otherwise seed NaN into every downstream formula).
  p.sliders = (p.sliders as Array<Record<string, unknown>>).filter(
    (s) =>
      isObj(s) && typeof s.key === "string" &&
      isNum(s.min) && isNum(s.max) && isNum(s.default) && (s.min as number) <= (s.max as number),
  );
  // Risk rows: the register renders TYPE_TONE[r.type].ring (crash on an
  // out-of-enum type) and severity feeds the risk score — coerce, don't drop.
  p.risks = (p.risks as Array<Record<string, unknown>>).filter(isObj);
  for (const r of p.risks as Array<Record<string, unknown>>) {
    if (!RISKTYPE.has(r.type as string)) r.type = "endo";
    const sev = r.severity;
    r.severity = isNum(sev) ? Math.min(5, Math.max(1, Math.round(sev))) : 3;
  }
  // Financing edges: a non-finite value NaN-poisons the Sankey layout and the
  // portfolio aggregate (`prev.value += e.value`).
  p.financing = (p.financing as Array<Record<string, unknown>>).filter(
    (e2) => isObj(e2) && typeof e2.from === "string" && typeof e2.to === "string" && isNum(e2.value),
  );
  if (!isArr(p.decision_makers)) p.decision_makers = [];
  if (!isArr(p.citations)) p.citations = [];
  if (typeof p.methodology_notes !== "string") p.methodology_notes = "";
  // Geographic scope. The map highlight iterates `countries_iso3` and the header
  // renders `kind` through a lookup map, so a malformed block would take the
  // detail page down. Sanitize rather than reject — scope is additive, and a
  // record that loses it degrades to a single-country card, not a crash.
  if (p.scope !== undefined) {
    const s = p.scope as Record<string, unknown> | null;
    if (!isObj(s)) {
      delete p.scope;
    } else {
      const isos = (isArr(s.countries_iso3) ? s.countries_iso3 : [])
        .filter((x): x is string => typeof x === "string" && /^[A-Za-z]{3}$/.test(x))
        .map((x) => x.toUpperCase());
      // De-dupe, and keep the primary first so the map's first highlight and
      // the card's country chip always agree.
      const primary = typeof p.country_primary_iso3 === "string" ? p.country_primary_iso3.toUpperCase() : "";
      const ordered = [...new Set(primary && isos.includes(primary) ? [primary, ...isos] : isos)];
      if (ordered.length === 0) {
        delete p.scope;
      } else {
        s.countries_iso3 = ordered;
        if (!SCOPE_KIND.has(s.kind as string)) {
          s.kind = ordered.length > 1 ? "multi-country" : "country";
        }
        if (typeof s.bloc !== "string" || !s.bloc) s.bloc = undefined;
      }
    }
  }
  return p as unknown as PilotTemplate;
}

/**
 * Sanitize an archetype: drop sub-entries whose enum key is out of range so no
 * section ever dereferences an undefined lookup, and coerce display-only enums.
 * Never throws, never rejects (archetype sections are individually optional).
 */
export function sanitizeArchetype(raw: unknown): PilotArchetype | null {
  if (!isObj(raw)) return null;
  const a = raw as Record<string, any>;
  if (isArr(a.theory_of_change)) {
    a.theory_of_change = a.theory_of_change.filter((c: any) => TOC_KIND.has(c?.kind));
  }
  if (isArr(a.beneficiaries)) {
    a.beneficiaries = a.beneficiaries.filter((b: any) => TIER.has(b?.tier));
  }
  if (isObj(a.stakeholder_graph) && isArr(a.stakeholder_graph.edges)) {
    a.stakeholder_graph.edges = (a.stakeholder_graph.edges as any[]).filter(
      (e: any) => EDGE_KIND.has(e?.kind),
    );
  }
  if (isArr(a.regulatory_pathway)) {
    for (const s of a.regulatory_pathway as any[]) if (!RISKCOLOR.has(s?.status)) s.status = "yellow";
  }
  if (isArr(a.monitoring_plan)) {
    for (const k of a.monitoring_plan as any[]) if (!CADENCE.has(k?.cadence)) k.cadence = "annual";
  }
  if (isArr(a.sensitivity)) {
    // The tornado calls .toFixed on both swings of every row.
    a.sensitivity = a.sensitivity.filter(
      (s: any) => isObj(s) && isNum(s.low_swing_pct) && isNum(s.high_swing_pct),
    );
  }
  return a as unknown as PilotArchetype;
}
