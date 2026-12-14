// Pure localization helpers for geography + parameter display names.
//
// COUNTRIES (src/data/geographies.ts) and PARAMETERS (src/data/parameters.ts)
// carry Spanish as the default `name`/`short`/`capital`, plus optional
// `*_en` / `*_pt` translations. These helpers resolve the right string for the
// active language and fall back to the Spanish default when a translation is
// missing — so the UI never shows an empty label.
//
// No React, no side effects. Get `lang` from useLang() in I18nProvider and pass
// it in; never import these into the data modules (would create a cycle).

import { countryByIso, extraCountryByIso, type Geography } from "@/data/geographies";
import { paramBySlug, type Parameter } from "@/data/parameters";
import type { Lang } from "@/i18n/I18nProvider";

/** Pick the language-specific field on a country, falling back to ES default. */
function pickCountry(
  c: Geography | undefined,
  lang: Lang,
  en: keyof Geography,
  pt: keyof Geography,
  base: keyof Geography,
): string {
  if (!c) return "";
  const fallback = (c[base] as string) ?? "";
  if (lang === "en") return (c[en] as string | undefined) || fallback;
  if (lang === "pt") return (c[pt] as string | undefined) || fallback;
  return fallback;
}

/**
 * Pick the language-specific field on an eje, falling back to the ES default and
 * then — when the slug resolves to no record at all — to the slug itself.
 *
 * Returning "" for an unknown slug is what made `paramShort` blank whole chips
 *, so every call site had to remember a `|| slug` guard. The
 * accessor now carries that guard: an unrecognized slug renders as the raw slug,
 * which is ugly and immediately diagnosable, never invisible.
 */
function pickParam(
  p: Parameter | undefined,
  slug: string,
  lang: Lang,
  en: keyof Parameter,
  pt: keyof Parameter,
  base: keyof Parameter,
): string {
  if (!p) return slug;
  const fallback = (p[base] as string) ?? slug;
  if (lang === "en") return (p[en] as string | undefined) || fallback;
  if (lang === "pt") return (p[pt] as string | undefined) || fallback;
  return fallback;
}

/**
 * Localized country name for an ISO3 (ES fallback).
 *
 * Resolves against the 25-economy roster first, then the out-of-roster display
 * names (`EXTRA_COUNTRY_NAMES`) so codes that legitimately appear in the data —
 * BRB/BHS government rosters, the non-LATAM benchmark cases — never render as a
 * bare ISO code.
 *
 * Returns "" for a code in neither roster, on purpose: several call sites carry
 * a better local fallback (a case study's own Spanish label, the ISO code
 * itself) and would lose it if this returned the code.
 */
export function countryName(iso3: string, lang: Lang): string {
  const c = countryByIso(iso3);
  if (c) return pickCountry(c, lang, "name_en", "name_pt", "name");
  const extra = extraCountryByIso(iso3);
  if (!extra) return "";
  if (lang === "en") return extra.name_en || extra.name;
  if (lang === "pt") return extra.name_pt || extra.name;
  return extra.name;
}

/** Localized capital city for an ISO3 (ES fallback). */
export function capitalName(iso3: string, lang: Lang): string {
  return pickCountry(countryByIso(iso3), lang, "capital_en", "capital_pt", "capital");
}

/**
 * Localized full name of an eje ("Trabajo y Economía" / "Work and Economy").
 * Use for filter options, headings and anywhere the eje is named in prose.
 */
export function paramName(slug: string, lang: Lang): string {
  return pickParam(paramBySlug(slug), slug, lang, "name_en", "name_pt", "name");
}

/**
 * Localized one-line descriptor of an eje ("Empleo, productividad, formalidad").
 * Use as a sublabel under the name — it describes the eje, it does not name it.
 */
export function paramShort(slug: string, lang: Lang): string {
  return pickParam(paramBySlug(slug), slug, lang, "short_en", "short_pt", "short");
}

/**
 * Localized 1-word form of an eje ("Economía" / "Economy"). Use where a full
 * name would wrap or truncate: persona/pilot chips, radar vertices, table
 * headers, dense mobile rows.
 */
export function paramAbbrev(slug: string, lang: Lang): string {
  return pickParam(paramBySlug(slug), slug, lang, "abbrev_en", "abbrev_pt", "abbrev");
}

/**
 * Generic localized-field resolver with ES fallback.
 *
 * Given any record carrying a Spanish base field `base` plus optional
 * `${base}_en` / `${base}_pt` siblings, return the string for the active
 * language, falling back to the Spanish base (then "") when a translation is
 * absent. Stays data-agnostic — never imports the data/registry modules.
 */
export function pickLocalized<T extends object>(
  obj: T | undefined,
  base: string,
  lang: Lang,
): string {
  if (!obj) return "";
  const rec = obj as Record<string, unknown>;
  const fb = (rec[base] as string) ?? "";
  if (lang === "en") return (rec[base + "_en"] as string) || fb;
  if (lang === "pt") return (rec[base + "_pt"] as string) || fb;
  return fb;
}

/**
 * Same idea for records whose Spanish lives in an explicitly suffixed `${base}_es`
 * rather than an unsuffixed base field — signals (`claim_es`), forecasts
 * (`prediction_es`) and the analytic indices (`label_es`) are all shaped that way.
 *
 * Kept separate from pickLocalized rather than folded into it: a record with BOTH
 * `label` and `label_es` would otherwise resolve ambiguously, and these two families
 * are large enough that guessing wrong is worse than one extra function.
 */
export function pickSuffixed<T extends object>(
  obj: T | undefined,
  base: string,
  lang: Lang,
): string {
  if (!obj) return "";
  const rec = obj as Record<string, unknown>;
  const fb = (rec[base + "_es"] as string) ?? "";
  if (lang === "en") return (rec[base + "_en"] as string) || fb;
  if (lang === "pt") return (rec[base + "_pt"] as string) || fb;
  return fb;
}
