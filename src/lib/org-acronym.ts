// Institutional acronyms — the same body, named the way each language names it.
//
// The 2026-08-13 review found the /governance recommendation block reading
// "BID and CAF as financial arms… CEPAL as the analytical arm" in the ENGLISH
// build: three multilateral bodies, two of them under their Spanish acronym,
// inside an otherwise English sentence. The mirror defect exists in the pilot
// corpus, where Spanish titles carry "Red ECLAC 12 puertos".
//
// The cause is that an acronym was treated as a proper noun and hardcoded —
// either in JSX or in a baked title — so it could not follow the reader's
// language. It is not a proper noun: BID, IDB and BID are three renderings of
// one institution, and which one is correct depends only on `lang`.
//
// This module is the single authority for that mapping, in the same spirit as
// `src/data/parameters.ts` for eje labels. Two ways to use it:
//
//   · render sites — `orgAcronym(key, lang)` for the chip/inline form and
//     `orgName(key, lang)` for the expansion (tooltip, aria-label);
//   · text repair — `localizeAcronyms(text, lang)` rewrites every recognized
//     acronym inside an already-written string, for the baked corpora whose
//     titles were authored with the wrong language's form.
//
// Pure functions, no React, no fetch, no i18n dictionary: safe to import from a
// component, from `server/`, and from a bake script.

import type { Lang } from "@/i18n/I18nProvider";

/**
 * Language-neutral id for an institution. English-derived because the code
 * language of this repo is English; it is an identifier, never displayed.
 */
export type OrgKey =
  | "idb"
  | "eclac"
  | "caf"
  | "celac"
  | "oas"
  | "paho"
  | "who"
  | "undp"
  | "unesco"
  | "unicef"
  | "unhcr"
  | "fao"
  | "ilo"
  | "itu"
  | "wipo"
  | "imf"
  | "oecd"
  | "wto"
  | "acto"
  | "caricom"
  | "sica"
  | "mercosur"
  | "unasur";

export interface Org {
  key: OrgKey;
  /** Acronym as Spanish names it — the product's default language. */
  acronym: string;
  acronym_en: string;
  acronym_pt: string;
  /** Full institutional name, for the tooltip / aria expansion. */
  name: string;
  name_en: string;
  name_pt: string;
  /**
   * Extra spellings seen in the corpus that mean this same body (casing
   * variants, historical forms). Resolved by `orgByToken`, never rendered.
   */
  aliases?: string[];
  /**
   * Forms that must NOT trigger a text rewrite because they collide with an
   * ordinary word. `localizeAcronyms` skips these; `orgAcronym` still renders
   * them, because a render site has already decided which institution it means.
   */
  ambiguous?: string[];
}

/**
 * The bodies this initiative names. Every row below occurs in the shipped
 * corpus or UI copy; the roster is deliberately not a general directory —
 * an entry asserts that we know all three forms, and a wrong assertion here
 * would silently rewrite text.
 */
