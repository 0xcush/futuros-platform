#!/usr/bin/env node
/**
 * Regenerate /public/data/pilots/_index.json (and the derived half of
 * _coverage.json) from the current pilot files.
 *
 * This is the ONLY writer of _index.json — never hand-edit it. Run once, last,
 * after any change to public/data/pilots/**.
 *
 * ── D-4 · decision_maker_count ───────────────────────────────────────────
 * This field used to be written as `(p.decision_makers || []).length || 5`,
 * against a generator whose makeDecisionMakers() returned a FIXED five-element
 * literal ("Titular del sector — {país}", "Subdirección/Director General",
 * "Representante BID/CAF en {país}", …). 334 of 337 cards therefore printed
 * "5 decisores" — a chip that never varied, describing four rows that named
 * nobody. The `|| 5` also meant a record with an EMPTY roster still reported 5.
 *
 * The count is now the number of rows that name an identifiable person. A row
 * whose `name` is a job title ("Ministra/o de Salud Chile") is a slot to be
 * filled, not a counterpart, and is not counted; the card hides the chip at 0
 * rather than pretending. `named_decision_makers` is published alongside the
 * raw roster size so the difference is visible instead of averaged away.
 */

import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PILOTS_DIR = path.join(ROOT, "public", "data", "pilots");
const PERSONAS_INDEX = path.join(ROOT, "public", "data", "personas", "_index.json");
const GEOGRAPHIES = path.join(ROOT, "public", "data", "geographies.json");

/* ── who counts as a named counterpart ───────────────────────────────── */

/**
 * Vocabulary of job titles, in ES/EN/PT. A decision-maker row whose name
 * matches one of these is describing a POST, not a person. Kept explicit (and
 * therefore auditable) rather than inferred: the alternative — "looks like a
 * name" — silently reclassifies real people with unusual names.
 */
const ROLE_TITLE =
  /(^|\W)(ministr|secretari|president|director|directora|diretor|subdirecc|subsecretar|vicemin|titular|represent|coordinador|comisionad|especialista|jefa|jefe|fiscal|contralor|decano|gobernador|alcalde|superintend|procurador|defensor|canciller|embajador|consejer|magistrad|juez|jueza|rector|gerent|ceo|cto|cio|lead\b|country lead|head of|chief|responsable|encargad|delegad|autoridad|consejo|comisi[óo]n|federaci[óo]n|c[áa]mara|asociaci[óo]n|red\b|observatorio|sociedad civil|co-dise|sponsor)/i;

/** Personas whose profile is a real, non-draft person. */
const REAL_PERSONAS = (() => {
  const out = new Set();
  try {
    const raw = JSON.parse(readFileSync(PERSONAS_INDEX, "utf8"));
    const arr = Array.isArray(raw) ? raw : (raw.entries ?? raw.personas ?? []);
    for (const p of arr) if (p?.id && p.draft !== true) out.add(p.id);
  } catch { /* no persona corpus → fall back to the name test alone */ }
  return out;
})();

function isNamedPerson(dm) {
  const name = String(dm?.name ?? "").trim();
  if (name.split(/\s+/).length < 2) return false;
  if (!ROLE_TITLE.test(name)) return true;
  // A row that links to a real (non-draft) profile is a counterpart even when
  // the display string leads with the office.
  return typeof dm?.persona_id === "string" && REAL_PERSONAS.has(dm.persona_id);
}

/* ── index entry ─────────────────────────────────────────────────────── */

