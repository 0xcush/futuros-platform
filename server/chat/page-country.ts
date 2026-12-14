// Inject the page's selected country into corpus tool calls the model forgot
// to parameterize. PostHog: country_select 167 vs chat_submit 6. Visitors pick
// a country, then ask a general question, and first-round retrieval ran global.
//
// Pure. Never overrides an explicit country/countries arg, and never wins over
// a different country the SUBJECT names: the user's question OR the model's own
// free-text args (query/focus/problem) — a query naming Uruguay must not be
// silently re-filtered to the page country, or the corpus record it targets is
// hard-dropped and the answer claims a false absence. Countries are recognized
// by uppercase ISO3, a common ES/EN/PT exonym, or an ES/EN/PT demonym ("banca
// peruana", "agro brasileiro"). An explicitly region-wide question ("América
// Latina", "LATAM", "Sudamérica") stands the injection down entirely: narrowing
// a regional ask to one country cites one country's data as if it were the
// region. compare_countries is left alone: a 1-country "comparison" is worse
// than an unfiltered one. A stand-down only ever degrades to UNFILTERED
// retrieval, never to a wrong filter.

import { fold as foldText } from "./fold.js";

const PAGE_COUNTRY_TOOLS = new Set([
  "get_parameter_data",
  "get_news",
  "find_pilots",
  "get_data_health",
  "get_discoveries",
  "compute",
  "recommend_action",
  "search_corpus",
  "get_dataset",
]);

/** Roster ISO3 + high-frequency exonyms. Folded the same way tools-validate
 *  folds catalog names (NFD, strip diacritics, lower, hyphenate). Kept here so
 *  the helper stays synchronous and unit-testable without a DataSource. */
const NAME_TO_ISO: Record<string, string> = {
  arg: "ARG", argentina: "ARG",
  blz: "BLZ", belice: "BLZ", belize: "BLZ",
  bol: "BOL", bolivia: "BOL",
  bra: "BRA", brasil: "BRA", brazil: "BRA",
  chl: "CHL", chile: "CHL",
  col: "COL", colombia: "COL",
  cri: "CRI", "costa-rica": "CRI",
  cub: "CUB", cuba: "CUB",
  dom: "DOM", "republica-dominicana": "DOM", "dominican-republic": "DOM",
  ecu: "ECU", ecuador: "ECU", equador: "ECU",
  slv: "SLV", "el-salvador": "SLV",
  gtm: "GTM", guatemala: "GTM",
  guy: "GUY", guyana: "GUY", guiana: "GUY",
  hti: "HTI", haiti: "HTI",
  hnd: "HND", honduras: "HND",
  jam: "JAM", jamaica: "JAM",
  mex: "MEX", mexico: "MEX",
  nic: "NIC", nicaragua: "NIC",
  pan: "PAN", panama: "PAN",
  pry: "PRY", paraguay: "PRY", paraguai: "PRY",
  per: "PER", peru: "PER",
  sur: "SUR", surinam: "SUR", suriname: "SUR",
  tto: "TTO", trinidad: "TTO",
  ury: "URY", uruguay: "URY", uruguai: "URY",
  ven: "VEN", venezuela: "VEN",
};

/** Demonym stems that inflect the ES/PT way (stem + o/a/os/as): "peruano",
 *  "colombianas", "brasileira". Expanded into DEMONYM_TO_ISO at module load so
 *  the matcher stays a flat folded-key lookup with the same boundary regex as
 *  the exonyms — no clever suffix regex that could swallow a country noun
 *  ("chiles" the peppers must not become Chile). */
const GENDERED_DEMONYM_STEMS: Record<string, string> = {
  argentin: "ARG",
  belicen: "BLZ",
  bolivian: "BOL",
  brasilen: "BRA", brasileir: "BRA",
  chilen: "CHL",
  colombian: "COL",
  cuban: "CUB",
  dominican: "DOM",
  ecuatorian: "ECU", equatorian: "ECU",
  salvadoren: "SLV", salvadorenh: "SLV",
  guatemaltec: "GTM",
  guyanes: "GUY",
  haitian: "HTI",
  honduren: "HND", hondurenh: "HND",
  jamaiquin: "JAM", jamaican: "JAM",
  mexican: "MEX", mejican: "MEX",
  panamen: "PAN", panamenh: "PAN",
  paraguay: "PRY", paraguai: "PRY",
  peruan: "PER",
  surinames: "SUR",
  uruguay: "URY", uruguai: "URY",
  venezolan: "VEN", venezuelan: "VEN",
};

/** Demonyms that do not inflect -o/-a (mostly English, plus the ES/PT -e and
 *  bare -és forms). The bare EN forms double as their own singular ("Jamaican",
 *  "Cuban") because the gendered stems above only emit suffixed keys. */
