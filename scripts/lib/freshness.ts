/**
 * freshness.ts — the platform's "no live dataset older than two years" rule,
 * measured over whole dataset families rather than individual figures.
 *
 * ## Why this exists next to check-vintage
 *
 * `scripts/check-vintage.ts` counts INDIVIDUAL FIGURES inside
 * `public/data/parameter-cache/**` that break the two-year rule and holds that
 * count under a ratchet. It answers "how much of the corpus is old?".
 *
 * It cannot answer the other question, which is the one the 2026-09-09 freshness
 * decision actually asked: **is there a shipped dataset that nobody has been able
 * to advance at all?** A feed whose newest observation is three years old is not
 * a corpus with some lag in it — it is a surface served to the reader as live
 * while its last update predates the rule. Two real cases came out of the audit
 * that produced this file, and they look identical to a per-figure counter:
 *
 *   · `public/data/dependency/**` — 19 of 25 countries sat at trade-year 2023
 *     because the 2026-07-23 UN Comtrade bake died six countries in. Comtrade
 *     had 2024/2025 for every one of them. Nothing in the build said so.
 *   · the five Global Data Lab families — their frontier is 2023 and stays there
 *     until GDL ships a release past v10.2. Honest publisher lag, not rot.
 *
 * One is a stalled pipeline, the other is the shape of the world. This module
 * separates them: a dataset is fresh, or it is stale, or it carries a **dated,
 * evidenced, expiring exemption** recording that the publisher itself has not
 * moved.
 *
 * ## The exemption is the whole point
 *
 * An exemption is not a mute button. It records who publishes the data, which
 * release we are pinned to, that release's frontier year, the URL that proves
 * it, when a human last verified it live, and the date by which it must be
 * verified again. The gate fails when:
 *
 *   · a dataset is stale and no exemption covers it     → refresh or replace it;
 *   · an exemption is past `review_by`                  → re-verify the publisher;
 *   · the measured frontier no longer equals the declared one → the publisher
 *     moved (or we regressed), so the claim on file is no longer true;
 *   · an exemption covers something that is fresh again → delete it.
 *
 * The last two are what stop this from decaying into a permanent allowlist,
 * which is the failure mode of every "known issues" file ever written.
 *
 * Pure functions and data only — no fs, no fetch, no clock of its own. `now` is
 * injectable so tests pin a date instead of depending on the calendar.
 * `scripts/check-freshness.ts` is the I/O half.
 */

import { STALE_AFTER_YEARS } from "../../src/lib/vintage";

/**
 * Maximum age of a dataset's newest observation, in days.
 *
 * Derived from the one platform-wide constant rather than restated, so the
 * family gate and the figure gate can never disagree about what "two years"
 * means. 730 days at `STALE_AFTER_YEARS = 2`.
 */
export const MAX_OBSERVATION_AGE_DAYS = STALE_AFTER_YEARS * 365;

/** A publisher whose own newest release is older than the platform rule. */
export interface FrontierExemption {
  /** Who publishes the upstream data. */
  publisher: string;
  /** The exact release we are pinned to, as the publisher names it. */
  release: string;
  /** Last year with data in that release. Must equal what the files measure. */
  frontier_year: number;
  /** URL a reviewer can open to confirm `release` is still the newest one. */
  evidence: string;
  /** ISO date on which a human last confirmed the two lines above, live. */
  verified_on: string;
  /** ISO date after which the claim is unproven and the gate fails. */
  review_by: string;
  /** One sentence: why no fresher source covers this concept. */
  why: string;
  /**
   * File basenames this exemption covers (`["CUB.json"]`). Omit to cover the
   * whole family. A per-record scope exists because a frontier is often a
   * property of one reporter, not of the feed: UN Comtrade is current for 24 of
   * the 25 countries and simply has no annual report from Cuba after 2022.
   * Exempting the whole family for that would blind the gate to the other 24.
   */
  records?: string[];
}

