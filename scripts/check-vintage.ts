/**
 * Prebuild gate: how many published figures break the two-year vintage rule.
 *
 * The 2026-08-13 review set one rule for the platform ("máximo citar datos de
 * 2024; optimizar para presentar 2025"): a figure may be at most
 * `STALE_AFTER_YEARS` behind the current year. Before this script nothing
 * enforced it. `scripts/freshness-guard.py` only guards a re-ingest against
 * destroying coverage, and `scripts/bake-data-health.ts` scores a cell by the
 * MEDIAN age of its indicators, which is why the platform reported 2 stale
 * cells out of 260 while 27% of individual figures violated the rule
 *.
 *
 * The threshold and the year-resolution order come from `src/lib/vintage.ts`,
 * the same module the headline strips and indicator tiles render from, so what
 * this gate counts is exactly what a reader sees on the page.
 *
 * ## Why a ratchet and not a hard zero
 *
 * Most violations are not a backlog — they are the upstream source's own
 * frontier. Ecuador's R&D-%-GDP is 2014 in the World Bank, in UNESCO UIS and in
 * CEPALSTAT because Ecuador has filed no newer GERD survey; re-running the
 * ingest returns 2014 again. Failing the build on those would red every
 * stream's deploy for a number no engineer can move. So the gate is a
 * **ratchet**: today's count is the ceiling, and it may only go down. A new
 * stale figure fails; an existing one does not.
 *
 * Lowering `RATCHET` is the deliverable of every future refresh — run this
 * script, take the number it prints, commit it.
 *
 * ## Why it enforces, and why it stands down at the year boundary
 *
 * Until 2026-09-09 this gate ran `--warn` in the prebuild: it printed the number
 * and always exited 0, so nothing stopped a new stale figure from landing. The
 * two-year rule was documented, measured, and unenforceable. It now fails the
 * build above the ratchet.
 *
 * The one thing that could not be allowed to happen is a build break nobody
 * caused. `oldestAllowed` rolls with the calendar, so on 1 January the whole
 * 2024 cohort becomes stale at once and the count leaps thousands above a
 * ceiling measured in the old year — reddening every stream's deploy for a
 * number no engineer moved. So the ratchet records the year it was measured in,
 * and outside that year the gate reports loudly and exits 0 until someone
 * re-measures and commits the new ceiling. Enforcement resumes the moment the
 * two agree again.
 *
 * ## Modes
 *
 *   bun run scripts/check-vintage.ts            # enforce the ratchet (exit 1 above it) — prebuild
 *   bun run scripts/check-vintage.ts --warn     # report only, never fail
 *   bun run scripts/check-vintage.ts --strict   # fail on ANY stale figure (aspirational)
 *   bun run scripts/check-vintage.ts --verbose  # + worst offenders by indicator/source/country
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STALE_AFTER_YEARS, vintageOf, vintageStatus } from "../src/lib/vintage";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PCACHE = path.join(ROOT, "public", "data", "parameter-cache");

/**
 * Ceiling for stale country-level indicator cells. First measured 2026-08-13 at
 * 1,746 after re-running every ingestible adapter (World Bank live refresh,
 * CEPALSTAT, WHO GHO, UNESCO UIS, UNICEF, ILOSTAT, UN SDG, UNODC CTS, OWID,
 * Climate Watch, Fragile States Index and the rest of scripts/sources/adapters.ts).
 * Everything counted here was re-fetched from its provider and came back at the
 * same year or older: it is source-frontier lag, not an un-run pipeline.
 *
 * Only ever edit this DOWN — with one exception, which is the reason this number
 * moved once: the corpus itself grew. Re-baselined 2026-08-18 to 3,770 when the
 * source-gap wave added 4,176 country-level figures (+59%) from publishers whose
 * own frontier is earlier than 2024 — PAHO cause-of-death mortality ends 2021
 * (WHO Global Health Estimates release), SE4ALL 2022, BOOST 2022, LPI and WITS
 * and RISE 2023, EdStats learning poverty 2019. Every one of those was fetched
 * live in that run and is the newest year the publisher has. Widening the corpus
 * with honest frontier-lagged data must not be indistinguishable from letting the
 * pipeline rot, so the ceiling moves with the measurement that earned it and the
 * gate keeps failing on any NEW stale figure. Do not raise it for anything else.
 *
 * Re-baselined again 2026-08-18 to 5,131 for wave E, on the same and only
 * admissible ground: the corpus grew by 1,277 country-series from publishers
 * whose own frontier predates 2024. WHO GHED's current release ends at 2023 (its
 * 2024 column is flagged preliminary and carries two of our 25 countries, so it
 * was deliberately not ingested); WHO HIDR is survey-derived, so a country's
 * latest point is its latest DHS/MICS and Nicaragua's is genuinely 2001; the NCD
 * Country Capacity Survey is biennial and last ran in 2023. Each was fetched live
 * in this run and is the newest year the publisher has. The MPOWER, IPU, IDEA and
 * OCDS series added in the same wave reach 2024-2026 and do not contribute here.
 *
 * Moved once more, to 8,386, when wave E's second block landed 154 further
 * indicators over 3,185 country-series. The contributors were checked family by
 * family and every one is the publisher's own frontier, not a stalled fetch:
 * JRC EDGAR's current release (EDGAR_2024_GHG) ends at 2023 for all 595 series;
 * IDB SCL is harmonised household-survey data, so a country's latest point is its
 * latest survey (median 2022); UNODC CTS carries the member-state reporting lag
 * (median 2023); and the World Bank Informal Economy Database's published series
 * stop at 2020. The families that are current — GI-TOC 2025, SIPRI 2025, OEC 2024,
 * UN EGDI 2024 — contribute nothing here, which is the check that this is lag and
 * not rot. Do not raise it for anything but measured corpus growth.
 *
 * Moved to 9,167 when the NSO official-docs corpus (#907) landed 36 new
 * indicators over 877 country-series, 243 of them older than the two-year rule.
 * `freshness-guard compare` against the pre-merge snapshot reports **0 regression
 * cells**: nothing was lost or rewound, so this is corpus growth, not an ingest
 * that slipped. Each contributing family is the publisher's own frontier, not a
 * stalled fetch: IMF GFS COFOG's current release ends at 2023 (Argentina's social
 * protection series runs 2002-2023 unbroken and stops there); RICYT's GERD and
 * researcher counts lag national S&T surveys; PEFA scores are assessment-cycle
 * artefacts published years apart; WID's pretax Gini and the UNICEF WASH ladder
 * are both survey-derived. The families that are current — VIIRS night lights,
 * World Bank remittances, Oxford GAIR — reach 2024-2025 and contribute nothing
 * here, which is the check that this is lag and not rot.
 *
 * Moved to 9,190 when the OGDILAC extract added the OECD-IDB Digital Government
 * Index. That edition is a single year, 2023, for 22 atlas countries plus the
 * regional mean (23 cells). It is the publisher's only edition in the extract,
 * not a rewind of a series that used to be newer.
 *
 * Moved to 9,328 when the DGI's six dimensions entered as their own
 * indicators: the same 2023 edition, 6 × 23 cells = 138.
 */