const EXACT_DEMONYMS: Record<string, string> = {
  argentine: "ARG", argentines: "ARG", argentinian: "ARG", argentinians: "ARG",
  belizean: "BLZ", belizeans: "BLZ",
  bolivian: "BOL", bolivians: "BOL",
  brazilian: "BRA", brazilians: "BRA",
  chilean: "CHL", chileans: "CHL",
  colombian: "COL", colombians: "COL",
  costarricense: "CRI", costarricenses: "CRI",
  cuban: "CUB", cubans: "CUB",
  dominicans: "DOM",
  ecuadorian: "ECU", ecuadorians: "ECU", ecuadorean: "ECU", ecuadoreans: "ECU",
  salvadoran: "SLV", salvadorans: "SLV", salvadorean: "SLV", salvadoreans: "SLV",
  guatemalan: "GTM", guatemalans: "GTM",
  guyanese: "GUY", guyanes: "GUY", guyaneses: "GUY",
  haitian: "HTI", haitians: "HTI",
  honduran: "HND", hondurans: "HND",
  jamaican: "JAM", jamaicans: "JAM",
  mexican: "MEX", mexicans: "MEX",
  nicaraguense: "NIC", nicaraguenses: "NIC", nicaraguan: "NIC", nicaraguans: "NIC",
  panamanian: "PAN", panamanians: "PAN",
  paraguayan: "PRY", paraguayans: "PRY",
  peruvian: "PER", peruvians: "PER",
  surinamese: "SUR", surinames: "SUR", surinameses: "SUR",
  trinidadian: "TTO", trinidadians: "TTO",
  uruguayan: "URY", uruguayans: "URY",
  venezuelan: "VEN", venezuelans: "VEN",
};

const DEMONYM_TO_ISO: Record<string, string> = { ...EXACT_DEMONYMS };
for (const [stem, iso] of Object.entries(GENDERED_DEMONYM_STEMS))
  for (const suf of ["o", "a", "os", "as"]) DEMONYM_TO_ISO[stem + suf] = iso;

/** Region-wide phrasings (folded). Unambiguous multi-word terms plus the LATAM
 *  token only: bare "la región" / "el caribe" stay OUT because they appear as
 *  the COMPARATOR in on-country questions ("¿cómo estamos frente a la región?"),
 *  where the page country must be kept. */
const REGION_TERMS = [
  "america-latina",
  "latinoamerica",
  "latino-america",
  "latin-america",
  "latam",
  "sudamerica",
  "america-del-sur",
  "america-do-sul",
  "south-america",
  "centroamerica",
  "centro-america",
  "america-central",
  "central-america",
  "toda-la-region",
  "toda-a-regiao",
];

function fold(s: string): string {
  return foldText(s, { property: true }).replace(/[\s_]+/g, "-");
}

/** Precompiled folded-key boundary patterns. Each key is tested independently
 *  (never one giant alternation) so adjacent names cannot swallow each other's
 *  boundary character. */
const boundary = (key: string) => new RegExp(`(?:^|[^a-z])${key}(?:[^a-z]|$)`);
const NAME_PATTERNS: Array<[RegExp, string]> = [
  ...Object.entries(NAME_TO_ISO).filter(([k]) => k.length >= 4),
  ...Object.entries(DEMONYM_TO_ISO),
].map(([key, iso]) => [boundary(key), iso]);
const REGION_PATTERNS: RegExp[] = REGION_TERMS.map(boundary);

/** ISO3 codes named in the text, via uppercase code, exonym, or demonym.
 *  Lowercase 3-letter tokens are ignored: "per capita" is not Peru. */
export function countriesNamedIn(question: string): string[] {
  const q = question ?? "";
  const folded = fold(q);
  const found = new Set<string>();
  for (const m of q.matchAll(/\b([A-Z]{3})\b/g)) {
    const iso = NAME_TO_ISO[m[1].toLowerCase()];
    if (iso) found.add(iso);
  }
  for (const [re, iso] of NAME_PATTERNS) if (re.test(folded)) found.add(iso);
  return [...found];
}

/** Is the text explicitly about the region as a whole? */
export function mentionsRegion(text: string): boolean {
  const folded = fold(text ?? "");
  return REGION_PATTERNS.some((re) => re.test(folded));
}

export function applyPageCountry(
  toolName: string,
  input: unknown,
  pageCountry: string | undefined,
  question: string,
): unknown {
  const iso = pageCountry?.trim().toUpperCase();
  if (!iso || !PAGE_COUNTRY_TOOLS.has(toolName)) return input;
  const args = input && typeof input === "object" ? { ...(input as Record<string, unknown>) } : {};
  if (args.country || (Array.isArray(args.countries) && args.countries.length)) return input;
  // The subject is the user's question PLUS the model's own free-text args: a
  // search_corpus query naming "plan Ceibal Uruguay" from a Brazil page must
  // not be re-filtered to BRA (both retrieval arms hard-drop the URY record and
  // the answer then claims a false absence).
  const subject = [
    question,
    typeof args.query === "string" ? args.query : "",
    typeof args.focus === "string" ? args.focus : "",
    typeof args.problem === "string" ? args.problem : "",
  ].join(" ");
  if (mentionsRegion(subject)) return input;
  const named = countriesNamedIn(subject).filter((c) => c !== iso);
  if (named.length) return input;
  args.country = iso;
  return args;
}