/** A shipped dataset family and the fields its records date themselves with. */
export interface DatasetFamily {
  /** Stable id, used in output and in the tests. */
  id: string;
  /** Path under `public/data`: a directory or a single .json file. */
  path: string;
  /** Human label for the report. */
  label: string;
  /**
   * Field names, anywhere in the record tree, that carry an OBSERVATION date.
   * Declared per family rather than sniffed, so a schema change that drops the
   * field surfaces as `undated` instead of silently passing on some other key.
   *
   * Never include `generated_at`, `last_refreshed` or `retrieved_at`: those say
   * when WE ran, not when the world was measured, and conflating the two is the
   * exact dishonesty this gate exists to prevent.
   */
  observation_fields: string[];
  /**
   * How the rule is applied across the family's files.
   *
   * `"family"` — the newest observation ANYWHERE must be inside the rule. Right
   * for heterogeneous families where one file legitimately mixes frontiers: a
   * `parameter-cache` cell carries ~150 indicators from dozens of publishers, and
   * demanding every one be current would just restate the ratchet `check-vintage`
   * already holds.
   *
   * `"record"` — EVERY file that carries data must be inside the rule. Right for
   * one-file-per-country families, and the only grain that catches the defect
   * that motivated this gate: when the Comtrade bake died six countries in, the
   * six it had refreshed to 2025 held the family's newest observation at 2025
   * while nineteen countries sat at 2023. Family grain reads that as current.
   *
   * A file carrying no observation value at all is skipped, not failed: an
   * honestly empty record (Comtrade has no report for Haiti, so the file is
   * `coverage: false` with null years) is coverage the bake refused to fabricate,
   * not a stale number. A family where NO file carries a date is `undated`,
   * which does fail.
   */
  grain: "family" | "record";
  /** Only while some part of the family sits at its publisher's own frontier. */
  exemptions?: FrontierExemption[];
}

/**
 * The Global Data Lab pin, shared by every family derived from it.
 *
 * GDL's bulk download is login-gated, so `scripts/sources/gdl-shdi.ts` harvests
 * the ungated table views; those pages declare `"version": "10.2"` and
 * `"temporalCoverage": "1990-2023"`. Verified against the release archive on
 * 2026-09-09: v10.2 (13-May-2026) is still the newest release GDL lists, so 2023
 * is the newest year that exists upstream — not the newest year we fetched.
 */
const GDL_EXEMPTION: FrontierExemption = {
  publisher: "Global Data Lab (Radboud University)",
  release: "Subnational HDI v10.2 (13-May-2026)",
  frontier_year: 2023,
  evidence: "https://globaldatalab.org/shdi/archive/",
  verified_on: "2026-09-09",
  review_by: "2027-03-31",
  why:
    "GDL is the only publisher of a harmonised subnational HDI panel covering " +
    "the 25 countries at region-year grain; v10.2 is its newest release and ends " +
    "at 2023. No alternative source covers the same concept at that grain.",
};

/**
 * The quantitative country/region datasets the product serves as live.
 *
 * Editorial and event corpora (news, documents, cases, pilots, personas,
 * positions, legislation) are deliberately out of scope: a 2019 law or a 2021
 * case study is the subject matter, not a stale measurement, and dating them by
 * this rule would be a category error.
 *
 * ## Known horizon: 2026-12-31
 *
 * The rule rolls with the calendar, so a family does not have to change for its
 * verdict to. Measured 2026-09-09, four families sit on a 2024 frontier at 617
 * days — `parameter-cache-adm1`, `transparency`, `climate-action` and `scores` —
 * and each crosses 730 days on **2026-12-31**, at which point this gate fails
 * them. That is the rule working, not a bug in it: a 2024-vintage dataset served
 * in 2027 genuinely is more than two years old. It is written down here so that
 * when it happens it is a dated obligation someone already knew about, rather
 * than a build break discovered on a holiday. Each is refreshable or, if its
 * publisher has genuinely not moved, declarable — the same two honest options
 * every other entry here had.
 */