const RATCHET = 9328;

/**
 * Calendar year `RATCHET` was measured in. `oldestAllowed` is `currentYear - 2`,
 * so a ceiling counted in one year says nothing about the next: re-measure, then
 * move both numbers together. See "why it stands down at the year boundary".
 */
const RATCHET_MEASURED_YEAR = 2026;

/** Cells with no resolvable year at all. Separate defect, separate ceiling. */
const UNKNOWN_RATCHET = 0;

interface Indicator {
  id?: string;
  label?: string;
  source?: string;
  vintage_year?: number | null;
  year?: number | null;
  series?: Array<{ year?: number | null }> | null;
  citation_id?: string | null;
}

interface Cell {
  parameter_slug?: string;
  geography_iso?: string;
  payload?: { indicators?: Indicator[] };
}

const argv = new Set(process.argv.slice(2));
const WARN_ONLY = argv.has("--warn");
const STRICT = argv.has("--strict");
const VERBOSE = argv.has("--verbose") || argv.has("-v");

const now = new Date();
const currentYear = now.getFullYear();
const oldestAllowed = currentYear - STALE_AFTER_YEARS;

interface Offender {
  file: string;
  iso: string;
  pillar: string;
  indicator: string;
  label: string;
  source: string;
  year: number;
}

const files = (await fs.readdir(PCACHE)).filter((f) => f.endsWith(".json")).sort();

let total = 0;
const stale: Offender[] = [];
const unknown: Array<{ file: string; indicator: string }> = [];
/**
 * Figures whose only resolvable year is in the FUTURE — a published projection,
 * not an observation. `vintageOf` rejects a future year (correctly: it is not a
 * vintage), which used to drop these into `unknown` and read as "the ingest
 * forgot to stamp a year". They are the opposite: WRI Aqueduct's business-as-usual
 * water-stress scenario ships points at 2030 / 2050 / 2080, all fetched, all
 * labelled PROYECTADO. Counting them as undated would hide a real undated figure
 * behind a ratchet raised to accommodate scenarios, so they are named and counted
 * apart, and UNKNOWN_RATCHET stays at 0.
 */