export const ORGS: readonly Org[] = [
  {
    key: "idb",
    acronym: "BID", acronym_en: "IDB", acronym_pt: "BID",
    name: "Banco Interamericano de Desarrollo",
    name_en: "Inter-American Development Bank",
    name_pt: "Banco Interamericano de Desenvolvimento",
  },
  {
    key: "eclac",
    acronym: "CEPAL", acronym_en: "ECLAC", acronym_pt: "CEPAL",
    name: "Comisión Económica para América Latina y el Caribe",
    name_en: "Economic Commission for Latin America and the Caribbean",
    name_pt: "Comissão Econômica para a América Latina e o Caribe",
  },
  {
    key: "caf",
    acronym: "CAF", acronym_en: "CAF", acronym_pt: "CAF",
    name: "CAF · Banco de Desarrollo de América Latina y el Caribe",
    name_en: "CAF · Development Bank of Latin America and the Caribbean",
    name_pt: "CAF · Banco de Desenvolvimento da América Latina e do Caribe",
  },
  {
    key: "celac",
    acronym: "CELAC", acronym_en: "CELAC", acronym_pt: "CELAC",
    name: "Comunidad de Estados Latinoamericanos y Caribeños",
    name_en: "Community of Latin American and Caribbean States",
    name_pt: "Comunidade de Estados Latino-Americanos e Caribenhos",
  },
  {
    key: "oas",
    acronym: "OEA", acronym_en: "OAS", acronym_pt: "OEA",
    name: "Organización de los Estados Americanos",
    name_en: "Organization of American States",
    name_pt: "Organização dos Estados Americanos",
  },
  {
    key: "paho",
    acronym: "OPS", acronym_en: "PAHO", acronym_pt: "OPAS",
    name: "Organización Panamericana de la Salud",
    name_en: "Pan American Health Organization",
    name_pt: "Organização Pan-Americana da Saúde",
  },
  {
    key: "who",
    acronym: "OMS", acronym_en: "WHO", acronym_pt: "OMS",
    name: "Organización Mundial de la Salud",
    name_en: "World Health Organization",
    name_pt: "Organização Mundial da Saúde",
  },
  {
    key: "undp",
    acronym: "PNUD", acronym_en: "UNDP", acronym_pt: "PNUD",
    name: "Programa de las Naciones Unidas para el Desarrollo",
    name_en: "United Nations Development Programme",
    name_pt: "Programa das Nações Unidas para o Desenvolvimento",
  },
  {
    key: "unesco",
    acronym: "UNESCO", acronym_en: "UNESCO", acronym_pt: "UNESCO",
    name: "Organización de las Naciones Unidas para la Educación, la Ciencia y la Cultura",
    name_en: "United Nations Educational, Scientific and Cultural Organization",
    name_pt: "Organização das Nações Unidas para a Educação, a Ciência e a Cultura",
  },
  {
    key: "unicef",
    acronym: "UNICEF", acronym_en: "UNICEF", acronym_pt: "UNICEF",
    name: "Fondo de las Naciones Unidas para la Infancia",
    name_en: "United Nations Children's Fund",
    name_pt: "Fundo das Nações Unidas para a Infância",
  },
  {
    key: "unhcr",
    acronym: "ACNUR", acronym_en: "UNHCR", acronym_pt: "ACNUR",
    name: "Alto Comisionado de las Naciones Unidas para los Refugiados",
    name_en: "United Nations High Commissioner for Refugees",
    name_pt: "Alto Comissariado das Nações Unidas para os Refugiados",
  },
  {
    key: "fao",
    acronym: "FAO", acronym_en: "FAO", acronym_pt: "FAO",
    name: "Organización de las Naciones Unidas para la Alimentación y la Agricultura",
    name_en: "Food and Agriculture Organization of the United Nations",
    name_pt: "Organização das Nações Unidas para a Alimentação e a Agricultura",
  },
  {
    key: "ilo",
    acronym: "OIT", acronym_en: "ILO", acronym_pt: "OIT",
    name: "Organización Internacional del Trabajo",
    name_en: "International Labour Organization",
    name_pt: "Organização Internacional do Trabalho",
  },
  {
    key: "itu",
    acronym: "UIT", acronym_en: "ITU", acronym_pt: "UIT",
    name: "Unión Internacional de Telecomunicaciones",
    name_en: "International Telecommunication Union",
    name_pt: "União Internacional de Telecomunicações",
  },
  {
    key: "wipo",
    acronym: "OMPI", acronym_en: "WIPO", acronym_pt: "OMPI",
    name: "Organización Mundial de la Propiedad Intelectual",
    name_en: "World Intellectual Property Organization",
    name_pt: "Organização Mundial da Propriedade Intelectual",
  },
  {
    key: "imf",
    acronym: "FMI", acronym_en: "IMF", acronym_pt: "FMI",
    name: "Fondo Monetario Internacional",
    name_en: "International Monetary Fund",
    name_pt: "Fundo Monetário Internacional",
  },
  {
    key: "oecd",
    acronym: "OCDE", acronym_en: "OECD", acronym_pt: "OCDE",
    name: "Organización para la Cooperación y el Desarrollo Económicos",
    name_en: "Organisation for Economic Co-operation and Development",
    name_pt: "Organização para a Cooperação e Desenvolvimento Econômico",
  },
  {
    key: "wto",
    acronym: "OMC", acronym_en: "WTO", acronym_pt: "OMC",
    name: "Organización Mundial del Comercio",
    name_en: "World Trade Organization",
    name_pt: "Organização Mundial do Comércio",
  },
  {
    key: "acto",
    acronym: "OTCA", acronym_en: "ACTO", acronym_pt: "OTCA",
    name: "Organización del Tratado de Cooperación Amazónica",
    name_en: "Amazon Cooperation Treaty Organization",
    name_pt: "Organização do Tratado de Cooperação Amazônica",
    // "ACTO" is also the Spanish word "acto" in upper case, so a sweep over
    // Spanish prose must not read it as this institution.
    ambiguous: ["ACTO"],
  },
  {
    key: "caricom",
    acronym: "CARICOM", acronym_en: "CARICOM", acronym_pt: "CARICOM",
    name: "Comunidad del Caribe",
    name_en: "Caribbean Community",
    name_pt: "Comunidade do Caribe",
  },
  {
    key: "sica",
    acronym: "SICA", acronym_en: "SICA", acronym_pt: "SICA",
    name: "Sistema de la Integración Centroamericana",
    name_en: "Central American Integration System",
    name_pt: "Sistema da Integração Centro-Americana",
  },
  {
    key: "mercosur",
    acronym: "Mercosur", acronym_en: "Mercosur", acronym_pt: "Mercosul",
    name: "Mercado Común del Sur",
    name_en: "Southern Common Market",
    name_pt: "Mercado Comum do Sul",
    aliases: ["MERCOSUR", "MERCOSUL"],
  },
  {
    key: "unasur",
    acronym: "UNASUR", acronym_en: "UNASUR", acronym_pt: "UNASUL",
    name: "Unión de Naciones Suramericanas",
    name_en: "Union of South American Nations",
    name_pt: "União de Nações Sul-Americanas",
  },
];