export const FAMILIES: DatasetFamily[] = [
  {
    id: "parameter-cache",
    path: "parameter-cache",
    label: "Country indicator cells (10 pillars × 26 geographies)",
    observation_fields: ["vintage_year", "year"],
    grain: "family",
  },
  {
    id: "parameter-cache-adm1",
    path: "parameter-cache-adm1",
    label: "Subnational (ADM1) indicator cells",
    observation_fields: ["vintage_year", "year"],
    grain: "family",
  },
  {
    id: "parameter-cache-adm1-series",
    path: "parameter-cache-adm1-series",
    // No GDL exemption: since Subnational HDI v10.2 (13-May-2026) nothing in this
    // family breaks the two-year rule, and check-freshness fails on an exemption
    // that is no longer earning its place.
    label: "Subnational (ADM1) time series",
    observation_fields: ["vintage_year", "year"],
    grain: "family",
  },
  {
    id: "parameter-cache-adm1-universal",
    path: "parameter-cache-adm1-universal",
    label: "Subnational (ADM1) universal-coverage cells",
    observation_fields: ["vintage_year", "year"],
    grain: "family",
    exemptions: [GDL_EXEMPTION],
  },
  {
    id: "regional-convergence",
    path: "regional-convergence",
    label: "Cross-country convergence (σ/β)",
    observation_fields: ["end_year", "year"],
    grain: "family",
    exemptions: [GDL_EXEMPTION],
  },
  {
    id: "subnational-convergence",
    path: "subnational-convergence",
    label: "Within-country convergence (σ/β)",
    observation_fields: ["end_year", "year"],
    grain: "record",
    exemptions: [GDL_EXEMPTION],
  },
  {
    id: "gender-gap",
    path: "gender-gap",
    label: "Subnational gender gap (IDG-S)",
    observation_fields: ["end_year", "year"],
    grain: "record",
    exemptions: [GDL_EXEMPTION],
  },
  {
    id: "dependency",
    path: "dependency",
    label: "Trade dependency by partner bloc (UN Comtrade)",
    observation_fields: ["year_exports", "year_imports"],
    grain: "record",
    exemptions: [
      {
        publisher: "UN Comtrade",
        release: "Annual HS, reporter Cuba (M49 192)",
        frontier_year: 2022,
        evidence:
          "https://comtradeapi.un.org/public/v1/preview/C/A/HS?reporterCode=192&period=2025&partnerCode=0&flowCode=X&cmdCode=TOTAL&motCode=0&customsCode=C00&partner2Code=0",
        verified_on: "2026-09-09",
        review_by: "2027-03-31",
        why:
          "Cuba has filed no annual return with UN Comtrade after 2022; the 2023, " +
          "2024 and 2025 probes each return count 0. The other 24 reporters were " +
          "refreshed to 2024/2025 in the same run, so this is Cuba's reporting lag, " +
          "not ours. Haiti and Venezuela carry no recent report at all and ship as " +
          "coverage:false rather than as a stale number.",
        records: ["CUB.json"],
      },
    ],
  },
  {
    id: "transparency",
    path: "transparency",
    label: "Institutional transparency scores",
    observation_fields: ["year"],
    grain: "record",
  },
  {
    id: "climate-action",
    path: "climate-action",
    label: "Climate action index (IAC)",
    observation_fields: ["vintage_year", "year"],
    grain: "family",
  },
  {
    id: "democracy",
    path: "democracy",
    label: "Democratic-resilience indices",
    observation_fields: ["latest_year", "year"],
    grain: "family",
  },
  {
    id: "instability-nowcast",
    path: "instability-nowcast",
    label: "Instability nowcast",
    observation_fields: ["vintage_year", "year"],
    grain: "record",
  },
  {
    id: "frontier-indicators",
    path: "frontier-indicators",
    label: "Frontier (AI capacity) indicators",
    observation_fields: ["as_of", "vintage_year", "year"],
    grain: "record",
  },
  {
    id: "trends",
    path: "trends",
    label: "Per-pillar indicator trends",
    observation_fields: ["latest_year", "year"],
    grain: "family",
  },
  {
    id: "scores",
    path: "scores.json",
    label: "Composite pillar scores",
    observation_fields: ["vintage_year", "year"],
    grain: "family",
  },
];

