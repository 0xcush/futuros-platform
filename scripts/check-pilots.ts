#!/usr/bin/env bun
/**
 * check-pilots.ts — pilot data gate (pre-build).
 *
 * The pilot pages fetch JSON at runtime and index into arrays and enum-keyed
 * lookup maps with no schema layer, so a partially-authored or out-of-enum
 * pilot/archetype crashes the page in front of stakeholders. This validates
 * authored data against the same contract the runtime guards (pilot-validate.ts)
 * enforce, and fails the build on any violation — catching drift before deploy.
 *
 * Checks:
 *   - every pilot has the engine's load-bearing fields (economics numbers,
 *     sliders/bankability/risks/financing arrays) and valid top-level enums;
 *   - every pilot slider has min ≤ default ≤ max;
 *   - every archetype's enum-keyed sub-entries are in range (these are the
 *     values used directly as React lookup-map keys);
 *   - _index.json is in sync with the pilot files on disk.
 *
 * ── The 2026-08-13 audit gates (D-1, D-2, D-3, capex, scope) ─────────────
 *
 * The catalogue that shipped previously was 300 per-country clones + 10
 * ×2.5 "flagship" multiples + 27 hand-authored records. Nothing checked whether
 * a pilot could exist where it was placed, so the corpus published a port pilot
 * for two landlocked countries, five Amazon deforestation radars on Caribbean
 * islands, and — the worst of them, because institutional membership is a
 * matter of public record — SEVENTEEN records naming OTCA (the Amazon
 * Cooperation Treaty Organisation) as owner for countries that are not parties
 * to that treaty. It also published three Brazilian records with a word-for-word
 * identical description and capex of 66M / 95M / 165M.
 *
 * These gates make each of those a build failure:
 *   - APPLICABILITY   physical plausibility (landlocked × maritime, biome,
 *                     hurricane basin, indigenous-language presence);
 *   - ORG_MEMBERSHIP  an institution named as owner must actually count at
 *                     least one of the pilot's scope countries as a member;
 *   - alternates      the same applicability and membership tests applied to
 *                     `country_alternates_iso3`, EACH ENTRY ON ITS OWN. That
 *                     field is a match key for the chat's `recommend_action`
 *                     and for /pilotos, /estrategia and /simulaciones filtering,
 *                     so an alternate is offered to its country with none of
 *                     its scope neighbours alongside it. Leaving it type-checked
 *                     and nothing more is what let a SICA-owned Northern
 *                     Triangle platform be recommended to Mexico, and a
 *                     náhuatl/maya tutor to Bolivia, Peru and Ecuador — the
 *                     exact defect class closed everywhere else;
 *   - scope           every record declares the countries it covers,
 *                     and `kind` agrees with the size of that set;
 *   - capex coherence no two records share a description, capex is
 *                     monotonic in scope within an archetype family, and
 *                     capital_tier is the ticket-band ladder's own answer;
 *   - impact ceiling  impact must be bounded by the thing it measures, not by
 *                     population (the mechanism that "protected" 264,000 ha/yr
 *                     of Haitian forest — more than Haiti has).
 *
 * `--warn-only` downgrades the audit gates (never the structural ones) to
 * warnings. It exists so the gate can land before the offending records do.
 *
 * Run: bun run scripts/check-pilots.ts [--warn-only]
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PILOTS = join(ROOT, "public/data/pilots");
const ARCHES = join(ROOT, "public/data/pilot-archetypes");
const PARAM_CACHE = join(ROOT, "public/data/parameter-cache");

const WARN_ONLY = process.argv.includes("--warn-only");

const MATURITY = new Set(["concept", "mvp", "scaling"]);
const CAPITAL = new Set(["low", "medium", "high"]);
const READINESS = new Set(["12mo", "24mo", "36mo"]);
const RISKCOLOR = new Set(["green", "yellow", "red"]);
const RISKTYPE = new Set(["exo", "endo", "reputational", "capture"]);
const TOC_KIND = new Set(["inputs", "activities", "outputs", "outcomes", "impact"]);
const TIER = new Set(["direct", "indirect", "system"]);
const EDGE_KIND = new Set(["funds", "signs_off", "implements", "accountable_to", "depends_on", "blocks"]);
const CADENCE = new Set(["continuous", "daily", "weekly", "monthly", "quarterly", "annual"]);
const ECON_NUM = [
  "capex_base_usd", "capex_per_geo_usd", "opex_base_usd_yr", "opex_scope_elasticity",
  "revenue_or_savings_usd_yr", "benefit_scope_elasticity", "impact_base",
  "impact_scope_elasticity", "horizon_years", "discount_rate",
];

const isNum = (x: unknown) => typeof x === "number" && Number.isFinite(x);
const errors: string[] = [];
const warnings: string[] = [];
const err = (file: string, msg: string) => errors.push(`${file}: ${msg}`);
/** An audit gate (D-2/D-3/scope/capex). Demoted to a warning under --warn-only. */
const gate = (file: string, msg: string) =>
  (WARN_ONLY ? warnings : errors).push(`${file}: ${msg}`);
