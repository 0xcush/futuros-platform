// Asset-graph tool: recommend_action — the cross-asset reasoning that is unique
// to Futuros and cannot be copied by a generic BI chat. Given a country + pillar,
// it walks the corpus's OWN graph deterministically:
//
//   weakness (country × pillar)
//     → the most-fitting bankable PILOT          (pilots/_index.json + detail)
//     → who FUNDS it: sources + instruments       (pilot.financing + financing-instruments/_index.json)
//     → who DECIDES it: ranked decision-makers     (personas/_index.json + shadows/_index.json)
//        each with the persona's own tailored ask  (personas/<id>.json → tailored_ask)
//
// Every hop is a join over governed corpus assets — no LLM, no invention. The
// chat already answers "how is country X on pillar Y?"; this answers the question
// a head of state actually asks next — "so what do we DO, who pays, and who do I
// call?" — with a bankable, sourced chain instead of generic advice.
//
// Self-contained, mirrors tools-semantic.ts: type-only ToolOutcome import (no
// runtime cycle); wired into tools.ts CHAT_TOOLS + executeTool + describeToolCall.

import type Anthropic from "@anthropic-ai/sdk";
import type { DataSource } from "./data.js";
import type { ChatCitation, ChatLang } from "./types.js";
import type { ToolOutcome } from "./tools.js"; // type-only → erased, no cycle
import { instrumentEligibleFor } from "./instrument-eligibility.js";
import { resolvePilotCitations } from "./pilot-citations.js";
import { screenPolicy } from "./policy-screen.js";

const SLUG_RE = /^[a-z0-9-]{2,40}$/;
const ISO_RE = /^[A-Z]{3}$/;

/* ── corpus shapes (only the fields used) ─────────────────────────────────── */

interface PilotIndex {
  slug: string;
  name_es: string; name_en?: string; name_pt?: string;
  pitch_es?: string; pitch_en?: string; pitch_pt?: string;
  parameter_primary: string; parameter_tags?: string[];
  country_primary_iso3: string; country_alternates_iso3?: string[];
  maturity?: string; capital_tier?: string; readiness?: string;
  capex_base_usd?: number; impact_unit?: string; impact_base?: number;
}
interface PilotFinancing { from: string; to: string; value: number; kind: string }
interface PilotEmbeddedDM { name: string; role?: string; institution?: string; country_iso3?: string; layer?: number; status?: string; persona_id?: string }
interface PilotDetail {
  economics?: { capex_base_usd?: number; opex_base_usd_yr?: number; revenue_or_savings_usd_yr?: number; impact_unit?: string; impact_base?: number };
  financing?: PilotFinancing[];
  financing_instruments?: string[];
  decision_makers?: PilotEmbeddedDM[];
  citations?: ChatCitation[];
}
interface Instrument {
  slug: string; name_es: string; name_en?: string; issuer?: string; type?: string;
  agency_tier?: string; ticket_range_label?: string; countries_eligible?: string; application_url?: string; sectors?: string[];
  // Present on all 64 index records, and the only quantitative fields the
  // catalog holds about an instrument's size. There is NO rate, spread, tenor,
  // grace or rating field anywhere in financing-instruments/** — see
  // matchInstrumentsByTicket.
  ticket_min_usd?: number; ticket_max_usd?: number;
  eligibility_es?: string;
  // Partial coverage (index counts out of 64): reimbursable 57, status 14,
  // counterpart_pct 11, disbursement_lag_months 14, trl_* 14.
  reimbursable?: boolean; status?: string; counterpart_pct?: number;
  disbursement_lag_months?: number; trl_min?: number; trl_max?: number;
}
interface PersonaIndex {
  id: string; name: string; iso3: string; layer?: number; role?: string; title?: string; agency?: string;
  committee?: string[]; parameter_affinity?: string[]; draft?: boolean;
  // Vintage + turnover fields the index already carries and no consumer read:
  // `former` on 47 of 1346 entries (always true), `role_since` on 1310,
  // `last_event_date` on 1321.
  former?: boolean; role_since?: string; last_event_date?: string;
}
interface ShadowIndex { slug: string; readiness?: number; relationship_status?: string; mandate_days_left?: number | null; top_blocker?: string }
interface PersonaDetail {
  tailored_ask?: { default?: string } & Record<string, string>;
  positions?: Array<{ parameter?: string; sentiment?: string; date?: string }>;
  /** Present on 1346 of 1346 detail files — the profile's own verification date,
   *  and therefore the only as-of stamp the corpus actually holds today. */
  last_updated?: string;
  former?: boolean;
  role_since?: string;
}
interface ElectionEntry { id?: string; iso3?: string; date?: string; level?: string; status?: string; title?: string }

/* ── ranking helpers (deterministic) ──────────────────────────────────────── */

const MATURITY_RANK: Record<string, number> = { scaling: 3, mvp: 2, concept: 1 };
// Corpus relationship_status enum: warm-intro-available, unknown, cold, hostile.
const REL_RANK: Record<string, number> = { "warm-intro-available": 2, warm: 2, engaged: 2, champion: 2, introduced: 1, unknown: 0, cold: 0, skeptical: -1, hostile: -2 };
const BROAD_ELIGIBILITY = /all-?lac|^lac$|desarrollo|developing|emergent|client|miembro|cliente|gcf|gef|unfccc|parte/i;

