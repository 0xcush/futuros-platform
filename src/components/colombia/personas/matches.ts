import type { ColombiaDeptCode, MissingPersonCase, Shelter } from "@/types/colombia";

/**
 * The cross-match engine behind «Tablero de cruces».
 *
 * The operational failure after a disaster is not that nobody has the
 * information — it is that the information sits in three systems that never
 * speak: the family's report, the shelter roster, and the hospital admission
 * log. Person Finder (Haiti 2010) worked because it made those three one
 * searchable surface. This module is the same idea reduced to its testable
 * core: derive the institutional rosters, score every open case against every
 * roster record with a rule set that is *data* rather than a black box, and
 * hand a human the ranked list to confirm or dismiss.
 *
 * ## Everything here is synthetic, by construction
 *
 * The roster is DERIVED from the synthetic case fixture — it is not a second
 * data source, and no real shelter or hospital ever reported any of it. That is
 * also why the derivation is deterministic: a demo whose match list reshuffles
 * on every reload cannot be reviewed, and a reviewer who cannot reproduce a
 * score cannot trust one. Same input, same rows, same order, always.
 *
 * ## Why a machine never confirms a match
 *
 * A confirmed match is a family being told where their relative is, or that
 * they died. The score ranks the queue; a person decides. `confirm`/`dismiss`
 * are the only transitions, both reversible, both recorded — never an
 * auto-merge above some threshold.
 */

/* ─── Institutional records ──────────────────────────────────────────────── */

/** Where a roster record came from. Both are institution-held lists a real deployment would ingest. */
export type RosterSource = "albergue" | "hospital";

/**
 * One line of an institutional roster: someone an institution has, described
 * the same way a case describes someone a family is missing.
 *
 * The field set is deliberately identical to the matchable part of
 * {@link MissingPersonCase} — initials, age band, sex, municipality — because
 * that is the whole set a real roster can be expected to carry without becoming
 * a surveillance database. No names, no documents, no photographs.
 */
export interface RosterRecord {
  record_id: string;
  source: RosterSource;
  /** Shelter id for `albergue`, facility label for `hospital`. */
  source_ref: string;
  source_label: string;
  dept_code: ColombiaDeptCode;
  municipality: string;
  /** ISO-8601 admission / intake timestamp. */
  registered_at: string;
  initials: string;
  age_range: string;
  sex: "F" | "M" | "NR";
  synthetic: true;
}

/* ─── The rule set, as data ──────────────────────────────────────────────── */

/** A single scoring rule that fired, kept with the match so the UI can show its work. */
export interface MatchEvidence {
  /** Stable code; the UI resolves `colombia.d.match.rule.<code>` for the label. */
  code: MatchRuleCode;
  points: number;
}

export type MatchRuleCode =
  | "same_municipality"
  | "same_department"
  | "same_initials"
  | "same_age_range"
  | "same_sex"
  | "plausible_timeline";

/**
 * The rules, in the order they are evaluated and displayed.
 *
 * Weights are ordinary numbers on purpose: a reviewer, a Defensa Civil
 * coordinator or an auditor can read this table and predict a score. Anything
 * they cannot predict, they will not act on.
 *
 * Geography is worth the most because it is the hardest coincidence in a
 * five-department event; the timeline rule is worth the least because "admitted
 * after the family reported" is true of most records and only *excludes* the
 * impossible ones.
 */
export const MATCH_RULES: { code: MatchRuleCode; points: number }[] = [
  { code: "same_municipality", points: 35 },
  { code: "same_department", points: 15 },
  { code: "same_initials", points: 25 },
  { code: "same_age_range", points: 20 },
  { code: "same_sex", points: 10 },
  { code: "plausible_timeline", points: 10 },
];

const POINTS = Object.fromEntries(MATCH_RULES.map((r) => [r.code, r.points])) as Record<
  MatchRuleCode,
  number
>;

