/**
 * Ember deep links, one per country, with no 404s.
 *
 * Ember publishes a dedicated country page (`/countries-and-regions/<slug>/`)
 * for only a handful of LATAM countries. Every other slug 301-redirects to
 * `/page-not-found/`. Live probe on 2026-09-30: only ARG, BRA, CHL and MEX
 * resolved. The other 21 were page-not-found.
 *
 * For the countries without a page, we link to the Electricity Data Explorer
 * pre-filtered to the country. The explorer reads `?entity=<name>`
 * (URL key `entity` ← state `entities`) and `?data=<dataset>` from its bundle
 * (website-scripts/data-explorer/live/assets/index.js). An unknown entity
 * falls back to the explorer default, never to a 404. Entity names are Ember's
 * own `Area` labels from the yearly bulk CSV (the same file every Ember adapter
 * ingests).
 *
 * Re-probe with:
 *   curl -sL -o /dev/null -w '%{url_effective}\n' https://ember-energy.org/countries-and-regions/<slug>/
 * and add a country to EMBER_COUNTRY_PAGES only when it no longer lands on /page-not-found/.
 */

export const EMBER_URL_ROOT = "https://ember-energy.org/data/yearly-electricity-data/";
export const EMBER_EXPLORER = "https://ember-energy.org/data/electricity-data-explorer/";

/** Countries with a live Ember country page (probed 2026-09-30). */
export const EMBER_COUNTRY_PAGES: Record<string, string> = {
  ARG: "argentina",
  BRA: "brazil",
  CHL: "chile",
  MEX: "mexico",
};

/** Ember `Area` label per ISO3 (yearly_full_release_long_format.csv, 2026-09-30). */
export const EMBER_ENTITY: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belize", BOL: "Bolivia", BRA: "Brazil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "Dominican Republic (the)",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haiti",
  JAM: "Jamaica", MEX: "Mexico", NIC: "Nicaragua", PAN: "Panama", PER: "Peru",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Suriname", TTO: "Trinidad and Tobago",
  URY: "Uruguay", VEN: "Venezuela (Bolivarian Republic of)",
};

export type EmberDataset = "generation" | "emissions" | "capacity" | "demand";

/** Explorer dataset that holds the indicator behind a citation prefix. */
export function emberDatasetFor(prefix: string): EmberDataset {
  if (/^ember-(co2-intensity|power-co2)/.test(prefix)) return "emissions";
  if (/capacity/.test(prefix)) return "capacity";
  if (/demand/.test(prefix)) return "demand";
  return "generation";
}

/**
 * Most specific Ember URL that actually resolves for a country: the country
 * page when one exists, otherwise the explorer filtered to that country, and
 * the dataset landing only for an unknown ISO3.
 */
export function emberCountryUrl(iso3: string | undefined, dataset: EmberDataset = "generation"): string {
  const iso = iso3?.toUpperCase();
  if (!iso) return EMBER_URL_ROOT;
  const slug = EMBER_COUNTRY_PAGES[iso];
  if (slug) return `https://ember-energy.org/countries-and-regions/${slug}/`;
  const entity = EMBER_ENTITY[iso];
  if (!entity) return EMBER_URL_ROOT;
  return `${EMBER_EXPLORER}?data=${dataset}&entity=${encodeURIComponent(entity)}`;
}