/* ── ticket fit ───────────────────────────────────────────────────────────── */

/** Windows that are shut. `status` is present on only 14 of 64 records, so an
 *  absent status means "not stated", never "closed". */
const CLOSED_STATUS = new Set(["closed", "suspended"]);

/** How many of each bucket to return. A US$4.8M capex has 26 strictly-containing
 *  instruments in the catalog; returning all of them buries the answer. */
const FIT_LIMIT = 6;
const EDGE_LIMIT = 3;

export interface TicketFitResult {
  capex_usd: number;
  fits_ticket: Array<Record<string, unknown>>;
  below_minimum: Array<Record<string, unknown>>;
  above_maximum: Array<Record<string, unknown>>;
  candidates_considered: number;
  /** Present ONLY when a display cap above actually cut a bucket. */
  buckets_truncated?: Record<string, { shown: number; matched: number }>;
  shortlist_note?: string;
  note: string;
}

/** Disclose the display caps when they bite — the allocator half of the same
 *  rule `countries_without_data` enforces for compute: a partial result must
 *  never read as the complete one.
 *
 *  `candidates_considered` cannot carry this. It counts every eligible
 *  instrument across all three buckets, so a reader seeing six fits and
 *  fourteen considered has no way to tell whether seven fit or six did — and
 *  on the real portfolio the caps are not an edge case: replaying all 68 pilots
 *  against financing-instruments/_index.json, 56 (82%) cut at least one bucket
 *  (32 cut `fits_ticket`, peaking at 17 matches for 6 slots; 40 cut
 *  `above_maximum`). Without this field the shortlist reads as the whole set of
 *  windows that can write the cheque, which is the one claim an allocator would
 *  act on.
 *
 *  Returns {} when nothing was cut, so the common case stays quiet. */
function truncationNote(
  buckets: Array<{ key: string; shown: number; matched: number }>,
): Record<string, unknown> {
  const cut = buckets.filter((b) => b.matched > b.shown);
  if (!cut.length) return {};
  return {
    buckets_truncated: Object.fromEntries(cut.map((b) => [b.key, { shown: b.shown, matched: b.matched }])),
    shortlist_note:
      "the listed instruments are a SHORTLIST, not the full set: more eligible instruments matched than are shown (see buckets_truncated). Never present the named windows as the only ones that can finance this, and never count them ('there are six options'); say the catalog holds more. Ordering is deterministic and keeps the closest fits — fits_ticket by narrowest ticket range, below_minimum by lowest floor, above_maximum by highest ceiling — so what is omitted is a wider or further window, never a better fit.",
  };
}

/**
 * Which instruments in the catalog can write a cheque this size.
 *
 * The single most valuable computation the corpus can do for a bankability
 * question, and it was never wired: 64 instruments carry real `ticket_min_usd` /
 * `ticket_max_usd` bounds, and the answer layer surfaced none of them. The
 * bake-off lost the question on exactly the observation this makes mechanical —
 * that a US$5M pilot sits BELOW the direct-lending floor of the big sovereign
 * windows (idb-investment-loan starts at US$5M) and therefore belongs in
 * lab/TC/grant territory.
 *
 * Three buckets, because "no instrument fits" is not the same finding as "the
 * pilot is too small for this window":
 *
 *  - `fits_ticket`   — ticket_min <= capex <= ticket_max
 *  - `below_minimum` — capex < ticket_min: carries `shortfall_usd`, so the answer
 *    can say the pilot must be bundled to reach the floor rather than implying
 *    the window is unavailable
 *  - `above_maximum` — capex > ticket_max: needs syndication across instruments
 *
 * What it deliberately does NOT return: a rate, a spread, a tenor, a grace
 * period, a concessionality grade or a credit rating. None of those exist in
 * financing-instruments/** — verified by a key census across all 64 files — and
 * inventing a field for them would be the same defect with a JSON wrapper. The
 * honest concessionality signals are `type` (a catalog bucket), `reimbursable`
 * and `counterpart_pct`, and the note says so.
 */