/** Declared debt — never fails the build, always printed with a count. */
const warn = (file: string, msg: string) => warnings.push(`${file}: ${msg}`);

/* ══════════════════════════════════════════════════════════════════════════
 * Reference tables for the geographic-plausibility gate (D-2).
 *
 * Every set below is a matter of public record — treaty membership, coastline,
 * biome — and is scoped to the 25-country roster. They are deliberately written
 * as SETS OF ROSTER MEMBERS rather than "everyone else", so adding a country to
 * the roster cannot silently widen a claim.
 * ═══════════════════════════════════════════════════════════════════════════ */

/** Roster countries with no ocean coastline. */
const LANDLOCKED = new Set(["BOL", "PRY"]);

/** Roster countries holding territory in the Amazon biome. */
const AMAZON_BIOME = new Set(["BRA", "PER", "COL", "BOL", "ECU", "VEN", "GUY", "SUR"]);

/**
 * Roster countries inside the North Atlantic hurricane basin (Caribbean, Gulf,
 * the Central American isthmus and the northern rim of South America). The
 * excluded eight — BRA, ARG, CHL, URY, PRY, BOL, PER, ECU — are not on any
 * North Atlantic storm track.
 */
const HURRICANE_BASIN = new Set([
  "MEX", "BLZ", "GTM", "SLV", "HND", "NIC", "CRI", "PAN",
  "CUB", "DOM", "HTI", "JAM", "TTO", "COL", "VEN", "GUY", "SUR",
]);

/**
 * Institutional membership. An `owner` string that names one of these bodies is
 * claiming it as the pilot's institutional home; at least one country in the
 * pilot's scope must actually be a member. Keys are matched case-insensitively
 * as whole words against `owner`.
 */
const ORG_MEMBERSHIP: Record<string, { members: Set<string>; label: string }> = {
  // Amazon Cooperation Treaty Organisation — the eight treaty parties.
  OTCA: { label: "OTCA / ACTO (Tratado de Cooperación Amazónica)", members: new Set(["BOL", "BRA", "COL", "ECU", "GUY", "PER", "SUR", "VEN"]) },
  ACTO: { label: "OTCA / ACTO (Tratado de Cooperación Amazónica)", members: new Set(["BOL", "BRA", "COL", "ECU", "GUY", "PER", "SUR", "VEN"]) },
  // Sistema de la Integración Centroamericana. Mexico is an extra-regional
  // observer, NOT a member — two shipped records used to name SICA for Mexico.
  SICA: { label: "SICA", members: new Set(["BLZ", "CRI", "SLV", "GTM", "HND", "NIC", "PAN", "DOM"]) },
  CEPREDENAC: { label: "CEPREDENAC (SICA)", members: new Set(["BLZ", "CRI", "SLV", "GTM", "HND", "NIC", "PAN", "DOM"]) },
  COMISCA: { label: "COMISCA (SICA)", members: new Set(["BLZ", "CRI", "SLV", "GTM", "HND", "NIC", "PAN", "DOM"]) },
  // Caribbean Community (full members inside the roster).
  CARICOM: { label: "CARICOM", members: new Set(["BLZ", "GUY", "HTI", "JAM", "SUR", "TTO"]) },
  CDEMA: { label: "CDEMA (CARICOM)", members: new Set(["BLZ", "GUY", "HTI", "JAM", "SUR", "TTO"]) },
  CROSQ: { label: "CROSQ (CARICOM)", members: new Set(["BLZ", "GUY", "HTI", "JAM", "SUR", "TTO"]) },
  CXC: { label: "CXC (CARICOM)", members: new Set(["BLZ", "GUY", "JAM", "TTO"]) },
  // Comunidad Andina.
  CAN: { label: "CAN (Comunidad Andina)", members: new Set(["BOL", "COL", "ECU", "PER"]) },
  "ORAS-CONHU": { label: "ORAS-CONHU", members: new Set(["BOL", "CHL", "COL", "ECU", "PER", "VEN"]) },
  // MERCOSUR — Chile, Colombia, Ecuador and Peru are associated states, not
  // members, so they are not listed here.
  MERCOSUR: { label: "MERCOSUR", members: new Set(["ARG", "BRA", "PRY", "URY", "BOL"]) },
  // Mercado Eléctrico Regional / SIEPAC.
  MER: { label: "MER / SIEPAC", members: new Set(["GTM", "SLV", "HND", "NIC", "CRI", "PAN"]) },
  EOR: { label: "EOR (MER / SIEPAC)", members: new Set(["GTM", "SLV", "HND", "NIC", "CRI", "PAN"]) },
  // Comité Intergubernamental de la Hidrovía Paraguay-Paraná.
  CIH: { label: "CIH (Hidrovía Paraguay-Paraná)", members: new Set(["ARG", "BOL", "BRA", "PRY", "URY"]) },
};