const projected: Array<{ file: string; indicator: string; horizon: number }> = [];
const byYear = new Map<number, number>();
const staleByIndicator = new Map<string, { n: number; label: string; source: string; years: Set<number> }>();
const staleBySource = new Map<string, number>();
const staleByCountry = new Map<string, number>();
const staleByPillar = new Map<string, number>();
const totalByCountry = new Map<string, number>();
const totalByPillar = new Map<string, number>();

const bump = <K,>(m: Map<K, number>, k: K) => m.set(k, (m.get(k) ?? 0) + 1);

/**
 * The scenario horizon of a figure whose year is in the future, or null if the
 * figure carries no plausible year at all (the genuinely undated case).
 * Deliberately reads the same fields `vintageOf` reads, so the two agree on what
 * a "year" is and disagree only on which side of today it falls.
 */
function futureHorizonOf(ind: Indicator, thisYear: number): number | null {
  const candidates: unknown[] = [
    ind.vintage_year,
    ind.year,
    ...(ind.series ?? []).map((p) => p?.year),
  ];
  let best: number | null = null;
  for (const c of candidates) {
    const n = typeof c === "string" ? Number.parseInt(c, 10) : typeof c === "number" ? c : NaN;
    if (!Number.isFinite(n)) continue;
    const y = Math.trunc(n);
    if (y > thisYear && y <= 2200 && (best == null || y > best)) best = y;
  }
  return best;
}

for (const f of files) {
  let cell: Cell;
  try {
    cell = JSON.parse(await fs.readFile(path.join(PCACHE, f), "utf8")) as Cell;
  } catch {
    continue; // shape gates elsewhere own malformed JSON
  }
  const iso = cell.geography_iso ?? f.replace(/\.json$/, "").split("__")[1] ?? "?";
  const pillar = cell.parameter_slug ?? f.split("__")[0];
  for (const ind of cell.payload?.indicators ?? []) {
    total++;
    bump(totalByCountry, iso);
    bump(totalByPillar, pillar);
    const year = vintageOf(ind, now);
    const status = vintageStatus(year, now);
    if (status === "unknown") {
      const horizon = futureHorizonOf(ind, currentYear);
      if (horizon != null) projected.push({ file: f, indicator: ind.id ?? "?", horizon });
      else unknown.push({ file: f, indicator: ind.id ?? "?" });
      continue;
    }
    bump(byYear, year!);
    if (status !== "stale") continue;
    const id = ind.id ?? "?";
    stale.push({
      file: f,
      iso,
      pillar,
      indicator: id,
      label: ind.label ?? id,
      source: ind.source ?? "sin fuente",
      year: year!,
    });
    const agg = staleByIndicator.get(id) ?? { n: 0, label: ind.label ?? id, source: ind.source ?? "?", years: new Set<number>() };
    agg.n++;
    agg.years.add(year!);
    staleByIndicator.set(id, agg);
    bump(staleBySource, ind.source ?? "sin fuente");
    bump(staleByCountry, iso);
    bump(staleByPillar, pillar);
  }
}

const pct = (n: number, d: number) => (d ? ((100 * n) / d).toFixed(1) : "0.0");
const fresh = total - stale.length - unknown.length - projected.length;

console.log(
  `check-vintage: ${total} country-level figures in ${files.length} parameter-cache cells · ` +
    `rule = no older than ${oldestAllowed} (current year ${currentYear} − ${STALE_AFTER_YEARS})`,
);
console.log(
  `  within the rule : ${fresh} (${pct(fresh, total)}%)\n` +
    `  stale           : ${stale.length} (${pct(stale.length, total)}%)  ratchet ${RATCHET}\n` +
    `  undated         : ${unknown.length} (${pct(unknown.length, total)}%)  ratchet ${UNKNOWN_RATCHET}\n` +
    `  projections     : ${projected.length} (${pct(projected.length, total)}%)  ` +
    `scenario figures dated ahead of ${currentYear}; not a vintage, not a defect`,
);

if (VERBOSE && projected.length) {
  const byInd = new Map<string, { n: number; horizon: number }>();
  for (const p of projected) {
    const a = byInd.get(p.indicator) ?? { n: 0, horizon: 0 };
    a.n++;
    a.horizon = Math.max(a.horizon, p.horizon);
    byInd.set(p.indicator, a);
  }
  console.log("\n  projections (horizon is the scenario year, not the data vintage):");
  for (const [id, a] of [...byInd.entries()].sort((x, y) => y[1].n - x[1].n)) {
    console.log(`    ${String(a.n).padStart(4)}  ${id.padEnd(40)} → ${a.horizon}`);
  }
}