export function matchInstrumentsByTicket(
  instruments: Instrument[],
  capexUsd: number,
  pillar: string,
  iso3: string,
  lang: ChatLang,
): TicketFitResult {
  const eligible = instruments.filter(
    (i) =>
      Array.isArray(i.sectors) &&
      i.sectors.includes(pillar) &&
      !CLOSED_STATUS.has(String(i.status ?? "").toLowerCase()) &&
      (!iso3 || instrumentEligibleFor(i, iso3)),
  );

  const row = (i: Instrument, extra?: Record<string, unknown>) => ({
    slug: i.slug,
    name: pickName({ name_es: i.name_es, name_en: i.name_en }, lang),
    issuer: i.issuer,
    type: i.type,
    agency_tier: i.agency_tier,
    ticket: i.ticket_range_label,
    ticket_min_usd: i.ticket_min_usd,
    ticket_max_usd: i.ticket_max_usd,
    eligibility: i.countries_eligible,
    ...(i.reimbursable != null ? { reimbursable: i.reimbursable } : {}),
    ...(i.status ? { window_status: i.status } : {}),
    ...(i.counterpart_pct != null ? { counterpart_pct: i.counterpart_pct } : {}),
    ...(i.disbursement_lag_months != null ? { disbursement_lag_months: i.disbursement_lag_months } : {}),
    ...(i.trl_min != null ? { trl_min: i.trl_min } : {}),
    ...(i.trl_max != null ? { trl_max: i.trl_max } : {}),
    apply: i.application_url,
    ...extra,
  });

  // Tightest window first: a 0.5-10M instrument is a better fit for a 4.8M
  // pilot than a 2M-500M one, and range width is a rule a reader can check.
  const width = (i: Instrument) => (i.ticket_max_usd ?? 0) - (i.ticket_min_usd ?? 0);
  const bySlug = (a: Instrument, b: Instrument) => a.slug.localeCompare(b.slug);

  // Match first, cap second: the pre-cap counts are what truncationNote needs,
  // and they cannot be recovered from the capped arrays.
  const fitsMatched = eligible
    .filter((i) => typeof i.ticket_min_usd === "number" && typeof i.ticket_max_usd === "number" && capexUsd >= i.ticket_min_usd && capexUsd <= i.ticket_max_usd)
    .sort((a, b) => width(a) - width(b) || bySlug(a, b));
  const fits = fitsMatched.slice(0, FIT_LIMIT).map((i) => row(i));

  const belowMatched = eligible
    .filter((i) => typeof i.ticket_min_usd === "number" && capexUsd < i.ticket_min_usd)
    .sort((a, b) => (a.ticket_min_usd ?? 0) - (b.ticket_min_usd ?? 0) || bySlug(a, b));
  const below = belowMatched
    .slice(0, EDGE_LIMIT)
    .map((i) => row(i, { shortfall_usd: (i.ticket_min_usd ?? 0) - capexUsd }));

  const aboveMatched = eligible
    .filter((i) => typeof i.ticket_max_usd === "number" && capexUsd > i.ticket_max_usd)
    .sort((a, b) => (b.ticket_max_usd ?? 0) - (a.ticket_max_usd ?? 0) || bySlug(a, b));
  const above = aboveMatched
    .slice(0, EDGE_LIMIT)
    .map((i) => row(i, { excess_usd: capexUsd - (i.ticket_max_usd ?? 0) }));

  return {
    capex_usd: capexUsd,
    fits_ticket: fits,
    below_minimum: below,
    above_maximum: above,
    candidates_considered: eligible.length,
    ...truncationNote([
      { key: "fits_ticket", shown: fits.length, matched: fitsMatched.length },
      { key: "below_minimum", shown: below.length, matched: belowMatched.length },
      { key: "above_maximum", shown: above.length, matched: aboveMatched.length },
    ]),
    note: fits.length
      ? "Ticket ranges are what the ISSUER can lend, never what was committed to this pilot. The catalog carries NO rate, tenor, grace period, concessionality grade or credit rating: never state one. `type` is a catalog bucket, not a verified concessionality grade; the honest signals are type, reimbursable and counterpart_pct. Point the user at `apply`."
      : below.length
        ? "No instrument's ticket range contains this capex: every eligible window's floor is ABOVE it, so the pilot has to be bundled into a larger operation or financed from a lab/TC/grant line. Say that plainly, with the shortfall. Never invent a rate, tenor or concessionality grade."
        : "No eligible instrument in the catalog matches this capex for this sector and country. Say so plainly rather than naming an instrument that does not fit, and never invent terms.",
  };
}

/* ── pilot helpers ────────────────────────────────────────────────────────── */

/** Real citations for the pilot this recommendation landed on. Re-reads the
 *  detail file (already warm in the DataSource cache) so the resolver sees the
 *  whole record — `slug`, `archetype`, `source_urls`, `field_status`, `dates` —
 *  rather than the narrow PilotDetail slice this module types. */
async function resolvePilotCitationsFor(
  data: DataSource,
  slug: string,
): Promise<{ citations: ChatCitation[]; citation_ids: string[] }> {
  const full = await data.readJson<Record<string, unknown>>(`pilots/${slug}.json`);
  if (!full) return { citations: [], citation_ids: [] };
  return resolvePilotCitations(data, full);
}

/** Pilot-embedded contacts, with the unverifiable names removed.
 *
 *  Only 155 of the 336 embedded rows carry a `persona_id`, and even a present id
 *  has to RESOLVE in the directory before the name is trustworthy. Where it does
 *  not, the office survives and the person does not: a cargo cannot be
 *  fabricated, a name can. */