/**
 * Indigenous languages the corpus names, and the roster countries where they
 * are spoken. A record that names a language must place it somewhere it exists —
 * the retired generator filled a `{TLANG}` placeholder from a default table and
 * produced tutors in languages nobody in the target country speaks.
 */
const LANGUAGE_PRESENCE: Record<string, Set<string>> = {
  "quechua": new Set(["PER", "BOL", "ECU", "COL", "ARG", "CHL"]),
  "kichwa": new Set(["ECU", "PER", "COL"]),
  "aymara": new Set(["BOL", "PER", "CHL"]),
  "guaraní": new Set(["PRY", "BOL", "ARG", "BRA"]),
  "guarani": new Set(["PRY", "BOL", "ARG", "BRA"]),
  "náhuatl": new Set(["MEX", "SLV"]),
  "nahuatl": new Set(["MEX", "SLV"]),
  "maya": new Set(["MEX", "GTM", "BLZ", "HND"]),
  "mapudungun": new Set(["CHL", "ARG"]),
  "garífuna": new Set(["BLZ", "GTM", "HND", "NIC"]),
  "garifuna": new Set(["BLZ", "GTM", "HND", "NIC"]),
  "miskito": new Set(["NIC", "HND"]),
  "wayuu": new Set(["COL", "VEN"]),
  "wayuunaiki": new Set(["COL", "VEN"]),
};

/**
 * Words that mean the pilot needs a seaport or a coastline — UNLESS the record
 * is about an inland waterway. Paraguay is landlocked and runs one of the
 * largest barge fleets in the world on the Paraguay-Paraná; "puerto", "calado"
 * and "navegación" are ordinary vocabulary there. The exemption is what keeps
 * this gate from flagging a correct record while still catching an ocean
 * container terminal in La Paz.
 */
const MARITIME = /\b(puertos?|portuari[ao]s?|ports?|portu[áa]ri[ao]s?|marítim[ao]s?|maritime|calado|draft|demurrage|naviera|shipping|litoral|coastal|costera|zee|eez|manglar|mangrove|arrecif|reef|pesquer|fisheries)\b/i;
const INLAND_WATERWAY = /\b(hidrov[íi]as?|hidrovia|waterways?|fluvial(?:es)?|barcazas?|barges?|r[íi]o (?:paraguay|paran[áa]|magdalena|amazonas)|bajante)\b/i;
const AMAZON = /\b(amaz[oó]n(?:ia|ica|ie|ian|as)?|amaz[ôó]ni[ac]|cuenca amaz|bacia amaz|amazon basin)\b/i;
const HURRICANE = /\b(hurac[áa]n(?:es)?|hurricanes?|cicl[oó]n(?:es)? tropical(?:es)?|tropical cyclones?|furac[õo]es)\b/i;

/** Impact units denominated in people. Bounded by the scope's population. */
const PEOPLE_UNIT =
  /\b(personas?|estudiantes?|alumn[oa]s?|docentes?|maestr[oa]s?|profesor|pacientes?|habitantes?|ciudadan[oa]s?|usuari[oa]s?|j[óo]venes|ni[ñn][ao]s?|mujeres|hogares|familias|beneficiari[oa]s?|egresad[oa]s?|graduad[oa]s?|investigadores?|trabajador[ea]s?|reclus[oa]s?|v[íi]ctimas|afiliad[oa]s?|titulares|vidas)\b/i;
/** Impact units denominated in land. Bounded by a declared physical stock. */
const AREA_UNIT = /(\bhect[áa]reas?\b|\bha\b|\bkm²\b|\bkm2\b|kil[óo]metros cuadrados)/i;

/** ISO3 roster, read from the same geographies file the app ships. */
const ROSTER: Set<string> = (() => {
  try {
    const geo = JSON.parse(readFileSync(join(ROOT, "public/data/geographies.json"), "utf8")) as any[];
    return new Set(geo.filter((g) => g?.level === "country" && g?.iso_code).map((g) => String(g.iso_code)));
  } catch {
    return new Set<string>();
  }
})();

/**
 * Population per roster country, from the same baked, cited cell the atlas
 * renders (`cepal_pop_total`, CEPALSTAT, thousands of inhabitants). Used only
 * as a CEILING — a pilot may never claim to reach more people than live in the
 * countries it covers.
 */
