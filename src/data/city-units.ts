// city-units.ts — canonical roster for the CITY grain (parameter-cache-city).
//
// First cohort (Friday-review upgrade #2): the five LATAM anchor cities whose
// national statistical offices serve keyless, machine-readable, city-grain data.
// This registry plays the role src/data/adm1-units.ts plays for ADM1: the
// coverage gate (scripts/check-city-cells.ts) rejects any cell whose slug does
// not resolve here, and any future consumer resolves units from this module.
//
// Why a separate grain instead of new ADM1 rows: three of these cities (CDMX,
// CABA, Bogotá D.C.) coincide with an ADM1 unit, and São Paulo municipio would
// collide with the São Paulo STATE slug inside parameter-cache-adm1 — the ADM1
// store's slug `sao-paulo` is the state. A sibling store keeps both grains
// honest (see check-adm1-coverage R1: no orphan slugs in the ADM1 dir).
//
// Slugs are produced by the same slugify as the ADM1 drawer (NFD → strip
// accents → lowercase → non-alnum → "-"). Any divergence between this file and
// scripts/city-lib.ts#slugifyCity is a 404 in a future consumer.

export interface CityUnit {
  /** ISO3 of the country the city belongs to. */
  iso3: string;
  /** Canonical slug — filename key of parameter-cache-city/<ISO3>__<slug>.json. */
  slug: string;
  /** Display name exactly as the NSO publishes it. */
  name: string;
  /**
   * The administrative grain the NSO actually serves for this unit, in Spanish.
   * Kept honest: "entidad federativa (= ciudad)" states that CDMX data is
   * entidad-grain data that happens to BE the city, not a finer cut.
   */
  grain_es: string;
  /** The NSO's own geographic code for the unit (IBGE município, DIVIPOLA, …). */
  nso_code: string;
  /** Parent ADM1 unit code in src/data/adm1-units.ts (atlas linking). */
  adm1_code: string;
  /** True when the city and its parent ADM1 unit are the same jurisdiction. */
  coincides_with_adm1: boolean;
}

export const CITY_UNITS: CityUnit[] = [
  {
    iso3: "ARG",
    slug: "ciudad-autonoma-de-buenos-aires",
    name: "Ciudad Autónoma de Buenos Aires",
    grain_es: "jurisdicción (= ciudad)",
    nso_code: "02",
    adm1_code: "C",
    coincides_with_adm1: true,
  },
  {
    iso3: "BRA",
    slug: "sao-paulo",
    name: "São Paulo",
    grain_es: "municipio",
    nso_code: "3550308",
    adm1_code: "SP",
    coincides_with_adm1: false,
  },
  {
    iso3: "CHL",
    slug: "santiago",
    name: "Santiago",
    grain_es: "región metropolitana",
    nso_code: "13",
    adm1_code: "RM",
    coincides_with_adm1: true,
  },
  {
    iso3: "COL",
    slug: "bogota-d-c",
    name: "Bogotá D.C.",
    grain_es: "distrito capital (= municipio)",
    nso_code: "11001",
    adm1_code: "DC",
    coincides_with_adm1: true,
  },
  {
    iso3: "MEX",
    slug: "ciudad-de-mexico",
    name: "Ciudad de México",
    grain_es: "entidad federativa (= ciudad)",
    nso_code: "09",
    adm1_code: "CMX",
    coincides_with_adm1: true,
  },
];

export const CITY_BY_ISO3: Record<string, CityUnit[]> = CITY_UNITS.reduce(
  (acc, u) => ((acc[u.iso3] ??= []).push(u), acc),
  {} as Record<string, CityUnit[]>,
);

export function findCityUnit(iso3: string, slug: string): CityUnit | undefined {
  return CITY_UNITS.find((u) => u.iso3 === iso3 && u.slug === slug);
}
