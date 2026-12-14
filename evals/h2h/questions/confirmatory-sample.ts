/** Seed-locked confirmatory-holdout sampler (V2).
 *
 *  Does NOT peek at V1 scored residuals. Candidates are filtered by id/series
 *  overlap with the locked V1 instrument, then by the quotas in
 *  prereg/CONFIRMATORY-ITEM-SPEC.md. Authoring still happens by humans; this
 *  module only audits and draws. */
import type { JobTask, Lang, RegulatorType } from "../types.js";
import { ANCHOR_SEED, fisherYates, mulberry32 } from "./rng.js";

export const CONFIRMATORY_SEED = ANCHOR_SEED; // 20260823 — same recorded seed family
export const CONFIRMATORY_STRATUM = "confirmatory-holdout" as const;

export const CONFIRMATORY_TARGETS = {
  d3Ev: 50,
  d4Ev: 30,
  abstention: 20,
  minCountries: 12,
  maxPerCountry: 4,
  maxCountryShare: 0.15,
  minEs: 0.6,
  minPt: 0.15,
} as const;

export const REGULATOR_TYPES: readonly RegulatorType[] = [
  "data-protection",
  "competition",
  "telecom",
  "central-bank",
  "comptroller",
  "sectoral-ministry",
];

export interface ConfirmatoryCandidate {
  id: string;
  dimension: "D3" | "D4";
  lang: Lang;
  country: string; // ISO3
  seriesId: string;
  expectAbstention: boolean;
  regulatorType?: RegulatorType;
  question?: string;
}

export interface QuotaViolation {
  code: string;
  detail: string;
}

export function v1Index(tasks: readonly JobTask[]): { ids: Set<string>; seriesIds: Set<string> } {
  const ids = new Set<string>();
  const seriesIds = new Set<string>();
  for (const t of tasks) {
    ids.add(t.id);
    for (const ev of t.expectedValues) {
      if (ev.primarySource.seriesId) seriesIds.add(ev.primarySource.seriesId);
      if (ev.corpusCitationId) seriesIds.add(ev.corpusCitationId);
    }
  }
  return { ids, seriesIds };
}

/** Refuse any candidate that reuses a V1 item id or publisher series.
 *  Residual peeking is not a code path — there is no accuracy field here. */
export function overlapWithV1(
  candidates: readonly ConfirmatoryCandidate[],
  v1: { ids: ReadonlySet<string>; seriesIds: ReadonlySet<string> },
): ConfirmatoryCandidate[] {
  return candidates.filter((c) => v1.ids.has(c.id) || v1.seriesIds.has(c.seriesId));
}

export function auditConfirmatoryPool(
  candidates: readonly ConfirmatoryCandidate[],
  v1: { ids: ReadonlySet<string>; seriesIds: ReadonlySet<string> },
): QuotaViolation[] {
  const violations: QuotaViolation[] = [];
  const overlap = overlapWithV1(candidates, v1);
  if (overlap.length) {
    violations.push({
      code: "v1-overlap",
      detail: overlap.map((c) => `${c.id}/${c.seriesId}`).join(", "),
    });
  }

  const iso = /^[A-Z]{3}$/;
  for (const c of candidates) {
    if (!iso.test(c.country)) {
      violations.push({ code: "bad-country", detail: `${c.id} country=${c.country}` });
    }
  }

  const ev = candidates.filter((c) => !c.expectAbstention);
  const abst = candidates.filter((c) => c.expectAbstention);
  const d3 = ev.filter((c) => c.dimension === "D3");
  const d4 = ev.filter((c) => c.dimension === "D4");
  if (d3.length < CONFIRMATORY_TARGETS.d3Ev) {
    violations.push({ code: "d3-short", detail: `D3 EV n=${d3.length} < ${CONFIRMATORY_TARGETS.d3Ev}` });
  }
  if (d4.length < CONFIRMATORY_TARGETS.d4Ev) {
    violations.push({ code: "d4-short", detail: `D4 EV n=${d4.length} < ${CONFIRMATORY_TARGETS.d4Ev}` });
  }
  if (abst.length < CONFIRMATORY_TARGETS.abstention) {
    violations.push({ code: "abstention-short", detail: `abstention n=${abst.length}` });
  }

  const byCountry = new Map<string, number>();
  for (const c of ev) byCountry.set(c.country, (byCountry.get(c.country) ?? 0) + 1);
  if (byCountry.size < CONFIRMATORY_TARGETS.minCountries) {
    violations.push({ code: "countries-short", detail: `n=${byCountry.size}` });
  }
  for (const [cc, n] of byCountry) {
    if (n > CONFIRMATORY_TARGETS.maxPerCountry) {
      violations.push({ code: "country-cap", detail: `${cc}=${n}` });
    }
    if (ev.length && n / ev.length > CONFIRMATORY_TARGETS.maxCountryShare + 1e-12) {
      violations.push({ code: "country-share", detail: `${cc}=${n}/${ev.length}` });
    }
  }

  const n = candidates.length;
  if (n) {
    const es = candidates.filter((c) => c.lang === "es").length / n;
    const pt = candidates.filter((c) => c.lang === "pt").length / n;
    if (es < CONFIRMATORY_TARGETS.minEs) violations.push({ code: "es-short", detail: `es=${es.toFixed(3)}` });
    if (pt < CONFIRMATORY_TARGETS.minPt) violations.push({ code: "pt-short", detail: `pt=${pt.toFixed(3)}` });
  }

  const d3Reg = d3.filter((c) => c.regulatorType);
  const types = new Set(d3Reg.map((c) => c.regulatorType));
  for (const t of REGULATOR_TYPES) {
    if (!types.has(t)) violations.push({ code: "regulator-gap", detail: t });
  }
  return violations;
}

/** Deterministic draw: sort by id, then Fisher–Yates with the recorded seed.
 *  Never takes a V1 residual as input. */
export function sampleConfirmatory(
  pool: readonly ConfirmatoryCandidate[],
  n: number,
  seed = CONFIRMATORY_SEED,
): ConfirmatoryCandidate[] {
  if (n > pool.length) throw new Error(`sampleConfirmatory: asked for ${n} from ${pool.length}`);
  const sorted = [...pool].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return fisherYates(sorted, mulberry32(seed)).slice(0, n);
}