const POPULATION: Record<string, number> = (() => {
  const out: Record<string, number> = {};
  for (const f of readdirSync(PARAM_CACHE)) {
    const m = /^cohesion-social-inclusion__([A-Z]{3})\.json$/.exec(f);
    if (!m) continue;
    try {
      const j = JSON.parse(readFileSync(join(PARAM_CACHE, f), "utf8"));
      const ind = (j?.payload?.indicators ?? []).find((i: any) => i?.id === "cepal_pop_total");
      if (isNum(ind?.value)) out[m[1]] = Math.round(ind.value * 1000);
    } catch { /* a missing cell simply means no ceiling for that country */ }
  }
  return out;
})();

/** $/$$/$$$ is derived from capex by ONE ladder — src/lib/ticket-bands.ts. */
const tierOfCapex = (capex: number): string =>
  capex >= 50_000_000 ? "high" : capex >= 10_000_000 ? "medium" : "low";

/** Whole-word, accent-tolerant search for an institution acronym. */
const namesOrg = (owner: string, key: string): boolean =>
  new RegExp(`(^|[^A-Za-zÁÉÍÓÚÜÑ0-9-])${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Za-zÁÉÍÓÚÜÑ0-9-]|$)`, "i").test(owner);

// ── Pilots ──────────────────────────────────────────────────────────────
const pilotFiles = readdirSync(PILOTS).filter((f) => f.endsWith(".json") && !f.startsWith("_"));
/** slug → the record, for the cross-record coherence pass. */
const loaded = new Map<string, any>();
for (const f of pilotFiles) {
  let t: any;
  try { t = JSON.parse(readFileSync(join(PILOTS, f), "utf8")); }
  catch (e) { err(f, `invalid JSON: ${(e as Error).message}`); continue; }

  if (typeof t.slug !== "string") err(f, "missing slug");
  if (t.slug && `${t.slug}.json` !== f) err(f, `slug "${t.slug}" != filename`);
  // pilot-i18n splits pitch_es and renders name_es on every card/hero.
  if (typeof t.name_es !== "string" || !t.name_es.trim()) err(f, "name_es missing/empty");
  if (typeof t.pitch_es !== "string" || !t.pitch_es.trim()) err(f, "pitch_es missing/empty");
  if (!MATURITY.has(t.maturity)) err(f, `bad maturity "${t.maturity}"`);
  if (!CAPITAL.has(t.capital_tier)) err(f, `bad capital_tier "${t.capital_tier}"`);
  if (!READINESS.has(t.readiness)) err(f, `bad readiness "${t.readiness}"`);

  const e = t.economics;
  if (!e || typeof e !== "object") err(f, "missing economics");
  else {
    for (const k of ECON_NUM) if (!isNum(e[k])) err(f, `economics.${k} not finite`);
    if (typeof e.impact_unit !== "string") err(f, "economics.impact_unit missing");
    if (isNum(e.horizon_years) && e.horizon_years <= 0) err(f, "economics.horizon_years must be > 0");
    if (isNum(e.discount_rate) && (e.discount_rate <= 0 || e.discount_rate >= 1)) err(f, `economics.discount_rate ${e.discount_rate} out of (0,1)`);
  }

  for (const arr of ["sliders", "bankability", "risks", "financing"]) {
    if (!Array.isArray(t[arr])) err(f, `${arr} not an array`);
  }
  if (Array.isArray(t.sliders)) {
    for (const s of t.sliders) {
      if (typeof s?.key !== "string") { err(f, "slider missing key"); continue; }
      if (!isNum(s?.min) || !isNum(s?.max) || !isNum(s?.default)) { err(f, `slider ${s?.key} missing min/max/default`); continue; }
      if (!(s.min <= s.default && s.default <= s.max)) err(f, `slider ${s.key} default ${s.default} outside [${s.min},${s.max}]`);
    }
  }
  if (Array.isArray(t.bankability)) {
    for (const c of t.bankability) if (!RISKCOLOR.has(c?.status)) err(f, `bankability "${c?.id}" bad status "${c?.status}"`);
  }
  // Risk register renders TYPE_TONE[r.type] and severity bars 1..5.
  if (Array.isArray(t.risks)) {
    for (const r of t.risks) {
      if (!RISKTYPE.has(r?.type)) err(f, `risk "${r?.label ?? "?"}" bad type "${r?.type}"`);
      if (!isNum(r?.severity) || r.severity < 1 || r.severity > 5) err(f, `risk "${r?.label ?? "?"}" severity ${r?.severity} not in 1..5`);
    }
  }
  // Financing edges feed the Sankey layout + portfolio aggregation sums.
  if (Array.isArray(t.financing)) {
    for (const fe of t.financing) {
      if (typeof fe?.from !== "string" || typeof fe?.to !== "string") err(f, "financing edge missing from/to");
      if (!isNum(fe?.value) || fe.value < 0) err(f, `financing edge ${fe?.from}→${fe?.to} bad value ${fe?.value}`);
    }
  }

  /* ── explicit geographic scope ──────────────────────────────── */
  const scope = t.scope;
  let scopeIsos: string[] = [];
  if (!scope || typeof scope !== "object") {
    gate(f, "no `scope` block — a pilot must declare the countries it covers");
  } else {
    scopeIsos = Array.isArray(scope.countries_iso3) ? scope.countries_iso3.map(String) : [];
    if (scopeIsos.length === 0) gate(f, "scope.countries_iso3 is empty");
    for (const iso of scopeIsos) {
      if (ROSTER.size > 0 && !ROSTER.has(iso)) gate(f, `scope country "${iso}" is outside the 25-country roster`);
    }
    if (new Set(scopeIsos).size !== scopeIsos.length) gate(f, "scope.countries_iso3 has duplicates");
    if (scopeIsos.length > 0 && !scopeIsos.includes(t.country_primary_iso3)) {
      gate(f, `country_primary_iso3 "${t.country_primary_iso3}" is not inside its own scope`);
    }
    if (!["country", "multi-country", "regional"].includes(scope.kind)) {
      gate(f, `scope.kind "${scope.kind}" out of enum`);
    } else if (scope.kind === "country" && scopeIsos.length !== 1) {
      gate(f, `scope.kind "country" but ${scopeIsos.length} countries declared`);
    } else if (scope.kind !== "country" && scopeIsos.length < 2) {
      gate(f, `scope.kind "${scope.kind}" but only ${scopeIsos.length} country declared`);
    }
    // I-6: the scope phrase must exist in all three languages, because the
    // reason it used to live in the title is that it had no other home — and
    // there it stayed Spanish inside name_en/name_pt.
    for (const k of ["label_es", "label_en", "label_pt"]) {
      if (scope[k] !== undefined && (typeof scope[k] !== "string" || !scope[k].trim())) {
        gate(f, `scope.${k} present but empty`);
      }
    }
  }
  const effIsos = scopeIsos.length > 0 ? scopeIsos : [t.country_primary_iso3].filter(Boolean);
  const prose = `${t.name_es ?? ""} ${t.name_en ?? ""} ${t.pitch_es ?? ""} ${e?.impact_unit ?? ""}`;

  /* ── D-2 · geographic plausibility ───────────────────────────────────── */
  if (MARITIME.test(prose) && !INLAND_WATERWAY.test(prose)) {
    const coastal = effIsos.filter((i) => !LANDLOCKED.has(i));
    if (coastal.length === 0) {
      gate(f, `sea-port / coastal pilot placed only in landlocked ${effIsos.join(", ")} (and it names no inland waterway)`);
    }
  }
  if (AMAZON.test(prose)) {
    const inBiome = effIsos.filter((i) => AMAZON_BIOME.has(i));
    if (inBiome.length === 0) {
      gate(f, `Amazon pilot placed in ${effIsos.join(", ")} — no scope country holds Amazon-biome territory`);
    }
  }
  if (HURRICANE.test(prose)) {
    const inBasin = effIsos.filter((i) => HURRICANE_BASIN.has(i));
    if (inBasin.length === 0) {
      gate(f, `hurricane/tropical-cyclone pilot placed in ${effIsos.join(", ")} — none is in the North Atlantic basin`);
    }
  }
  for (const [lang, where] of Object.entries(LANGUAGE_PRESENCE)) {
    if (!new RegExp(`\\b${lang}\\b`, "i").test(prose)) continue;
    if (!effIsos.some((i) => where.has(i))) {
      gate(f, `names the language "${lang}" but no scope country (${effIsos.join(", ")}) is where it is spoken`);
    }
  }

  /* ── D-2 · institutional membership ──────────────────────────────────── */
  const owner = String(t.owner ?? "");
  for (const [key, org] of Object.entries(ORG_MEMBERSHIP)) {
    if (!namesOrg(owner, key)) continue;
    if (!effIsos.some((i) => org.members.has(i))) {
      gate(f, `owner names ${org.label} but none of ${effIsos.join(", ")} is a member`);
    }
  }
  if (scope && typeof scope.bloc === "string" && scope.bloc) {
    const org = ORG_MEMBERSHIP[scope.bloc.toUpperCase()];
    if (org && !effIsos.some((i) => org.members.has(i))) {
      gate(f, `scope.bloc "${scope.bloc}" but none of ${effIsos.join(", ")} is a member`);
    }
  }

  /* ── D-2 · the SAME plausibility, applied to `country_alternates_iso3` ──
   *
   * The gates above ask "does at least ONE scope country qualify?", which is
   * right for a scope: a multi-country pilot legitimately spans a coastal and a
   * landlocked member, and the coastal one carries the port component.
   *
   * `country_alternates_iso3` is not a scope. It is a MATCH KEY — the chat's
   * `recommend_action` selects on
   *   `country_primary_iso3 === country || country_alternates_iso3.includes(country)`
   * (server/chat/tools-action.ts) — so each alternate is offered to that country
   * ON ITS OWN, with none of its scope neighbours to carry the part that does
   * not apply. An "at least one" test over the union is therefore not merely
   * weaker here, it is backwards: adding countries would make it EASIER to pass
   * while widening exactly the surface that needs narrowing.
   *
   * So each alternate is tested INDIVIDUALLY against the same predicates. This
   * is the field that let a maritime pilot reach a landlocked country before —
   * it was type-checked and nothing more, while being live in the recommender. */
  const altIsos = Array.isArray(t.country_alternates_iso3)
    ? t.country_alternates_iso3.map(String).filter((i) => !effIsos.includes(i))
    : [];
  for (const iso of altIsos) {
    if (ROSTER.size > 0 && !ROSTER.has(iso)) {
      gate(f, `country_alternates_iso3 "${iso}" is outside the 25-country roster`);
      continue;
    }
    if (MARITIME.test(prose) && !INLAND_WATERWAY.test(prose) && LANDLOCKED.has(iso)) {
      gate(f, `sea-port / coastal pilot lists landlocked ${iso} as an alternate — recommend_action offers it to ${iso} alone`);
    }
    if (AMAZON.test(prose) && !AMAZON_BIOME.has(iso)) {
      gate(f, `Amazon pilot lists ${iso} as an alternate but ${iso} holds no Amazon-biome territory`);
    }
    if (HURRICANE.test(prose) && !HURRICANE_BASIN.has(iso)) {
      gate(f, `hurricane/tropical-cyclone pilot lists ${iso} as an alternate but ${iso} is outside the North Atlantic basin`);
    }
    // Languages are ANY-of, not all-of: a tutor naming náhuatl + maya replicates
    // honestly to Guatemala (maya is spoken there) even though náhuatl is not.
    // What is NOT defensible is offering it to a country that shares none of
    // them — that is a different pilot in a different language family.
    const named = Object.entries(LANGUAGE_PRESENCE).filter(([lang]) =>
      new RegExp(`\\b${lang}\\b`, "i").test(prose),
    );
    if (named.length > 0 && !named.some(([, where]) => where.has(iso))) {
      gate(
        f,
        `lists ${iso} as an alternate but ${iso} shares none of the languages it names (${named.map(([l]) => l).join(", ")})`,
      );
    }
    for (const [key, org] of Object.entries(ORG_MEMBERSHIP)) {
      if (!namesOrg(owner, key)) continue;
      if (!org.members.has(iso)) {
        gate(f, `owner names ${org.label} but lists non-member ${iso} as an alternate`);
      }
    }
  }

  /* ── capex coherence ────────────────────────────────────────── */
  if (e && isNum(e.capex_base_usd)) {
    if (isNum(e.capex_per_geo_usd) && e.capex_per_geo_usd > e.capex_base_usd) {
      gate(f, `capex_per_geo_usd ${e.capex_per_geo_usd} exceeds capex_base_usd ${e.capex_base_usd}`);
    }
    const wantTier = tierOfCapex(e.capex_base_usd);
    if (t.capital_tier !== wantTier) {
      gate(f, `capital_tier "${t.capital_tier}" disagrees with the ticket-band ladder — US$${(e.capex_base_usd / 1e6).toFixed(1)}M is "${wantTier}"`);
    }
  }

  /* ── impact must be bounded by the thing it measures ─────────────────── */
  if (e && isNum(e.impact_base) && typeof e.impact_unit === "string") {
    const unit = e.impact_unit;
    const ceiling = e.impact_ceiling;
    if (ceiling !== undefined) {
      if (typeof ceiling !== "object" || ceiling === null) {
        gate(f, "economics.impact_ceiling must be an object");
      } else if (typeof ceiling.basis_es !== "string" || !ceiling.basis_es.trim()) {
        gate(f, "economics.impact_ceiling.basis_es missing — a ceiling without a stated basis is not a ceiling");
      } else if (isNum(ceiling.value)) {
        if (e.impact_base > ceiling.value) {
          gate(f, `impact_base ${e.impact_base} exceeds its own declared ceiling ${ceiling.value} ${ceiling.unit ?? ""}`.trim());
        }
      } else if (ceiling.value === null) {
        if (ceiling.pending_verification !== true) {
          gate(f, "economics.impact_ceiling.value is null without pending_verification: true");
        } else {
          warn(f, `impact ceiling declared but not yet quantified — ${String(ceiling.basis_es).slice(0, 110)}`);
        }
      } else {
        gate(f, "economics.impact_ceiling.value must be a finite number or null");
      }
    }
    // People: the population of the countries the pilot covers is a hard cap.
    if (PEOPLE_UNIT.test(unit)) {
      const cap = effIsos.reduce((a, i) => a + (POPULATION[i] ?? 0), 0);
      if (cap > 0 && e.impact_base > cap) {
        gate(f, `impact_base ${e.impact_base} "${unit}" exceeds the population of its scope (${effIsos.join(", ")} = ${cap})`);
      }
    }
    // Land: there is no baked national land-area series, so the record itself
    // must state the stock it draws from. This is the check that was missing
    // when a deforestation radar "protected" more forest than Haiti has.
    if (AREA_UNIT.test(unit) && ceiling === undefined) {
      gate(f, `impact is denominated in land ("${unit}") but declares no economics.impact_ceiling`);
    }
  }

  /* ── every record should state the denominator its impact comes from ─── */
  const notes = String(t.methodology_notes ?? "");
  if (!/(DENOMINADOR|denominador|universo direccionable|Universo =|universo =)/.test(notes) && !t.economics?.impact_ceiling) {
    warn(f, "methodology_notes states no impact denominator");
  }

  loaded.set(String(t.slug ?? f), t);
}

