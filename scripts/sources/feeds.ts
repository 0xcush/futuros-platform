/**
 * Curated RSS/Atom feed allowlist for the `rss` document provider.
 *
 * Free-first, fair-use: we read public RSS/Atom feeds and store headline + lede
 * + link only (never full article bodies). Feeds are keyed by ISO3. `tier`
 * drives ranking and which source tile renders:
 *   - primary    → official government / ministry / statistics gazettes
 *   - secondary  → national quality press / wire services
 *
 * `lang` is the feed's default language (overridden by per-item detection where
 * useful). Add a feed = one row here; the provider picks it up automatically.
 *
 * Discovery pattern for adding more: most LATAM dailies run Arc XP
 * (`/arc/outboundfeeds/rss/`) or expose `/rss`, `/feed`, `/rss.xml`.
 */

import type { DocLang, SourceTier } from "./lib";

export interface FeedDef {
  url: string;
  name: string;
  tier: SourceTier;
  lang: DocLang;
}

/** iso3 → curated feeds. Coverage is deepest for the largest media markets. */
export const FEEDS_BY_COUNTRY: Record<string, FeedDef[]> = {
  BRA: [
    { url: "https://agenciabrasil.ebc.com.br/rss/geral/feed.xml", name: "Agência Brasil", tier: "primary", lang: "pt" },
    { url: "https://www.gov.br/pt-br/noticias/rss.xml", name: "gov.br — Notícias", tier: "primary", lang: "pt" },
    { url: "https://feeds.folha.uol.com.br/poder/rss091.xml", name: "Folha de S.Paulo — Poder", tier: "secondary", lang: "pt" },
    { url: "https://feeds.folha.uol.com.br/mercado/rss091.xml", name: "Folha de S.Paulo — Mercado", tier: "secondary", lang: "pt" },
    { url: "https://g1.globo.com/rss/g1/", name: "G1 — Globo", tier: "secondary", lang: "pt" },
  ],
  MEX: [
    // gob.mx dropped 2026-07-28: serves a Cloudflare challenge page, never a feed.
    { url: "https://www.eluniversal.com.mx/arc/outboundfeeds/rss/?outputType=xml", name: "El Universal", tier: "secondary", lang: "es" },
    { url: "https://www.jornada.com.mx/rss/edicion.xml", name: "La Jornada", tier: "secondary", lang: "es" },
  ],
  ARG: [
    { url: "https://www.infobae.com/arc/outboundfeeds/rss/?outputType=xml", name: "Infobae", tier: "secondary", lang: "es" },
    { url: "https://www.clarin.com/rss/lo-ultimo/", name: "Clarín", tier: "secondary", lang: "es" },
    { url: "https://www.lanacion.com.ar/arc/outboundfeeds/rss/", name: "La Nación", tier: "secondary", lang: "es" },
  ],
  COL: [
    { url: "https://www.eltiempo.com/rss/colombia.xml", name: "El Tiempo", tier: "secondary", lang: "es" },
    // El Espectador dropped 2026-07-28: rss.xml, /feed/, /rss/ and the Arc
    // outputType form all 404. Needs rediscovery before it can be re-added.
  ],
  CHL: [
    // Emol dropped 2026-07-28: 302s to an HTML index, never a feed.
    { url: "https://www.latercera.com/arc/outboundfeeds/rss/?outputType=xml", name: "La Tercera", tier: "secondary", lang: "es" },
    // BioBioChile dropped 2026-07-28: rss.xml, /feed, /rss/portada.xml, /rss/nacional.xml all 404.
  ],
  PER: [
    { url: "https://elcomercio.pe/arcio/rss/", name: "El Comercio (Perú)", tier: "secondary", lang: "es" },
  ],
  URY: [
    { url: "https://www.elpais.com.uy/rss/", name: "El País (Uruguay)", tier: "secondary", lang: "es" },
  ],
  ECU: [
    { url: "https://www.elcomercio.com/feed", name: "El Comercio (Ecuador)", tier: "secondary", lang: "es" },
  ],
  CRI: [
    { url: "https://www.nacion.com/arc/outboundfeeds/rss/?outputType=xml", name: "La Nación (Costa Rica)", tier: "secondary", lang: "es" },
  ],
  // Gap-country coverage (live-verified RSS 2026-07-01). Widens the document
  // layer beyond the largest media markets — parity with WorldMonitor's
  // Latin-America feed set (Infobae/Primicias/InSight Crime).
  BOL: [
    { url: "https://www.lostiempos.com/rss/portada", name: "Los Tiempos", tier: "secondary", lang: "es" },
  ],
  GTM: [
    { url: "https://www.prensalibre.com/feed/", name: "Prensa Libre", tier: "secondary", lang: "es" },
  ],
  VEN: [
    { url: "https://efectococuyo.com/feed/", name: "Efecto Cocuyo", tier: "secondary", lang: "es" },
  ],
  DOM: [
    { url: "https://www.diariolibre.com/rss/portada.xml", name: "Diario Libre", tier: "secondary", lang: "es" },
  ],
};

/**
 * Regional / pan-LATAM feeds that apply to every country (filtered later by
 * keyword + country mention). Used as a supplement, lower priority.
 */
export const REGIONAL_FEEDS: FeedDef[] = [
  { url: "https://en.mercopress.com/rss/", name: "MercoPress", tier: "secondary", lang: "en" },
  // InSight Crime — the reference outlet on organized crime & citizen security
  // across LATAM (WorldMonitor curates it in its Latin-America feed set). Feeds
  // the `seguridad` narrative layer; snippet+link only, cite-only per its license.
  { url: "https://insightcrime.org/feed/", name: "InSight Crime", tier: "secondary", lang: "en" },
];

/**
 * Outlet domain → tier overrides for providers (GDELT/Exa) that return arbitrary
 * domains. Anything `.gob`/`.gov`/official is treated as primary at fetch time;
 * this map upgrades known quality outlets above the "secondary" default.
 */
export const OUTLET_TIER: Record<string, SourceTier> = {
  "agenciabrasil.ebc.com.br": "primary",
  "gov.br": "primary",
  "gob.mx": "primary",
  "folha.uol.com.br": "secondary",
  "g1.globo.com": "secondary",
  "eluniversal.com.mx": "secondary",
  "jornada.com.mx": "secondary",
  "infobae.com": "secondary",
  "clarin.com": "secondary",
  "lanacion.com.ar": "secondary",
  "eltiempo.com": "secondary",
  "elespectador.com": "secondary",
  "emol.com": "secondary",
  "latercera.com": "secondary",
  "biobiochile.cl": "secondary",
  "mercopress.com": "secondary",
};