/** Earliest year we accept as a plausible observation year. */
const MIN_PLAUSIBLE_YEAR = 1900;

/**
 * Resolve one observation-field value to the instant that observation is dated
 * to, or null if it is not an observation at all.
 *
 * ## Grain, and why a year is not 1 January
 *
 * An annual series point for 2024 describes all of 2024, so it is only complete
 * at the end of it. Dating it to 1 January would make every annual series read a
 * full year fresher than it is — the flattering direction, and exactly the error
 * this gate exists to catch. A period still in progress is dated to `now` rather
 * than to its end, so the current year is age 0 and never negative.
 *
 *   2024 / "2024"     → 2024-12-31
 *   2026 / "2026"     → today (the year is not over yet)
 *   "2025-Q1"         → 2025-03-31
 *   "2025-07"         → 2025-07-31
 *   "2025-07-14T…"    → 2025-07-14
 *
 * ## Projections are not observations
 *
 * `parameter-cache` and `trends` carry genuine forward series — IMF WEO runs to
 * 2031, the World Bank Climate Change Knowledge Portal's SSP scenarios to 2080.
 * A value dated after today is a *forecast*, and treating one as the newest
 * observation would pin those families at age 0 forever, turning the gate into
 * decoration. Anything whose period starts after `now` returns null.
 */