/**
 * Below this, a pair is coincidence and clutters the queue. Shown on the page.
 *
 * 55 is the smallest score that cannot be reached by geography and timing
 * alone: sharing a municipality with someone who was admitted after the report
 * describes hundreds of people in a disaster of this size and is not a lead.
 * At least one identity signal — initials, age band or sex — has to agree.
 */
export const MATCH_THRESHOLD = 55;

/** At or above this, the pair agrees on geography, initials, age and sex — a lead worth a phone call. */
export const STRONG_MATCH_THRESHOLD = 90;

export interface CaseMatch {
  match_id: string;
  case_id: string;
  record_id: string;
  /** 0-100, the sum of the rules that fired. */
  score: number;
  evidence: MatchEvidence[];
}

/* ─── Roster derivation ──────────────────────────────────────────────────── */

/**
 * Hospitals that would hold an admission log, one per department.
 *
 * Real institution names, used as labels only: no admission in this demo
 * corresponds to any patient any of them ever attended.
 */
const HOSPITALS: Record<ColombiaDeptCode, string> = {
  "27": "E.S.E. Hospital San Francisco de Asís (Quibdó)",
  "66": "Hospital Universitario San Jorge (Pereira)",
  "63": "E.S.E. Hospital San Juan de Dios (Armenia)",
  "17": "E.S.E. Hospital Departamental Santa Sofía (Manizales)",
  "76": "Hospital Universitario del Valle (Cali)",
};

/** Cases with these indices seed a near-certain lead; the rest of the roster is noise around them. */
const STRONG_STRIDE = 9;
/** A second, offset stride seeds partial coincidences so the reviewer has something to reject. */
const DECOY_STRIDE = 7;
const DECOY_OFFSET = 3;

const AGE_BANDS = ["0-12", "13-17", "18-29", "30-44", "45-59", "60+"];
const SEXES: RosterRecord["sex"][] = ["F", "M", "NR"];