async function verifiedEmbeddedDMs(
  data: DataSource,
  rows: PilotEmbeddedDM[],
): Promise<Array<Record<string, unknown>>> {
  const idx = await data.readJson<{ entries: PersonaIndex[] }>("personas/_index.json");
  const byId = new Map((idx?.entries ?? []).map((p) => [p.id, p]));
  return rows.slice(0, 3).map((d) => {
    const pid = (d as { persona_id?: string }).persona_id;
    const known = pid ? byId.get(pid) : undefined;
    // A directory hit that is an ex-holder is worse than no name at all.
    const usable = known && known.former !== true;
    return {
      office: d.role ?? null,
      institution: d.institution ?? null,
      layer: d.layer,
      name: usable ? known.name : null,
      ...(usable ? { id: known.id } : { unverified: true }),
      // The relationship vocabulary (cold/warm/engaged) is the same as the
      // sourced shadows', but these rows have no source behind them, so it is
      // labelled rather than presented as measured.
      relationship_status_unsourced: d.status ?? null,
      tailored_ask: null,
      source: "pilot",
      note: usable
        ? undefined
        : "This contact is not resolvable in the Futuros persona directory. Name the OFFICE, never this person.",
    };
  });
}

/* ── persona currency + turnover ──────────────────────────────────────────── */

// How stale is too stale. There is NO `verified_as_of` field anywhere under
// public/data/personas/ (grep returns zero files), so the stamp is derived from
// `last_updated`, which IS present on 1346 of 1346 detail files and which
// rankDecisionMakers already loads — zero extra I/O, no re-bake of 1,346
// records. Corpus distribution as of 2026-08-17, so the thresholds are
// auditable rather than arbitrary: 44 records within 30 days, 447 at 31-60, 853
// at 61-90, 2 beyond. The median profile is ~66 days old, which is why "recent"
// has to mean 30 days and not 90: at 90 days almost the whole directory would
// pass as current, and the failures being fixed here were 66-day-old records.
const RECENT_DAYS = 30;
const AGING_DAYS = 90;

export interface PersonaCurrency {
  verified_as_of: string | null;
  verified_days_ago: number | null;
  currency: "recent" | "aging" | "unverified";
}

/** Derive the as-of stamp from the profile's own `last_updated`. */
export function currency(lastUpdated: string | undefined, now: Date = new Date()): PersonaCurrency {
  const raw = (lastUpdated ?? "").trim();
  const t = raw ? Date.parse(raw) : NaN;
  if (!Number.isFinite(t)) return { verified_as_of: null, verified_days_ago: null, currency: "unverified" };
  const days = Math.max(0, Math.floor((now.getTime() - t) / 86_400_000));
  return {
    verified_as_of: raw.slice(0, 10),
    verified_days_ago: days,
    currency: days <= RECENT_DAYS ? "recent" : days <= AGING_DAYS ? "aging" : "unverified",
  };
}

/** Persona `role` → the election `level` that can replace them. Deliberately
 *  narrow: the naive "any completed election after role_since" join flags 954 of
 *  the 1310 personas that carry a role_since — 73% of the directory, including
 *  124 business people, 94 activists and 82 academics — which is noise, not a
 *  signal. Narrowed to office↔level it flags 121 of 615 electoral-office
 *  personas, which is readable. */
const ROLE_TO_LEVEL: Array<[RegExp, string]> = [
  [/^(?:presidente|vicepresidente|ministro|ministra|secretario|secretaria)/i, "national-presidential"],
  [/^(?:legislador|legisladora|senador|senadora|diputado|diputada)/i, "national-legislative"],
  [/^gobernador/i, "subnational-governor"],
  [/^alcalde/i, "subnational-mayoral"],
];

/** Per-country election entries, or [] when the dataset is absent. */
async function loadElections(data: DataSource, iso3: string): Promise<ElectionEntry[]> {
  const file = await data.readJson<{ entries?: ElectionEntry[] }>("elections/_index.json");
  return (file?.entries ?? []).filter((e) => e && String(e.iso3 ?? "").toUpperCase() === iso3.toUpperCase());
}

/**
 * Has an election that could have replaced this person already happened since
 * they took the job?
 *
 * A SECOND-ORDER signal, and honest about being one: it is not the load-bearing
 * fix (that is the `former` filter plus the currency stamp), and it provably
 * catches neither of the two reported ministry failures — Ecuador's only
 * completed national event in the window was a constitutional referendum, and
 * Brazil's national vote is still `scheduled`. It fires where it can, and stays
 * quiet rather than guessing.
 */
export function turnoverRisk(
  role: string | undefined,
  roleSince: string | null,
  elections: ElectionEntry[],
  now: Date = new Date(),
): { turnover_risk: { election_date: string; level: string } } | null {
  if (!role || !roleSince) return null;
  const since = Date.parse(roleSince);
  if (!Number.isFinite(since)) return null;
  const level = ROLE_TO_LEVEL.find(([re]) => re.test(role))?.[1];
  if (!level) return null;

  let hit: ElectionEntry | null = null;
  for (const e of elections) {
    if (String(e.status) !== "completed" || e.level !== level) continue;
    const d = Date.parse(String(e.date ?? ""));
    if (!Number.isFinite(d) || d <= since || d > now.getTime()) continue;
    if (!hit || d > Date.parse(String(hit.date))) hit = e;
  }
  return hit ? { turnover_risk: { election_date: String(hit.date).slice(0, 10), level } } : null;
}

/** The name in the user's language when the index carries it, Spanish
 *  otherwise. Exported so tools.ts (find_pilots) picks identically. */
