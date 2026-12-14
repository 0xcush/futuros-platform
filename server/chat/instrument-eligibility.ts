// Country eligibility for a financing instrument — server side.
//
// `countries_eligible` is FREE TEXT on all 64 instruments (verified: jq type
// check returns ["string"], never an array), with 28 distinct values ranging
// from "all-LAC" and "Países miembros CAF" to "Chile" and
// "Cuenca del Plata (AR/BO/BR/PY/UY)". That is why the old array-shaped filter
// at datasets.ts could never match: `arr()` returns [] for a non-array, so
// `get_dataset dataset_id=financing country=PRY` returned zero instruments for
// every country while the tool description advertised the filter.
//
// This is a port of `instrumentEligibleFor` in src/lib/strategy.ts, kept
// behaviourally identical (same regional signals, same delimited-ISO2 rule) so
// the chat and the /instrumentos UI agree about who can apply for what. The one
// difference is the country table: the client reads its own COUNTRIES constant,
// which is not importable from the server bundle, and `geographies.json` carries
// no ISO2 column — so the 25 corpus countries' ISO2 codes and Spanish/English
// names live here. ISO 3166 codes do not change; the names match
// public/data/geographies.json.

/** ISO3 → [ISO2, name_es, name_en] for the 25 corpus countries. */
const COUNTRY_TOKENS: Record<string, [string, string, string]> = {
  ARG: ["AR", "argentina", "argentina"],
  BLZ: ["BZ", "belice", "belize"],
  BOL: ["BO", "bolivia", "bolivia"],
  BRA: ["BR", "brasil", "brazil"],
  CHL: ["CL", "chile", "chile"],
  COL: ["CO", "colombia", "colombia"],
  CRI: ["CR", "costa rica", "costa rica"],
  CUB: ["CU", "cuba", "cuba"],
  DOM: ["DO", "república dominicana", "dominican republic"],
  ECU: ["EC", "ecuador", "ecuador"],
  GTM: ["GT", "guatemala", "guatemala"],
  GUY: ["GY", "guyana", "guyana"],
  HND: ["HN", "honduras", "honduras"],
  HTI: ["HT", "haití", "haiti"],
  JAM: ["JM", "jamaica", "jamaica"],
  MEX: ["MX", "méxico", "mexico"],
  NIC: ["NI", "nicaragua", "nicaragua"],
  PAN: ["PA", "panamá", "panama"],
  PER: ["PE", "perú", "peru"],
  PRY: ["PY", "paraguay", "paraguay"],
  SLV: ["SV", "el salvador", "el salvador"],
  SUR: ["SR", "surinam", "suriname"],
  TTO: ["TT", "trinidad y tobago", "trinidad and tobago"],
  URY: ["UY", "uruguay", "uruguay"],
  VEN: ["VE", "venezuela", "venezuela"],
};

/** Regional / global scopes that include all of LATAM. Same list as
 *  src/lib/strategy.ts — "caf" is here because CAF's member set covers the
 *  region, not because the acronym appears. */
const REGIONAL_SIGNALS = [
  "lac",
  "latam",
  "latin america",
  "américa latina",
  "america latina",
  "global",
  "emergent",
  "en desarrollo",
  "developing",
  "oea",
  "unfccc",
  "gcf",
  "gef",
  "iki",
  "afd",
  "caf",
];

/** World-Bank-Group client scopes ("Países cliente BM / IFC / MIGA"): every
 *  corpus country is an IBRD/IFC/MIGA member except Cuba, which never joined
 *  the group. Acronyms match only as delimited tokens so "ifc" cannot fire
 *  inside an unrelated word. Same regex as src/lib/strategy.ts. */
const WBG_SIGNAL_RE = /cliente\s+bm|banco\s+mundial|world\s+bank|(?:^|[^a-z0-9])(?:miga|ifc)(?:$|[^a-z0-9])/;

/** "Mesoamérica + Belize" is the IDB Salud Mesoamérica footprint: Central
 *  America + Belize + Mexico (via Chiapas). Deliberately NOT Proyecto
 *  Mesoamérica's wider roster (no COL/DOM) — this predicate must never invent
 *  access. Same set as src/lib/strategy.ts. */
const MESOAMERICA_ISO3 = new Set(["BLZ", "CRI", "GTM", "HND", "MEX", "NIC", "PAN", "SLV"]);

export interface EligibilityFields {
  countries_eligible?: unknown;
  eligibility_es?: unknown;
}

/** Loose eligibility test over the free-text field. Conservative by
 *  construction: an eligibility string this function does not recognise is NOT
 *  treated as eligible, so a widened filter can never invent access. */
export function instrumentEligibleFor(inst: EligibilityFields, iso3: string): boolean {
  const raw = `${typeof inst.countries_eligible === "string" ? inst.countries_eligible : ""} ${
    typeof inst.eligibility_es === "string" ? inst.eligibility_es : ""
  }`
    .toLowerCase()
    .trim();
  if (!raw) return false;

  if (REGIONAL_SIGNALS.some((s) => raw.includes(s))) return true;

  const iso = iso3.toUpperCase();
  // Membership-scoped strings carry no country name at all, so the name/ISO
  // fallbacks below can never rescue them — recognise the scope itself. Both
  // checks only WIDEN (they never return false), so a string that also names
  // countries still gets the name/ISO pass.
  if (WBG_SIGNAL_RE.test(raw) && iso !== "CUB" && iso in COUNTRY_TOKENS) return true;
  if (raw.includes("mesoam") && MESOAMERICA_ISO3.has(iso)) return true;

  const tokens = COUNTRY_TOKENS[iso];
  if (!tokens) return false;
  const [iso2, nameEs, nameEn] = tokens;

  if (raw.includes(iso3.toLowerCase())) return true;
  if (raw.includes(nameEs) || raw.includes(nameEn)) return true;

  // Sub-regional groupings list ISO2 codes ("Cuenca del Plata (AR/BO/BR/PY/UY)").
  // Delimited only, so "bo" cannot match inside an unrelated word.
  return new RegExp(`(?:^|[^a-z0-9])${iso2.toLowerCase()}(?:$|[^a-z0-9])`).test(raw);
}