export function parseObservationDate(value: unknown, now: Date): Date | null {
  if (typeof value === "number") {
    return Number.isInteger(value) ? fromYear(value, now) : null;
  }
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (!s) return null;

  const ymd = /^((?:19|20)\d{2})-(\d{2})-(\d{2})/.exec(s);
  if (ymd) {
    const d = new Date(`${ymd[1]}-${ymd[2]}-${ymd[3]}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < MIN_PLAUSIBLE_YEAR) return null;
    return d.getTime() > now.getTime() ? null : d;
  }
  const quarter = /^((?:19|20)\d{2})[-\s]?Q([1-4])$/i.exec(s);
  if (quarter) {
    const q = +quarter[2];
    // Day 0 of the month after the quarter's last month = that month's last day.
    return fromPeriod(Date.UTC(+quarter[1], (q - 1) * 3, 1), Date.UTC(+quarter[1], q * 3, 0), now);
  }
  const ym = /^((?:19|20)\d{2})-(\d{2})$/.exec(s);
  if (ym) {
    const m = +ym[2];
    if (m < 1 || m > 12) return null;
    return fromPeriod(Date.UTC(+ym[1], m - 1, 1), Date.UTC(+ym[1], m, 0), now);
  }
  const year = /^((?:19|20)\d{2})$/.exec(s);
  if (year) return fromYear(+year[1], now);
  return null;
}

/** A whole year, as a period. Rejects implausible and future years. */
function fromYear(y: number, now: Date): Date | null {
  if (y < MIN_PLAUSIBLE_YEAR || y > now.getUTCFullYear()) return null;
  return fromPeriod(Date.UTC(y, 0, 1), Date.UTC(y, 11, 31), now);
}

/**
 * A period that has begun is dated to its end, or to `now` while it is still
 * running. A period that has not begun is not an observation.
 */
function fromPeriod(startMs: number, endMs: number, now: Date): Date | null {
  if (startMs > now.getTime()) return null;
  return new Date(Math.min(endMs, now.getTime()));
}

/**
 * Walk a parsed record and collect every value stored under one of `fields`.
 * Depth-bounded because parameter-cache payloads nest indicators → series →
 * benchmarks, and an unbounded walk over 4,500 ADM1 files is the difference
 * between a fast gate and one people disable.
 */
export function collectObservationValues(
  node: unknown,
  fields: ReadonlySet<string>,
  out: unknown[] = [],
  depth = 0,
): unknown[] {
  if (depth > 12 || node == null) return out;
  if (Array.isArray(node)) {
    for (const item of node) collectObservationValues(item, fields, out, depth + 1);
    return out;
  }
  if (typeof node !== "object") return out;
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (fields.has(key) && (typeof value === "string" || typeof value === "number")) {
      out.push(value);
    }
    collectObservationValues(value, fields, out, depth + 1);
  }
  return out;
}

/** Whole days between an observation and now, floored at 0. */
export function ageInDays(observed: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - observed.getTime()) / 86_400_000));
}

/** One unit of judgement: a whole family at family grain, one file at record grain. */
export interface DatedUnit {
  /** Repo-relative file path, or the family path at family grain. */
  file: string;
  /** That unit's own newest observation. */
  newest: Date;
  ageDays: number;
}

export type FreshnessVerdict =
  /** Everything inside the rule, nothing left to explain. */
  | "fresh"
  /** Older than the rule with no exemption covering it — refresh or replace. */
  | "stale"
  /** Older than the rule, and the publisher itself has nothing newer. */
  | "exempt"
  /** An exemption is past `review_by`: nobody has re-checked the publisher. */
  | "exemption-expired"
  /** Measured frontier ≠ the declared one: the claim on file is no longer true. */
  | "exemption-stale-claim"
  /** Something is fresh again but still carries an exemption: delete it. */
  | "exemption-obsolete"
  /** No file in the family carries any of its declared observation fields. */
  | "undated";

export interface FamilyMeasurement {
  family: DatasetFamily;
  /** Files read (0 means the path is missing — a separate defect). */
  files: number;
  /** Files carrying at least one parseable observation date. */
  datedFiles: number;
  /** Newest observation found anywhere in the family, or null if undated. */
  newest: Date | null;
  /** Age of `newest` in days, or null. */
  ageDays: number | null;
  /** Every dated file that breaks the rule on its own, oldest last. */
  staleRecords: DatedUnit[];
}

export interface FamilyResult extends FamilyMeasurement {
  verdict: FreshnessVerdict;
  /** Whether this verdict must fail the build. */
  failing: boolean;
  /** One line explaining the verdict. */
  note: string;
  /** Stale units nothing on file explains. Empty unless the verdict is `stale`. */
  unexplained: DatedUnit[];
}

const PASSING: ReadonlySet<FreshnessVerdict> = new Set<FreshnessVerdict>(["fresh", "exempt"]);

/** Verdicts in descending order of how much they should worry a reviewer. */
const SEVERITY: FreshnessVerdict[] = [
  "undated",
  "stale",
  "exemption-expired",
  "exemption-stale-claim",
  "exemption-obsolete",
  "exempt",
  "fresh",
];

const basename = (p: string) => p.split("/").pop() ?? p;

/**
 * Turn a measurement into a verdict.
 *
 * The unit of judgement depends on the family's grain: one pseudo-unit for the
 * whole family, or one per dated file. Every stale unit must be covered by an
 * exemption that is in scope, unexpired, and still describing the frontier the
 * files actually show — and every exemption must still be covering something.
 * Whichever problem is worst wins the verdict; the rest are appended to the note
 * so one run tells you everything, rather than one thing per run.
 */
export function judge(m: FamilyMeasurement, now: Date): FamilyResult {
  const { family, newest, ageDays } = m;
  const finish = (
    verdict: FreshnessVerdict,
    note: string,
    unexplained: DatedUnit[] = [],
  ): FamilyResult => ({ ...m, verdict, failing: !PASSING.has(verdict), note, unexplained });

  if (newest == null || ageDays == null) {
    return finish(
      "undated",
      `no file carries any of [${family.observation_fields.join(", ")}] — an undated ` +
        "dataset is not a fresh one; stamp the observation date at bake time",
    );
  }

  // The units this family is judged in.
  const staleUnits: DatedUnit[] =
    family.grain === "record"
      ? m.staleRecords
      : ageDays > MAX_OBSERVATION_AGE_DAYS
        ? [{ file: family.path, newest, ageDays }]
        : [];

  const exemptions = family.exemptions ?? [];
  const problems: string[] = [];
  const covered = new Set<DatedUnit>();
  // Units an exemption claims but no longer validly explains. They are NOT
  // "unexplained": reporting them as plain staleness would bury the actual
  // cause — that the claim on file lapsed or stopped being true — under a
  // generic "refresh this" the operator has no way to act on.
  const attributed = new Set<DatedUnit>();
  let exemptNote = "";

  for (const ex of exemptions) {
    const inScope = ex.records
      ? staleUnits.filter((u) => ex.records!.includes(basename(u.file)))
      : staleUnits;

    if (inScope.length === 0) {
      // Nothing left for it to explain: either the data caught up or the scope
      // names a record that no longer exists. Either way the claim must go.
      problems.push(
        `exemption-obsolete: ${ex.publisher} · ${ex.release} covers ` +
          `${ex.records ? ex.records.join(", ") : "the whole family"}, but nothing there ` +
          "breaks the rule any more — delete it from FAMILIES",
      );
      continue;
    }

    const reviewBy = new Date(`${ex.review_by}T00:00:00Z`);
    if (Number.isNaN(reviewBy.getTime())) {
      problems.push(`exemption-expired: ${ex.publisher} has an unparseable review_by "${ex.review_by}"`);
      for (const u of inScope) attributed.add(u);
      continue;
    }
    if (now.getTime() > reviewBy.getTime()) {
      problems.push(
        `exemption-expired: ${ex.publisher} · ${ex.release} lapsed on ${ex.review_by} ` +
          `(last verified ${ex.verified_on}) — re-check ${ex.evidence} for a newer release, ` +
          "then refresh the data or re-date the claim",
      );
      for (const u of inScope) attributed.add(u);
      continue;
    }

    const mismatched = inScope.filter((u) => u.newest.getUTCFullYear() !== ex.frontier_year);
    if (mismatched.length) {
      problems.push(
        `exemption-stale-claim: ${ex.publisher} declares frontier ${ex.frontier_year}, but ` +
          `${mismatched.length} covered record(s) measure ` +
          `${[...new Set(mismatched.map((u) => u.newest.getUTCFullYear()))].sort().join("/")} ` +
          `(e.g. ${basename(mismatched[0].file)}) — re-verify the release`,
      );
      for (const u of inScope) attributed.add(u);
      continue;
    }

    for (const u of inScope) covered.add(u);
    exemptNote =
      `${ex.frontier_year} is ${ex.publisher}'s own frontier — ${ex.release}, ` +
      `verified ${ex.verified_on}, review by ${ex.review_by}`;
  }

  const unexplained = staleUnits.filter((u) => !covered.has(u) && !attributed.has(u));
  if (unexplained.length) {
    const oldest = unexplained[unexplained.length - 1];
    problems.unshift(
      family.grain === "record"
        ? `stale: ${unexplained.length} of ${m.datedFiles} dated record(s) break the ` +
            `${MAX_OBSERVATION_AGE_DAYS}d rule (oldest ${iso(oldest.newest)}, ${oldest.ageDays}d, ` +
            `${basename(oldest.file)}) with no exemption on file`
        : `stale: newest observation ${iso(newest)} is ${ageDays}d old, over the ` +
            `${MAX_OBSERVATION_AGE_DAYS}d rule, with no exemption on file`,
    );
  }

  if (problems.length === 0) {
    if (!staleUnits.length) return finish("fresh", freshNote(m));
    const scope =
      family.grain === "record"
        ? ` (${staleUnits.length} of ${m.datedFiles} record(s))`
        : ` (whole family; newest observation ${iso(newest)}, ${ageDays}d)`;
    return finish("exempt", exemptNote + scope);
  }

  const worst =
    SEVERITY.find((v) => problems.some((p) => p.startsWith(`${v}:`))) ?? "stale";
  return finish(worst, problems.join(" · "), unexplained);
}

/** The one-line "this is fine" note, phrased for the family's grain. */
function freshNote(m: FamilyMeasurement): string {
  return m.family.grain === "record"
    ? `all ${m.datedFiles} dated record(s) inside the rule; newest ${iso(m.newest!)} (${m.ageDays}d)`
    : `newest observation ${iso(m.newest!)} (${m.ageDays}d)`;
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}
