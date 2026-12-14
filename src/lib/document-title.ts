import type { Lang } from "@/i18n/I18nProvider";
import { countryName } from "@/lib/localize-geo";
import { atlasIsoFromPath } from "@/lib/atlas-route";

/**
 * Per-route, per-locale `<title>`.
 *
 * There was no per-route title mechanism at all: one `useEffect([lang])` in
 * I18nProvider wrote `app.title` and nothing else ever touched `document.title`,
 * so all seven public routes shared one tab label in all three languages — on a
 * platform whose links are handed to partners and funders, and whose global
 * Share button pipes `document.title` straight into `navigator.share()`.
 *
 * This module is the pure half: pathname → i18n key. It is deliberately free of
 * React and of the router so the routing rule is unit-testable.
 *
 * Every key below already exists in es/en/pt (`scripts/check-i18n.mjs` gates
 * that), so no locale can fall back to another one's string.
 */

/**
 * Segment-prefix → i18n key for the section name.
 *
 * Matching is longest-first and segment-aware: `/indice` must not swallow
 * `/indices`, and `/pilotos/portfolio` must beat `/pilotos`. Detail routes
 * (`/pilotos/$slug`, `/personas/$id`, …) inherit their section's name, which is
 * the honest floor — a page that wants its record's name in the tab has to say
 * so itself, and none do today.
 */
const SECTION_KEYS: Record<string, string> = {
  "/pilotos/portfolio": "nav.pilots_portfolio",
  "/pilotos": "nav.pilots",
  "/personas/red": "nav.personas_red",
  "/personas": "nav.personas",
  "/comparar": "nav.comparar",
  "/inteligencia": "nav.inteligencia",
  // `/gobernanza` is the Spanish alias registered next to the English one; both prefixes
  // resolve to the same section name in each language.
  "/governance": "nav.governance",
  "/gobernanza": "nav.governance",
  "/enviar-piloto/cola": "nav.send_pilot_queue",
  "/enviar-piloto": "nav.send_pilot",
  "/estrategia": "nav.estrategia",
  "/casos": "nav.casos",
  "/colombia": "nav.colombia",
  "/mercados": "nav.mercados",
  "/chat": "nav.chat",
  "/pulso": "nav.pulso",
  "/foresight": "nav.foresight",
  "/investigacion": "nav.investigacion",
  "/investigacion/biblioteca": "nav.investigacion_biblioteca",
  "/biblioteca": "nav.biblioteca",
  "/economia-agi": "nav.economia_agi",
  "/prioridades": "nav.prioridades",
  "/percepcion": "nav.percepcion",
  "/horizonte-2035": "nav.horizonte_2035",
  "/explorar": "nav.explorar",
  "/indices": "nav.indices",
  "/indice": "nav.indice",
  "/correlaciones": "nav.correlaciones",
  "/similares": "nav.similares",
  "/movimientos": "nav.movimientos",
  "/calendario": "nav.calendario",
  "/briefing": "nav.briefing",
  "/linaje": "nav.linaje",
  "/incertidumbre": "nav.incertidumbre",
  "/diccionario": "nav.diccionario",
  "/simulaciones": "nav.simulaciones",
  "/convergencia": "nav.convergencia",
  "/triangulacion": "nav.triangulacion",
  "/inestabilidad": "nav.inestabilidad",
  "/soberania-computo": "nav.soberania",
  "/frontera": "nav.frontera",
  "/dependencia": "nav.dependencia",
  "/consenso": "nav.consenso",
  "/instituciones": "nav.instituciones",
  "/datos-abiertos": "nav.datos_abiertos",
  "/metodologia": "nav.metodologia",
  "/contribuir": "nav.contribuir",
  "/como-funciona": "nav.como_funciona",
  "/terminos": "nav.terminos",
  "/privacidad": "nav.privacidad",
  "/login": "routes-login.crumb",
  "/coaliciones": "nav.coaliciones",
  "/instrumentos": "nav.instrumentos",
  "/incrustar": "nav.incrustar",
  "/accion-climatica": "nav.accion_climatica",
  "/pilares": "nav.pilares",
  "/sala": "nav.sala",
  "/admin/buzon": "nav.buzon",
  "/resumen": "routes-inteligencia.tile_resumen_label",
  "/confianza": "routes-inteligencia.tile_confianza_label",
  "/ontologia": "routes-inteligencia.tile_ontologia_label",
  "/alertas": "routes-inteligencia.tile_alertas_label",
  "/deck": "nav.deck",
  "/asignadores": "routes-asignadores.tab",
};

const SECTION_PREFIXES = Object.keys(SECTION_KEYS).sort((a, b) => b.length - a.length);

/** Strips a trailing slash so `/pilotos/` and `/pilotos` resolve identically. */
function normalize(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) return pathname.slice(0, -1);
  return pathname;
}

/**
 * i18n key naming the section this pathname belongs to, or null when the route
 * has no entry (the caller then falls back to the platform title).
 */
export function sectionKeyFor(pathname: string): string | null {
  const p = normalize(pathname);
  for (const prefix of SECTION_PREFIXES) {
    if (p === prefix || p.startsWith(`${prefix}/`)) return SECTION_KEYS[prefix];
  }
  return null;
}

/**
 * The full `<title>` for a route in the reader's language.
 *
 * Brand first, matching the shell in `index.html` and the prerendered
 * per-language landings, so a tab strip full of Futuros pages stays scannable.
 * `/atlas/<iso>` names the country, because that URL is the thing people send
 * each other.
 */
export function documentTitleFor(
  pathname: string,
  lang: Lang,
  t: (key: string) => string,
): string {
  const brand = t("app.name");
  const iso = atlasIsoFromPath(pathname);
  if (iso) {
    const name = countryName(iso, lang);
    if (name) return `${brand} · ${name}`;
  }
  const key = sectionKeyFor(pathname);
  if (!key) return t("app.title");
  return `${brand} · ${t(key)}`;
}