if (VERBOSE) {
  const oldest = [...stale].sort((a, b) => a.year - b.year).slice(0, 15);
  console.log("\n  oldest figures still published:");
  for (const o of oldest) {
    console.log(`    ${o.year}  ${o.iso.padEnd(5)} ${o.pillar.padEnd(32)} ${o.indicator}  (${o.source})`);
  }

  console.log("\n  worst indicators (stale cells · vintages):");
  for (const [id, a] of [...staleByIndicator.entries()].sort((x, y) => y[1].n - x[1].n).slice(0, 20)) {
    const years = [...a.years].sort((p, q) => p - q);
    console.log(`    ${String(a.n).padStart(4)}  ${id.padEnd(34)} ${years.join(",")}  (${a.source})`);
  }

  console.log("\n  worst sources:");
  for (const [s, n] of [...staleBySource.entries()].sort((x, y) => y[1] - x[1]).slice(0, 15)) {
    console.log(`    ${String(n).padStart(4)}  ${s}`);
  }

  console.log("\n  worst countries (stale / total):");
  for (const [c, n] of [...staleByCountry.entries()].sort((x, y) => y[1] / (totalByCountry.get(y[0]) ?? 1) - x[1] / (totalByCountry.get(x[0]) ?? 1)).slice(0, 10)) {
    console.log(`    ${c.padEnd(6)} ${String(n).padStart(4)}/${String(totalByCountry.get(c) ?? 0).padStart(4)}  ${pct(n, totalByCountry.get(c) ?? 0)}%`);
  }

  console.log("\n  worst pillars (stale / total):");
  for (const [p, n] of [...staleByPillar.entries()].sort((x, y) => y[1] / (totalByPillar.get(y[0]) ?? 1) - x[1] / (totalByPillar.get(x[0]) ?? 1))) {
    console.log(`    ${p.padEnd(34)} ${String(n).padStart(4)}/${String(totalByPillar.get(p) ?? 0).padStart(4)}  ${pct(n, totalByPillar.get(p) ?? 0)}%`);
  }
}

const over = stale.length - RATCHET;
const unknownOver = unknown.length - UNKNOWN_RATCHET;

// The rolling rule has moved past the measurement, so the ceiling below is not
// comparable to the count above. Report, do not fail.
const RATCHET_EXPIRED = currentYear !== RATCHET_MEASURED_YEAR;
const enforcing = !WARN_ONLY && !RATCHET_EXPIRED;

if (RATCHET_EXPIRED) {
  console.error(
    `\n! check-vintage: the ratchet (${RATCHET}) was measured in ${RATCHET_MEASURED_YEAR}; ` +
      `the rule now cuts at ${oldestAllowed}.\n` +
      `  This year's count is ${stale.length}. Re-measure and commit both RATCHET and\n` +
      `  RATCHET_MEASURED_YEAR in ${path.relative(ROOT, __filename)} to re-arm the gate.\n` +
      "  Until then this check reports without failing the build.",
  );
}

if (unknownOver > 0) {
  console.error(
    `\n✗ check-vintage: ${unknown.length} figure(s) carry no resolvable year (ceiling ${UNKNOWN_RATCHET}).`,
  );
  for (const u of unknown.slice(0, 20)) console.error(`  · ${u.file} · ${u.indicator}`);
  if (unknown.length > 20) console.error(`  · … and ${unknown.length - 20} more`);
  console.error(
    "  An undated figure is not a fresh one. Stamp `vintage_year` at ingest\n" +
      "  (scripts/ingest-multisource.ts sets it from the last observation).",
  );
}

if (STRICT && stale.length > 0) {
  console.error(
    `\n✗ check-vintage --strict: ${stale.length} figure(s) older than ${oldestAllowed}.`,
  );
  if (enforcing) process.exit(1);
}

if (over > 0) {
  console.error(
    `\n✗ check-vintage: ${stale.length} stale figures, ${over} above the ratchet of ${RATCHET}.\n` +
      "  Something added figures older than the two-year rule, or an ingest\n" +
      "  regressed a vintage. Diagnose with:\n" +
      "    python3 scripts/freshness-guard.py compare <snapshot.json>\n" +
      "  and repair with `repair --apply`. Raise RATCHET only if a genuinely new\n" +
      "  source arrives whose own frontier is older than the rule, and say why.",
  );
  if (enforcing) process.exit(1);
} else if (over < 0) {
  console.log(
    `\n  ratchet can be lowered: ${RATCHET} → ${stale.length} ` +
      `(${-over} fewer stale figures than the recorded ceiling). Edit RATCHET in ${path.relative(ROOT, __filename)}.`,
  );
}

if (unknownOver > 0 && enforcing) process.exit(1);

console.log(
  `\n✓ check-vintage: ${pct(fresh, total)}% of published figures are ${oldestAllowed} or newer` +
    (WARN_ONLY ? " (warn mode: never fails the build)" : ""),
);