export function pickName(p: { name_es: string; name_en?: string; name_pt?: string }, lang: ChatLang): string {
  if (lang === "en" && p.name_en) return p.name_en;
  if (lang === "pt" && p.name_pt) return p.name_pt;
  return p.name_es;
}

function deaccent(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** ONE trilingual haystack for pilot text, shared by find_pilots (tools.ts)
 *  and the problem-fit scoring/gap report below. The pilot index carries
 *  name/pitch in es/en/pt; ranking against fewer languages than the gap report
 *  probes is how one recommend_action payload carried problem_match:true AND
 *  problem_unmatched_terms for the same Portuguese term — and how a PT query
 *  ("combater o desmatamento") made find_pilots claim the portfolio had no
 *  such pilot while the deforestation radar's name_pt covers it exactly. */
export function pilotNameHay(p: { name_es: string; name_en?: string; name_pt?: string }): string {
  return deaccent(`${p.name_es} ${p.name_en ?? ""} ${p.name_pt ?? ""}`);
}
export function pilotBodyHay(p: { pitch_es?: string; pitch_en?: string; pitch_pt?: string; parameter_tags?: string[] }): string {
  return deaccent(`${p.pitch_es ?? ""} ${p.pitch_en ?? ""} ${p.pitch_pt ?? ""} ${(p.parameter_tags ?? []).join(" ")}`);
}

/** The pitch in the user's language, mirroring pickName: pt/en when the index
 *  carries it, Spanish otherwise. */
export function pickPitch(p: { pitch_es?: string; pitch_en?: string; pitch_pt?: string }, lang: ChatLang): string | undefined {
  if (lang === "en" && p.pitch_en) return p.pitch_en;
  if (lang === "pt" && p.pitch_pt) return p.pitch_pt;
  return p.pitch_es;
}

/** Content tokens of the user's stated problem: accent-folded, ≥4 chars, capped.
 *  Mirrors tools.ts focusTokens (same folding, same floor) so the ranking the
 *  model sees from find_pilots and from recommend_action agrees. */
export function problemTokens(problem: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of deaccent(problem).split(/[^a-z0-9]+/)) {
    if (t.length < 4 || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length >= 12) break;
  }
  return out;
}

/** How well a pilot answers the problem the USER stated, in their own words.
 *  Weighted above every structural signal below (name match 0.9 vs the 0.6 a
 *  primary-pillar match earns) because the pillar is a bucket and the problem is
 *  the question: keying selection on (country, pillar) alone is what offered a
 *  Mexican technology minister an indigenous-language tutor when he asked about
 *  datacentres, chips and firm power (ACT-25). Zero when no problem was passed,
 *  so the ranking is unchanged for callers that have none. */
function scoreProblemFit(p: PilotIndex, toks: string[]): number {
  if (!toks.length) return 0;
  const name = pilotNameHay(p);
  const body = pilotBodyHay(p);
  const nameWords = name.split(/[^a-z0-9]+/).filter(Boolean);
  let s = 0;
  for (const t of toks) {
    if (nameWords.includes(t)) s += 0.9;
    else if (name.includes(t)) s += 0.6;
    else if (body.includes(t)) s += 0.3;
    else if (t.length >= 6 && nameWords.some((w) => w.startsWith(t.slice(0, 5)))) s += 0.3;
  }
  return s;
}

/** The honest half of problem matching: which of the user's own terms NO
 *  candidate in this country x pillar mentions at all. A pilot that scores well
 *  purely on a generic word ("datos") while "chips" and "energía" match nothing
 *  is not a fit, and the prompt requires naming that gap rather than dressing up
 *  the least-wrong design. Exported for the tests. */
export function problemFitBlock(
  candidates: PilotIndex[],
  toks: string[],
  bestFit: number,
): Record<string, unknown> {
  const unmatched = toks.filter((t) => {
    const probe = t.length >= 6 ? t.slice(0, 5) : t;
    return !candidates.some((p) => `${pilotNameHay(p)} ${pilotBodyHay(p)}`.includes(probe));
  });
  if (bestFit <= 0) {
    return {
      problem_match: false,
      problem_match_note:
        "No pilot in this country x pillar matches the stated problem; the pilot below is the pillar's best-fitting design in general. Say plainly that the portfolio has no pilot aimed at this specific problem, and name that gap, instead of presenting this one as a fit.",
    };
  }
  return {
    problem_match: true,
    ...(unmatched.length
      ? {
          problem_unmatched_terms: unmatched,
          problem_match_note: `Partial fit: no pilot in this country x pillar covers ${unmatched.join(", ")}. Name that gap in the closing rather than presenting the pilot below as a complete answer to the problem.`,
        }
      : {}),
  };
}

/** Score a candidate pilot for a (country, pillar, problem). Pure, reproducible. */
function scorePilot(p: PilotIndex, country: string, pillar: string, problemToks: string[] = []): number {
  let s = 0;
  if (p.parameter_primary === pillar) s += 0.6;
  else if ((p.parameter_tags ?? []).includes(pillar)) s += 0.3;
  if (p.country_primary_iso3 === country) s += 0.1; // primary country beats an alternate
  s += (MATURITY_RANK[p.maturity ?? ""] ?? 0) * 0.05; // tiebreak toward readier pilots
  s += scoreProblemFit(p, problemToks); // the user's problem outranks the bucket
  return s;
}
/** Keywords that identify the pillar in an official's title/agency, e.g.
 *  "salud" → [salud]; "medio-ambiente-clima" → [medio, ambiente, clima]. */