/** Shift an ISO timestamp by whole hours, keeping the second-precision Z form. */
function shiftHours(iso: string, hours: number): string {
  return new Date(new Date(iso).getTime() + hours * 3_600_000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Next band up, wrapping — used to make a decoy disagree on exactly one field. */
function nextBand(band: string): string {
  const i = AGE_BANDS.indexOf(band);
  return AGE_BANDS[(i + 1 + AGE_BANDS.length) % AGE_BANDS.length];
}

function nextSex(sex: RosterRecord["sex"]): RosterRecord["sex"] {
  const i = SEXES.indexOf(sex);
  return SEXES[(i + 1) % SEXES.length];
}

/** "J.M." → "R.M.": swap the first initial so a decoy differs on identity but not on geography. */
function shiftInitials(initials: string): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const first = initials.charAt(0).toUpperCase();
  const i = letters.indexOf(first);
  const shifted = letters[(i < 0 ? 0 : i + 5) % letters.length];
  return `${shifted}${initials.slice(1)}`;
}

/**
 * Derive the institutional rosters the board triages against.
 *
 * Two kinds of record are seeded, both anchored to an open case so the board is
 * never empty and never trivially right:
 *
 *  - every 9th open case gets a record that agrees on municipality, initials,
 *    age band and sex — the lead a coordinator should call about;
 *  - every 7th (offset by 3) gets a record that agrees on geography and sex but
 *    not on initials or age — the near-miss a coordinator should dismiss, which
 *    is the half of the workflow demos usually skip.
 *
 * A record lands on a shelter roster when the municipality actually has a
 * shelter in the fixture, and on a hospital admission log otherwise. That is
 * also true of the real problem: the places with no shelter are exactly the
 * places whose people show up somewhere else.
 */
export function buildRoster(cases: MissingPersonCase[], shelters: Shelter[]): RosterRecord[] {
  const sheltersByMunicipality = new Map<string, Shelter>();
  for (const s of shelters) {
    if (!sheltersByMunicipality.has(s.municipality)) sheltersByMunicipality.set(s.municipality, s);
  }

  const open = cases.filter((c) => c.status === "desaparecido");
  const out: RosterRecord[] = [];

  open.forEach((c, i) => {
    const strong = i % STRONG_STRIDE === 0;
    const decoy = i % DECOY_STRIDE === DECOY_OFFSET;
    if (!strong && !decoy) return;

    const shelter = sheltersByMunicipality.get(c.municipality);
    // Alternate the two institutional lists so the board exercises both. A
    // municipality with no shelter can only produce a hospital admission, which
    // is the real asymmetry: where there is nowhere to sleep, people turn up in
    // an emergency room instead.
    const source: RosterSource = shelter && i % 2 === 0 ? "albergue" : "hospital";
    const seq = String(out.length + 1).padStart(3, "0");

    out.push({
      record_id: `${source === "albergue" ? "ROS" : "ADM"}-2026-${seq}`,
      source,
      source_ref: shelter ? shelter.shelter_id : `HOSP-${c.dept_code}`,
      source_label: shelter ? shelter.name : HOSPITALS[c.dept_code],
      dept_code: c.dept_code,
      municipality: c.municipality,
      // Someone reaches an institution after the family reports them missing;
      // the strong lead arrives sooner than the coincidence.
      registered_at: shiftHours(c.reported_at, strong ? 14 : 31),
      initials: strong ? (c.initials ?? "N.N.") : shiftInitials(c.initials ?? "N.N."),
      age_range: strong ? c.age_range : nextBand(c.age_range),
      sex: strong ? c.sex : nextSex(c.sex),
      synthetic: true,
    });
  });

  return out;
}

/* ─── Scoring ────────────────────────────────────────────────────────────── */

function scorePair(c: MissingPersonCase, r: RosterRecord): MatchEvidence[] {
  const evidence: MatchEvidence[] = [];
  if (c.municipality === r.municipality) {
    evidence.push({ code: "same_municipality", points: POINTS.same_municipality });
  } else if (c.dept_code === r.dept_code) {
    evidence.push({ code: "same_department", points: POINTS.same_department });
  }
  if (c.initials && r.initials && c.initials === r.initials) {
    evidence.push({ code: "same_initials", points: POINTS.same_initials });
  }
  if (c.age_range === r.age_range) {
    evidence.push({ code: "same_age_range", points: POINTS.same_age_range });
  }
  if (c.sex === r.sex) {
    evidence.push({ code: "same_sex", points: POINTS.same_sex });
  }
  if (Date.parse(r.registered_at) >= Date.parse(c.reported_at)) {
    evidence.push({ code: "plausible_timeline", points: POINTS.plausible_timeline });
  }
  return evidence;
}

/**
 * Score every open case against every roster record and keep what clears
 * {@link MATCH_THRESHOLD}.
 *
 * Sorted by score, then by case id, then by record id: two equal scores must
 * not swap places between reloads, or the reviewer loses their position in the
 * queue every time the data refetches.
 */
export function buildMatches(cases: MissingPersonCase[], roster: RosterRecord[]): CaseMatch[] {
  const open = cases.filter((c) => c.status === "desaparecido");
  const out: CaseMatch[] = [];
  for (const c of open) {
    for (const r of roster) {
      const evidence = scorePair(c, r);
      const score = evidence.reduce((sum, e) => sum + e.points, 0);
      if (score < MATCH_THRESHOLD) continue;
      out.push({ match_id: `${c.case_id}::${r.record_id}`, case_id: c.case_id, record_id: r.record_id, score, evidence });
    }
  }
  return out.sort(
    (a, b) =>
      b.score - a.score ||
      a.case_id.localeCompare(b.case_id) ||
      a.record_id.localeCompare(b.record_id),
  );
}

/** Roster + scoring in one call — what the board mounts on. */
export function crossMatch(
  cases: MissingPersonCase[],
  shelters: Shelter[],
): { roster: RosterRecord[]; matches: CaseMatch[] } {
  const roster = buildRoster(cases, shelters);
  return { roster, matches: buildMatches(cases, roster) };
}