/* ── D-1 / D-3 · cross-record coherence ────────────────────────────────── */
{
  // A shared description is the clone signature: three Brazilian records used
  // to carry a word-for-word identical pitch at 66M / 95M / 165M.
  const byPitch = new Map<string, string[]>();
  for (const [slug, t] of loaded) {
    const key = String(t.pitch_es ?? "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 240);
    if (!key) continue;
    (byPitch.get(key) ?? byPitch.set(key, []).get(key)!).push(slug);
  }
  for (const [, slugs] of byPitch) {
    if (slugs.length > 1) {
      gate(slugs.sort()[0], `shares its description verbatim with ${slugs.slice(1).join(", ")} — one concept, one record (D-1)`);
    }
  }

  // Within an archetype family, a record covering a strict superset of another
  // record's countries cannot cost less: country ⊂ basin ⊂ multi-country is the
  // ordering the capex rule asks the catalogue to respect.
  const byArch = new Map<string, string[]>();
  for (const [slug, t] of loaded) {
    const a = t.archetype;
    if (!a) continue;
    (byArch.get(a) ?? byArch.set(a, []).get(a)!).push(slug);
  }
  for (const [arch, slugs] of byArch) {
    for (const a of slugs) for (const b of slugs) {
      if (a === b) continue;
      const A = loaded.get(a)!, B = loaded.get(b)!;
      const sa = new Set<string>(A.scope?.countries_iso3 ?? []);
      const sb = new Set<string>(B.scope?.countries_iso3 ?? []);
      if (sa.size <= sb.size) continue;
      if (![...sb].every((i) => sa.has(i))) continue; // not a strict superset
      const ca = A.economics?.capex_base_usd ?? 0, cb = B.economics?.capex_base_usd ?? 0;
      if (ca < cb) {
        gate(a, `covers every country of ${b} plus ${sa.size - sb.size} more in archetype "${arch}", yet costs US$${(ca / 1e6).toFixed(1)}M against US$${(cb / 1e6).toFixed(1)}M — state why a larger scope is cheaper, or fix the figure`);
      }
    }
  }

  // No roster country may silently end up with nothing. A country with no
  // record must be named, with a reason, in _coverage.json.
  try {
    const cov = JSON.parse(readFileSync(join(PILOTS, "_coverage.json"), "utf8"));
    const declared = new Set<string>((cov.no_pilot ?? []).map((r: any) => String(r.iso3)));
    const covered = new Set<string>();
    for (const [, t] of loaded) {
      for (const i of (t.scope?.countries_iso3 ?? [t.country_primary_iso3])) if (i) covered.add(String(i));
    }
    for (const iso of ROSTER) {
      if (covered.has(iso) || declared.has(iso)) continue;
      gate("_coverage.json", `roster country ${iso} appears in no pilot scope and is not declared in no_pilot[]`);
    }
    for (const r of cov.no_pilot ?? []) {
      if (covered.has(String(r.iso3))) gate("_coverage.json", `${r.iso3} is declared uncovered but appears in a pilot scope`);
      for (const k of ["reason_es", "reason_en", "reason_pt"]) {
        if (typeof r?.[k] !== "string" || !r[k].trim()) gate("_coverage.json", `${r?.iso3}: ${k} missing`);
      }
    }
  } catch (e2) {
    gate("_coverage.json", `unreadable: ${(e2 as Error).message}`);
  }
}

// ── Index sync ──────────────────────────────────────────────────────────
try {
  const index = JSON.parse(readFileSync(join(PILOTS, "_index.json"), "utf8")) as any[];
  const indexSlugs = new Set(index.map((e) => e.slug));
  const fileSlugs = new Set(pilotFiles.map((f) => f.replace(/\.json$/, "")));
  for (const s of indexSlugs) if (!fileSlugs.has(s)) err("_index.json", `entry "${s}" has no pilot file`);
  for (const s of fileSlugs) if (!indexSlugs.has(s)) err("_index.json", `pilot "${s}" missing from index (run reindex-pilots)`);
  // Fields the list page dereferences on every entry (cards + filters).
  for (const e of index) {
    const tag = `_index.json[${e?.slug ?? "?"}]`;
    if (typeof e?.name_es !== "string" || typeof e?.pitch_es !== "string") err(tag, "name_es/pitch_es missing");
    if (!Array.isArray(e?.parameter_tags)) err(tag, "parameter_tags not an array");
    if (!Array.isArray(e?.country_alternates_iso3)) err(tag, "country_alternates_iso3 not an array");
    if (!isNum(e?.capex_base_usd)) err(tag, "capex_base_usd not finite");
  }
} catch (e) {
  err("_index.json", `unreadable: ${(e as Error).message}`);
}

// ── Archetypes ──────────────────────────────────────────────────────────
const archFiles = readdirSync(ARCHES).filter((f) => f.endsWith(".json"));
for (const f of archFiles) {
  let a: any;
  try { a = JSON.parse(readFileSync(join(ARCHES, f), "utf8")); }
  catch (e) { err(f, `invalid JSON: ${(e as Error).message}`); continue; }

  for (const c of a.theory_of_change ?? []) if (!TOC_KIND.has(c?.kind)) err(f, `theory_of_change bad kind "${c?.kind}"`);
  for (const b of a.beneficiaries ?? []) if (!TIER.has(b?.tier)) err(f, `beneficiaries bad tier "${b?.tier}"`);
  for (const e of a.stakeholder_graph?.edges ?? []) if (!EDGE_KIND.has(e?.kind)) err(f, `stakeholder edge bad kind "${e?.kind}"`);
  for (const s of a.regulatory_pathway ?? []) if (!RISKCOLOR.has(s?.status)) err(f, `regulatory_pathway bad status "${s?.status}"`);
  for (const k of a.monitoring_plan ?? []) if (!CADENCE.has(k?.cadence)) err(f, `monitoring_plan bad cadence "${k?.cadence}"`);
  // The sensitivity tornado calls .toFixed on both swings of every row.
  for (const s of a.sensitivity ?? []) {
    if (!isNum(s?.low_swing_pct) || !isNum(s?.high_swing_pct)) err(f, `sensitivity "${s?.factor ?? "?"}" non-finite swing`);
  }
}

// ── ARCHETYPE_RESOLVES ──────────────────────────────────────────────────
// Every pilot's `archetype` must name a file that actually exists.
//
// This gate exists because the failure it catches is SILENT. loadArchetype()
// in src/lib/pilot-archetype.ts does `r.ok ? r.json() : null` with a trailing
// `.catch(() => null)`, and the detail page renders `null` by simply omitting
// the archetype sections. So a pilot pointing at a missing file loses its
// problem statement, its problem metrics, its mechanism narrative, its theory
// of change, its comparable cases and its regulatory pathway — the entire
// substantive half of the page — and nothing anywhere reports an error. The
// page still returns 200 and still looks deliberate.
//
// When this gate was added, 40 of 68 shipped pilots were in exactly that state
// in production (futuros.xyz/data/pilot-archetypes/methane-mrv.json → 404).
// The old archetype loop above only validated the files that DO exist, which
// is why nothing caught it: an archetype nobody wrote is an archetype nobody
// validates.
const archSlugs = new Set(archFiles.map((f) => f.replace(/\.json$/, "")));
for (const t of loaded.values()) {
  const ref = t.archetype;
  if (!ref) { err(`${t.slug}.json`, `no archetype reference — the detail page will render without its narrative sections`); continue; }
  if (!archSlugs.has(ref)) {
    err(`${t.slug}.json`, `archetype "${ref}" has no file in public/data/pilot-archetypes/ — the page silently drops problem statement, metrics, mechanism, theory of change, comparable cases and regulatory pathway (ARCHETYPE_RESOLVES)`);
  }
}

// ── Report ──────────────────────────────────────────────────────────────
if (warnings.length > 0) {
  console.warn(`\n⚠ check-pilots: ${warnings.length} warning(s)${WARN_ONLY ? " (audit gates demoted by --warn-only)" : ""}:\n`);
  for (const w of warnings.slice(0, 60)) console.warn("  " + w);
  if (warnings.length > 60) console.warn(`  … and ${warnings.length - 60} more`);
}
if (errors.length > 0) {
  console.error(`\n✗ check-pilots: ${errors.length} problem(s) across ${pilotFiles.length} pilots + ${archFiles.length} archetypes:\n`);
  for (const e of errors.slice(0, 100)) console.error("  " + e);
  if (errors.length > 100) console.error(`  … and ${errors.length - 100} more`);
  process.exit(1);
}
console.log(`✓ check-pilots: ${pilotFiles.length} pilots + ${archFiles.length} archetypes valid; index in sync; scope, applicability, membership, capex and impact-ceiling gates clean.`);