function pillarKeywords(pillar: string): string[] {
  return pillar.split("-").filter((w) => w.length >= 4);
}
// Executive owners (who actually run a pilot) edge out other officials on a tie.
const EXEC_ROLE = /minist|secretar|director|presiden|gobern|alcald/i;

/** Score a decision-maker. Lower layer number = closer to the decision; an
 *  official whose very office is THIS pillar (e.g. a health minister for salud)
 *  and an executive owner break ties ahead of a generic same-layer legislator. */
function scorePersona(p: PersonaIndex, sh: ShadowIndex | undefined, pillarWords: string[]): number {
  let s = 0;
  s += (4 - (p.layer ?? 3)); // layer 1 → 3, layer 2 → 2, layer 3 → 1
  if (!p.draft) s += 1.5; // a real named official beats a placeholder slot
  s += (REL_RANK[sh?.relationship_status ?? "cold"] ?? 0) * 0.5;
  s += (sh?.readiness ?? 0) / 100; // 0..1 nudge
  // Office-owns-the-pillar: the minister/committee whose remit IS this pillar.
  const office = deaccent([p.role, p.title, p.agency, ...(p.committee ?? [])].filter(Boolean).join(" "));
  if (pillarWords.some((w) => office.includes(w))) s += 0.4;
  // Executive owner edges out a same-layer legislator — test the canonical `role`
  // enum only (a committee chair's title also says "presidenta", which isn't one).
  if (EXEC_ROLE.test(p.role ?? "")) s += 0.2;
  return s;
}

/* ── tool schema ──────────────────────────────────────────────────────────── */

export const ACTION_TOOLS: Anthropic.Tool[] = [
  {
    name: "recommend_action",
    description:
      "Given a COUNTRY (ISO3), a PILLAR (slug, e.g. salud, seguridad, educacion) and ideally the user's PROBLEM in their own words, return the bankable action chain Futuros uniquely holds: the best-fitting pilot for that problem, HOW it gets funded (financing sources + matched instruments with ticket sizes), and WHO decides it (top ranked decision-makers, each with their own tailored ask). ALWAYS pass `problem` when the user has stated one: it is what makes the recommendation answer their problem instead of the pillar average. Use this whenever the user asks what should be DONE about a weakness, who would FUND it, who to TALK TO, or how to move from a diagnosis to a plan — it chains pilot → financing → decision-makers deterministically over the corpus's own graph. This is Futuros' un-copyable cross-asset reasoning; a generic data chat cannot produce it. Pair it with get_parameter_data when you first need to identify the weak pillar.",
    input_schema: {
      type: "object",
      properties: {
        country: { type: "string", description: "ISO3 country code, e.g. PRY, BRA, COL." },
        pillar: { type: "string", description: "Pillar slug, e.g. salud, seguridad, educacion, infraestructura." },
        problem: {
          type: "string",
          description:
            "What the user is actually trying to solve, in their own words (e.g. 'centros de datos, chips y energía firme'). Ranks candidate pilots by fit to this, above pillar membership.",
        },
      },
      required: ["country", "pillar"],
      additionalProperties: false,
    },
  },
];

const ACTION_NAMES = new Set(ACTION_TOOLS.map((t) => t.name));
export function isActionTool(name: string): boolean {
  return ACTION_NAMES.has(name);
}

/* ── execution ────────────────────────────────────────────────────────────── */