function indexEntryFromFullPilot(p) {
  const roster = Array.isArray(p.decision_makers) ? p.decision_makers : [];
  const named = roster.filter(isNamedPerson).length;
  return {
    slug: p.slug,
    archetype: p.archetype,
    name_es: p.name_es,
    name_en: p.name_en,
    name_pt: p.name_pt,
    pitch_es: p.pitch_es,
    pitch_en: p.pitch_en,
    pitch_pt: p.pitch_pt,
    parameter_primary: p.parameter_primary,
    parameter_tags: p.parameter_tags,
    country_primary_iso3: p.country_primary_iso3,
    country_alternates_iso3: p.country_alternates_iso3,
    // the countries a pilot covers travel on the flat index so the map
    // can highlight them without hydrating the full record.
    scope: p.scope
      ? {
          kind: p.scope.kind,
          countries_iso3: p.scope.countries_iso3 ?? [],
          bloc: p.scope.bloc ?? null,
          label_es: p.scope.label_es,
          label_en: p.scope.label_en,
          label_pt: p.scope.label_pt,
        }
      : undefined,
    owner: p.owner,
    maturity: p.maturity,
    capital_tier: p.capital_tier,
    readiness: p.readiness,
    time_to_first_impact_months: p.time_to_first_impact_months,
    capex_base_usd: p.economics?.capex_base_usd ?? p.capex_base_usd ?? 0,
    impact_unit: p.economics?.impact_unit ?? p.impact_unit ?? "",
    impact_base: p.economics?.impact_base ?? p.impact_base ?? 0,
    /** Rows that name an identifiable person. NO fallback — see the note above. */
    decision_maker_count: named,
    /** Rows in the roster, named or not. `roster - named` is the gap. */
    decision_maker_roster: roster.length,
    outcome_link: p.outcome_link,
    field_status: p.field_status,
    real_or_designed: p.real_or_designed,
    source_url_count: (p.source_urls || []).length,
  };
}

const files = readdirSync(PILOTS_DIR)
  .filter((f) => f.endsWith(".json") && !f.startsWith("_"))
  .sort();

const entries = [];
const records = [];
let withArchetype = 0;
let withScope = 0;
for (const f of files) {
  const raw = JSON.parse(readFileSync(path.join(PILOTS_DIR, f), "utf8"));
  if (raw.archetype) withArchetype++;
  if (raw.scope) withScope++;
  records.push(raw);
  entries.push(indexEntryFromFullPilot(raw));
}
entries.sort((a, b) => a.slug.localeCompare(b.slug));

writeFileSync(
  path.join(PILOTS_DIR, "_index.json"),
  JSON.stringify(entries, null, 2) + "\n",
  "utf8",
);

/* ── derived half of _coverage.json ──────────────────────────────────── */

const COVERAGE = path.join(PILOTS_DIR, "_coverage.json");
if (existsSync(COVERAGE)) {
  const cov = JSON.parse(readFileSync(COVERAGE, "utf8"));
  const roster = JSON.parse(readFileSync(GEOGRAPHIES, "utf8"))
    .filter((g) => g?.level === "country" && g?.iso_code)
    .map((g) => String(g.iso_code));

  const primary = new Set();
  const inScope = new Set();
  const replication = new Set();
  const byCountry = {};
  for (const p of records) {
    if (p.country_primary_iso3) primary.add(p.country_primary_iso3);
    for (const iso of p.scope?.countries_iso3 ?? [p.country_primary_iso3]) {
      if (!iso) continue;
      inScope.add(iso);
      (byCountry[iso] ??= []).push(p.slug);
    }
    for (const iso of p.country_alternates_iso3 ?? []) if (iso) replication.add(iso);
  }
  const sorted = (s) => [...s].filter((i) => roster.includes(i)).sort();

  cov.generated_at = new Date().toISOString().slice(0, 10);
  cov.roster_size = roster.length;
  cov.pilot_count = records.length;
  cov.with_bespoke_pilot = sorted(primary);
  cov.in_scope_of_a_pilot = sorted(inScope);
  cov.named_as_replication_target = sorted(replication).filter((i) => !inScope.has(i));
  cov.by_country = Object.fromEntries(
    sorted(inScope).map((iso) => [iso, byCountry[iso].sort()]),
  );
  writeFileSync(COVERAGE, JSON.stringify(cov, null, 2) + "\n", "utf8");
}

const namedTotal = entries.reduce((a, e) => a + e.decision_maker_count, 0);
const rosterTotal = entries.reduce((a, e) => a + e.decision_maker_roster, 0);
console.log(
  `Rebuilt _index.json with ${entries.length} entries ` +
    `(${withArchetype} carry an archetype field, ${withScope} carry a scope block); ` +
    `${namedTotal} named decision-makers of ${rosterTotal} roster rows.`,
);