const BY_KEY = new Map<OrgKey, Org>(ORGS.map((o) => [o.key, o]));

/**
 * Every spelling that identifies an institution → its record. Case-sensitive on
 * purpose: matching "caf" or "Acto" case-insensitively would turn ordinary words
 * into institutions the moment `localizeAcronyms` ran over prose. Casing variants
 * that really occur belong in `aliases`.
 */
const BY_TOKEN = new Map<string, Org>();
for (const o of ORGS) {
  for (const token of [o.acronym, o.acronym_en, o.acronym_pt, ...(o.aliases ?? [])]) {
    const owner = BY_TOKEN.get(token);
    if (owner && owner.key !== o.key) {
      // Two bodies claiming one spelling would make rewrites non-deterministic.
      throw new Error(`org-acronym: "${token}" is claimed by both ${owner.key} and ${o.key}`);
    }
    BY_TOKEN.set(token, o);
  }
}

/** True when `k` is a key in the roster — for narrowing strings from templates. */
export function isOrgKey(k: string): k is OrgKey {
  return BY_KEY.has(k as OrgKey);
}

/** The institution's record, or undefined when the key is not in the roster. */
export function orgByKey(key: OrgKey): Org | undefined {
  return BY_KEY.get(key);
}

/**
 * The institution behind any spelling of its acronym, in any of the three
 * languages ("IDB", "BID" → the same record). Undefined for anything else.
 */
export function orgByToken(token: string): Org | undefined {
  return BY_TOKEN.get(token);
}

/**
 * Acronym for the active language: `orgAcronym("eclac", "en")` → "ECLAC",
 * `orgAcronym("eclac", "es")` → "CEPAL". Falls back to the Spanish form, and
 * to the key itself if the roster does not know it — never returns "".
 */
export function orgAcronym(key: OrgKey, lang: Lang): string {
  const o = BY_KEY.get(key);
  if (!o) return key;
  if (lang === "en") return o.acronym_en || o.acronym;
  if (lang === "pt") return o.acronym_pt || o.acronym;
  return o.acronym;
}

/**
 * Full institutional name for the active language — the expansion behind the
 * acronym. Use it as the `title`/`aria-label` next to `orgAcronym`.
 */
export function orgName(key: OrgKey, lang: Lang): string {
  const o = BY_KEY.get(key);
  if (!o) return key;
  if (lang === "en") return o.name_en || o.name;
  if (lang === "pt") return o.name_pt || o.name;
  return o.name;
}

/**
 * Restate one acronym in the target language. Unknown tokens come back
 * unchanged, so this is safe to map over a list of mixed labels.
 */
export function localizeAcronym(token: string, lang: Lang): string {
  const o = BY_TOKEN.get(token);
  return o ? orgAcronym(o.key, lang) : token;
}

// Characters that make a longer word out of an acronym. Latin-1 accents are
// included so "Mercosul-Brasil" splits but "Mercosulão" does not match at all.
const WORDISH = "A-Za-z0-9\\u00C0-\\u024F";

/** Tokens the rewriter is allowed to act on (ambiguous forms excluded). */
const REWRITABLE = new Set(
  [...BY_TOKEN.keys()].filter(
    (token) => !(BY_TOKEN.get(token)?.ambiguous ?? []).includes(token),
  ),
);

// Matched greedily WITH any surrounding word characters, then accepted only when
// the whole match is exactly a known token. That is what keeps "CEPALSTAT" and
// "BIDLab" intact — they match longer than "CEPAL"/"BID" and so resolve to
// nothing. A lookbehind would read cleaner but is not safe on older Safari.
const REWRITE_RE = new RegExp(
  `[${WORDISH}]*(?:${[...REWRITABLE].sort((a, b) => b.length - a.length).join("|")})[${WORDISH}]*`,
  "g",
);

/**
 * Rewrite every institutional acronym inside `text` into its `lang` form:
 * `localizeAcronyms("Red ECLAC · 12 puertos", "es")` → "Red CEPAL · 12 puertos".
 *
 * Whole tokens only — a longer word that merely contains an acronym (CEPALSTAT,
 * the source key, is the one that bites) is left alone. Written for the baked
 * corpora whose titles carry the wrong language's acronym; a component should
 * call `orgAcronym` instead, since it knows which institution it is naming.
 */
export function localizeAcronyms(text: string, lang: Lang): string {
  if (!text) return text;
  return text.replace(REWRITE_RE, (match) => {
    const o = BY_TOKEN.get(match);
    return o ? orgAcronym(o.key, lang) : match;
  });
}