export async function executeActionTool(
  name: string,
  input: unknown,
  data: DataSource,
  lang: ChatLang,
): Promise<ToolOutcome> {
  if (name !== "recommend_action")
    return { result: { error: `unknown action tool: ${name}` }, citations: [], isError: true };
  const args = (input ?? {}) as Record<string, unknown>;
  const country = String(args.country ?? "").toUpperCase();
  const pillar = String(args.pillar ?? "");
  const problem = typeof args.problem === "string" ? args.problem.trim().slice(0, 300) : "";
  if (!ISO_RE.test(country)) return { result: { error: `invalid ISO3 country code: ${country || "(none)"}` }, citations: [], isError: true };
  if (!SLUG_RE.test(pillar)) return { result: { error: `invalid pillar slug: ${pillar || "(none)"}` }, citations: [], isError: true };

  const pilots = await data.readJson<PilotIndex[]>("pilots/_index.json");
  if (!pilots) return { result: { error: "pilot index unavailable" }, citations: [], isError: true };

  // 1 — the most-fitting pilot for this country × pillar × the user's problem.
  const problemToks = problem ? problemTokens(problem) : [];
  const matched = pilots
    .filter(
      (p) =>
        (p.country_primary_iso3 === country || (p.country_alternates_iso3 ?? []).includes(country)) &&
        (p.parameter_primary === pillar || (p.parameter_tags ?? []).includes(pillar)),
    )
    .map((p) => ({ p, score: scorePilot(p, country, pillar, problemToks), fit: scoreProblemFit(p, problemToks) }))
    .sort((a, b) => b.score - a.score || a.p.slug.localeCompare(b.p.slug));

  if (!matched.length) {
    return {
      result: {
        country, pillar,
        pilot: null,
        note: `Futuros has no designed pilot for ${country} × ${pillar} yet. Say so plainly — and that this is a gap worth a new pilot — rather than inventing one. Other pillars for ${country} may have pilots; offer to look.`,
        policy_screen: problem ? screenPolicy(problem) : null,
      },
      citations: [],
    };
  }

  const best = matched[0].p;
  const detail = (await data.readJson<PilotDetail>(`pilots/${best.slug}.json`)) ?? {};
  const econ = detail.economics ?? {};
  const policy_screen = screenPolicy(
    [problem, best.name_es ?? "", best.pitch_es ?? "", pillar].filter(Boolean).join(". "),
  );

  // 2 — financing: the pilot's own funding sources + its matched instruments.
  const sources = (detail.financing ?? [])
    .filter((f) => f.kind === "source")
    .map((f) => ({ from: f.from, share_pct: f.value }));

  const fiIndex = (await data.readJson<Instrument[]>("financing-instruments/_index.json")) ?? [];
  let instruments: Array<Record<string, unknown>> = [];
  const instrSlugs = (detail.financing_instruments ?? []).filter((s) => typeof s === "string");
  if (instrSlugs.length) {
    const byslug = new Map(fiIndex.map((i) => [i.slug, i]));
    instruments = instrSlugs
      .map((s) => byslug.get(s))
      .filter((i): i is Instrument => !!i)
      .map((i) => ({
        slug: i.slug,
        name: pickName({ name_es: i.name_es, name_en: i.name_en }, lang),
        issuer: i.issuer,
        type: i.type,
        ticket: i.ticket_range_label,
        agency_tier: i.agency_tier,
        eligibility: i.countries_eligible,
        region_wide: BROAD_ELIGIBILITY.test(i.countries_eligible ?? ""),
        apply: i.application_url,
      }));
  }

  // The slug join above covers 8 of 67 pilots, and even for those it resolves
  // NOTHING: all 27 `financing_instruments` values in the corpus are free-text
  // Spanish labels ("Préstamo concesional CAF"), not catalog slugs. So the money
  // half of this chain has always come back empty — which is how a financing
  // question could report `financing: absent` while the corpus held 64
  // instruments with real ticket bounds. Compute the fit from the capex instead.
  const capexForFit = econ.capex_base_usd ?? best.capex_base_usd ?? null;
  const financingFit =
    typeof capexForFit === "number" && fiIndex.length
      ? matchInstrumentsByTicket(fiIndex, capexForFit, pillar, country, lang)
      : null;

  // 3 — decision-makers: real named officials for this country × pillar, ranked,
  // each with their OWN tailored ask. Falls back to the pilot's embedded contacts.
  const decisionMakers = await rankDecisionMakers(data, country, pillar, lang);
  // The pilot-embedded contact list is UNSOURCED: of its 336 rows corpus-wide,
  // only 155 carry a `persona_id`, and 172 of the 297 distinct names appear
  // nowhere in the 1,346-person directory. One Bolivian pilot names a "sponsor
  // político y titular de la cartera de agua" who does not exist in the
  // directory at all. So a name here is emitted ONLY when its persona_id
  // resolves; otherwise the row degrades to the OFFICE, which is the part the
  // corpus can stand behind. An unverifiable personal name with a warm/cold
  // relationship status attached is the worst row this tool can produce.
  const fallbackDMs =
    decisionMakers.length === 0 ? await verifiedEmbeddedDMs(data, detail.decision_makers ?? []) : [];

  const { citations, citation_ids } = await resolvePilotCitationsFor(data, best.slug);

  return {
    result: {
      country,
      pillar,
      ...(problem ? { problem } : {}),
      // Honest fit signal: with a stated problem, `problem_match` says whether
      // the best candidate actually attacks it or merely shares the pillar. The
      // prompt requires naming the mismatch rather than recommending anyway.
      ...(problemToks.length ? problemFitBlock(matched.map((m) => m.p), problemToks, matched[0].fit) : {}),
      pilot: {
        slug: best.slug,
        name: pickName(best, lang),
        pitch: pickPitch(best, lang),
        maturity: best.maturity,
        capital_tier: best.capital_tier,
        readiness: best.readiness,
        capex_usd: econ.capex_base_usd ?? best.capex_base_usd ?? null,
        opex_usd_yr: econ.opex_base_usd_yr ?? null,
        annual_benefit_usd: econ.revenue_or_savings_usd_yr ?? null,
        impact: best.impact_base != null ? `${best.impact_base} ${best.impact_unit ?? ""}`.trim() : null,
      },
      alternatives: matched.slice(1, 4).map((m) => ({ slug: m.p.slug, name: pickName(m.p, lang) })),
      financing: { sources, instruments, ...(financingFit ? { fit: financingFit } : {}) },
      decision_makers: decisionMakers.length ? decisionMakers : fallbackDMs,
      policy_screen,
      ...(citation_ids.length ? { citation_ids } : {}),
      note:
        "Deterministic chain over the Futuros corpus: weakest pillar → best-fit bankable pilot → its financing sources & instruments → ranked decision-makers with each person's tailored ask. Capex/opex are design estimates ([ASSUMPTION] basis) unless the pilot is field-validated; cite the pilot's citation_ids for its figures. The tailored asks are drafted, not commitments. The `financing.sources` shares are the pilot's DESIGNED capital split, not arranged or committed co-financing, and `financing.fit` ticket ranges are what an issuer CAN lend, never what was approved here: the catalog carries no rate, tenor, grace or rating, so never state financing terms. Each decision-maker carries `verified_as_of` and `currency`: when `currency` is not `recent`, name the CARGO and institution rather than asserting the person still holds the office, and never attach a readiness or sentiment score to them.",
    },
    citations,
  };
}

