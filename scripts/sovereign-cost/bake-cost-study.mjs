#!/usr/bin/env node
/**
 * Map verified assembled.json → public/data/compute-sovereignty/cost-study.json.
 *
 * assembled.json (release build) uses domainLabels and omits benchmarks + the
 * fiscal-budget inputs added after the release build. This baker:
 *   - renames domainLabels → domain_labels
 *   - carries benchmarks from the live cost-study.json unchanged (assembled
 *     has none)
 *   - merges fiscal inputs (gov_expenditure_pct_gdp, gov_revenue_pct_gdp,
 *     education_spend_pct_gdp, health_spend_pct_gdp, fiscal_balance_pct_gdp)
 *     from the live file by iso3 so the investment-case UI keeps working
 *   - sets meta.as_of / assumption_params / verified from the verified release
 *
 * Usage: bun scripts/sovereign-cost/bake-cost-study.mjs <path-to-assembled.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = join(ROOT, "public/data/compute-sovereignty/cost-study.json");
const LIVE = OUT;

const FISCAL_KEYS = [
  "gov_expenditure_pct_gdp",
  "gov_revenue_pct_gdp",
  "education_spend_pct_gdp",
  "health_spend_pct_gdp",
  "fiscal_balance_pct_gdp",
];

const assembledPath = process.argv[2];
if (!assembledPath) {
  console.error("Usage: bake-cost-study.mjs <path-to-assembled.json>");
  process.exit(1);
}

const assembled = JSON.parse(readFileSync(resolve(assembledPath), "utf8"));
const live = JSON.parse(readFileSync(LIVE, "utf8"));

const assumptionParams = assembled.param_meta.filter((p) => p.assumption === true).length;
const liveByIso = new Map(live.countries.map((c) => [c.iso3, c]));

const countries = assembled.countries.map((c) => {
  const prev = liveByIso.get(c.iso3);
  const inputs = { ...c.inputs };
  if (prev) {
    for (const key of FISCAL_KEYS) {
      if (!(key in inputs) && key in prev.inputs) {
        inputs[key] = prev.inputs[key];
      }
    }
  }
  return { ...c, inputs };
});

const out = {
  meta: {
    as_of: "2026-10-15",
    n_countries: countries.length,
    assumption_params: assumptionParams,
    param_count: assembled.param_meta.length,
    verified: true,
  },
  // assembled.json has no benchmarks — carry the live file's cloud_gpu + EAR block.
  benchmarks: live.benchmarks,
  params: assembled.params,
  param_meta: assembled.param_meta,
  peers: assembled.peers,
  semis: assembled.semis,
  findings: assembled.findings,
  domain_labels: assembled.domainLabels,
  countries,
};

writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
console.log(
  `Wrote ${OUT}: as_of=${out.meta.as_of} countries=${out.meta.n_countries} assumptions=${out.meta.assumption_params}/${out.meta.param_count} verified=${out.meta.verified}`,
);