async function rankDecisionMakers(data: DataSource, country: string, pillar: string, _lang: ChatLang) {
  const personasFile = await data.readJson<{ entries: PersonaIndex[] }>("personas/_index.json");
  const shadowsFile = await data.readJson<{ entries: ShadowIndex[] }>("shadows/_index.json");
  const personas = personasFile?.entries ?? [];
  const shadowBy = new Map((shadowsFile?.entries ?? []).map((s) => [s.slug, s]));

  const pillarWords = pillarKeywords(pillar);
  const candidates = personas
    .filter((p) => p.iso3 === country && (p.parameter_affinity ?? []).includes(pillar))
    // EX-OFFICE-HOLDERS ARE NOT DECISION-MAKERS. 47 index entries carry
    // `former: true` and this ranking read none of them, so ranked lists offered
    // people who had left the job — 41 country×pillar cells surfaced an
    // ex-official in the top 3, and in 18 of those they ranked FIRST. The
    // pre-existing `mandate_days_left` filter below never caught them: all 47
    // have `mandate_days_left: null`. Verified free: of 278 non-empty cells,
    // dropping formers empties none and takes none below 3 candidates.
    .filter((p) => p.former !== true)
    .map((p) => ({ p, sh: shadowBy.get(p.id) }))
    // Drop officials whose mandate has already expired.
    .filter(({ sh }) => !(sh && typeof sh.mandate_days_left === "number" && sh.mandate_days_left <= 0))
    .map((c) => ({ ...c, score: scorePersona(c.p, c.sh, pillarWords) }))
    .sort((a, b) => b.score - a.score || (b.sh?.readiness ?? 0) - (a.sh?.readiness ?? 0) || a.p.id.localeCompare(b.p.id))
    .slice(0, 3);

  const elections = await loadElections(data, country);

  const out: Array<Record<string, unknown>> = [];
  for (const { p, sh } of candidates) {
    const pd = (await data.readJson<PersonaDetail>(`personas/${p.id}.json`)) ?? {};
    const pos = (pd.positions ?? []).find((x) => x.parameter === pillar);
    const roleSince = p.role_since ?? pd.role_since ?? null;
    const cur = currency(pd.last_updated);
    // The confidence numbers are gated on currency, and the reason is in the
    // data rather than in taste: `readiness` is exactly 55 on 1281 of 1346
    // shadow rows because that is the `liveStub` default, not a measurement. A
    // 0-100 score printed beside a name nobody re-verified is what turns a stale
    // record into an assertion of currency ("readiness 90/100, sentiment
    // favorable" for a minister who had left ten days earlier).
    const fresh = cur.currency === "recent";
    out.push({
      id: p.id,
      name: p.name,
      role: p.role,
      title: p.title,
      institution: p.agency,
      layer: p.layer,
      role_since: roleSince,
      verified_as_of: cur.verified_as_of,
      verified_days_ago: cur.verified_days_ago,
      currency: cur.currency,
      ...(fresh
        ? { readiness: sh?.readiness ?? null, relationship_status: sh?.relationship_status ?? null }
        : {
            readiness: null,
            relationship_status: null,
            readiness_withheld: `perfil no re-verificado desde ${cur.verified_as_of ?? "fecha desconocida"}`,
          }),
      top_blocker: sh?.top_blocker ?? null,
      sentiment: pos?.sentiment ?? null,
      // The position's own date, which both consumers used to discard. A
      // sentiment with no date is indistinguishable from a current one.
      sentiment_as_of: pos?.date ?? null,
      // Empty-string asks are a data gap, not an ask — surface null so the chat
      // drafts one from the person's role/position instead of showing a blank.
      tailored_ask: (pd.tailored_ask?.default || "").trim() || null,
      draft: p.draft === true ? true : undefined,
      ...(turnoverRisk(p.role, roleSince, elections) ?? {}),
      source: "persona",
    });
  }
  return out;
}

export function describeActionToolCall(_name: string, input: unknown): string {
  const a = (input ?? {}) as Record<string, unknown>;
  const problem = typeof a.problem === "string" && a.problem.trim() ? ` · "${a.problem.trim().slice(0, 48)}"` : "";
  return `recommend_action ${a.pillar ?? ""} · ${String(a.country ?? "").toUpperCase()}${problem}`.trim();
}
