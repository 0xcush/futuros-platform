// Fallback geography taxonomy for the LATAM countries Futuros covers.
// Used when /api/geographies returns empty AND when MapPane needs synchronous
// access to centroid/bbox at first paint (before async fetch resolves).
//
// 25 countries match the canonical roster (db/seeds/geographies.snapshot.json).
// Centroid + bbox sourced from natural-earth approximations (year 2024).
// `states[]` is hydrated at module load from ADM1_BY_ISO3 (full ~455-row list
// generated from v2/geo/raw/gb_adm1_*.geojson via scripts/build-adm1-states.mjs).

export interface Geography {
  iso3: string;
  iso2: string;
  name: string;            // ES (default — keep for back-compat)
  name_en?: string;        // EN exonym
  name_pt?: string;        // PT exonym
  shortName?: string;      // ES
  shortName_en?: string;
  shortName_pt?: string;
  region: "cono-sur" | "andina" | "centroamerica" | "mexico" | "caribe" | "brasil";
  centroid: [number, number]; // [lon, lat]
  bbox: [number, number, number, number]; // [west, south, east, north]
  capital: string;         // ES (default)
  capital_en?: string;
  capital_pt?: string;
  population: number;       // 2024 est.
  states?: AdminUnit[];
}

export interface AdminUnit {
  code: string;             // ISO 3166-2 short (e.g., "SP" for BR-SP)
  name: string;
  centroid: [number, number];
  capital?: string;
  population_2024?: number; // most recent national-stat or Wikipedia estimate
  area_km2?: number;
  gdp_usd_b?: number;       // nominal GDP in USD billions, latest available
  futuros_tag?: string;     // slug pointer to a pilot/anchor/pillar that touches this region
}

export const COUNTRIES: Geography[] = [
  { iso3: "MEX", iso2: "MX", name: "México", name_en: "Mexico", name_pt: "México", region: "mexico", centroid: [-102.55, 23.63], bbox: [-118.4, 14.5, -86.7, 32.7], capital: "Ciudad de México", capital_en: "Mexico City", capital_pt: "Cidade do México", population: 130000000 },
  { iso3: "GTM", iso2: "GT", name: "Guatemala", name_en: "Guatemala", name_pt: "Guatemala", region: "centroamerica", centroid: [-90.23, 15.78], bbox: [-92.2, 13.7, -88.2, 17.8], capital: "Ciudad de Guatemala", capital_en: "Guatemala City", capital_pt: "Cidade da Guatemala", population: 17900000 },
  { iso3: "BLZ", iso2: "BZ", name: "Belice", name_en: "Belize", name_pt: "Belize", region: "centroamerica", centroid: [-88.49, 17.19], bbox: [-89.2, 15.9, -88.1, 18.5], capital: "Belmopán", capital_en: "Belmopan", capital_pt: "Belmópan", population: 410000 },
  { iso3: "HND", iso2: "HN", name: "Honduras", name_en: "Honduras", name_pt: "Honduras", region: "centroamerica", centroid: [-86.24, 14.65], bbox: [-89.4, 12.9, -83.1, 16.5], capital: "Tegucigalpa", capital_en: "Tegucigalpa", capital_pt: "Tegucigalpa", population: 10400000 },
  { iso3: "SLV", iso2: "SV", name: "El Salvador", name_en: "El Salvador", name_pt: "El Salvador", region: "centroamerica", centroid: [-88.91, 13.79], bbox: [-90.1, 13.1, -87.7, 14.4], capital: "San Salvador", capital_en: "San Salvador", capital_pt: "San Salvador", population: 6300000 },
  { iso3: "NIC", iso2: "NI", name: "Nicaragua", name_en: "Nicaragua", name_pt: "Nicarágua", region: "centroamerica", centroid: [-85.21, 12.86], bbox: [-87.7, 10.7, -83.1, 15.0], capital: "Managua", capital_en: "Managua", capital_pt: "Manágua", population: 6800000 },
  { iso3: "CRI", iso2: "CR", name: "Costa Rica", name_en: "Costa Rica", name_pt: "Costa Rica", region: "centroamerica", centroid: [-83.75, 9.75], bbox: [-85.9, 8.0, -82.5, 11.2], capital: "San José", capital_en: "San José", capital_pt: "San José", population: 5200000 },
  { iso3: "PAN", iso2: "PA", name: "Panamá", name_en: "Panama", name_pt: "Panamá", region: "centroamerica", centroid: [-80.12, 8.42], bbox: [-83.0, 7.2, -77.2, 9.7], capital: "Ciudad de Panamá", capital_en: "Panama City", capital_pt: "Cidade do Panamá", population: 4500000 },
  { iso3: "CUB", iso2: "CU", name: "Cuba", name_en: "Cuba", name_pt: "Cuba", region: "caribe", centroid: [-77.78, 21.52], bbox: [-84.9, 19.8, -74.1, 23.3], capital: "La Habana", capital_en: "Havana", capital_pt: "Havana", population: 11000000 },
  { iso3: "DOM", iso2: "DO", name: "República Dominicana", name_en: "Dominican Republic", name_pt: "República Dominicana", region: "caribe", centroid: [-70.16, 18.74], bbox: [-72.0, 17.5, -68.3, 19.9], capital: "Santo Domingo", capital_en: "Santo Domingo", capital_pt: "Santo Domingo", population: 11200000 },
  { iso3: "HTI", iso2: "HT", name: "Haití", name_en: "Haiti", name_pt: "Haiti", region: "caribe", centroid: [-72.29, 18.97], bbox: [-74.5, 18.0, -71.6, 20.1], capital: "Puerto Príncipe", capital_en: "Port-au-Prince", capital_pt: "Porto Príncipe", population: 11700000 },
  { iso3: "JAM", iso2: "JM", name: "Jamaica", name_en: "Jamaica", name_pt: "Jamaica", region: "caribe", centroid: [-77.30, 18.10], bbox: [-78.4, 17.7, -76.2, 18.5], capital: "Kingston", capital_en: "Kingston", capital_pt: "Kingston", population: 2800000 },
  { iso3: "TTO", iso2: "TT", name: "Trinidad y Tobago", name_en: "Trinidad and Tobago", name_pt: "Trinidad e Tobago", region: "caribe", centroid: [-61.27, 10.69], bbox: [-61.9, 10.0, -60.5, 11.4], capital: "Puerto España", capital_en: "Port of Spain", capital_pt: "Port of Spain", population: 1400000 },
  { iso3: "GUY", iso2: "GY", name: "Guyana", name_en: "Guyana", name_pt: "Guiana", region: "caribe", centroid: [-58.93, 4.86], bbox: [-61.4, 1.2, -56.5, 8.6], capital: "Georgetown", capital_en: "Georgetown", capital_pt: "Georgetown", population: 800000 },
  { iso3: "SUR", iso2: "SR", name: "Surinam", name_en: "Suriname", name_pt: "Suriname", region: "caribe", centroid: [-56.03, 3.92], bbox: [-58.1, 1.8, -54.0, 6.0], capital: "Paramaribo", capital_en: "Paramaribo", capital_pt: "Paramaribo", population: 600000 },
  { iso3: "COL", iso2: "CO", name: "Colombia", name_en: "Colombia", name_pt: "Colômbia", region: "andina", centroid: [-74.30, 4.57], bbox: [-79.0, -4.2, -66.9, 12.5], capital: "Bogotá", capital_en: "Bogotá", capital_pt: "Bogotá", population: 52000000 },
  { iso3: "VEN", iso2: "VE", name: "Venezuela", name_en: "Venezuela", name_pt: "Venezuela", region: "andina", centroid: [-66.59, 6.42], bbox: [-73.4, 0.7, -59.8, 12.2], capital: "Caracas", capital_en: "Caracas", capital_pt: "Caracas", population: 28800000 },
  { iso3: "ECU", iso2: "EC", name: "Ecuador", name_en: "Ecuador", name_pt: "Equador", region: "andina", centroid: [-78.18, -1.83], bbox: [-81.0, -5.0, -75.2, 1.5], capital: "Quito", capital_en: "Quito", capital_pt: "Quito", population: 18200000 },
  { iso3: "PER", iso2: "PE", name: "Perú", name_en: "Peru", name_pt: "Peru", region: "andina", centroid: [-75.02, -9.19], bbox: [-81.4, -18.4, -68.6, -0.0], capital: "Lima", capital_en: "Lima", capital_pt: "Lima", population: 34800000 },
  { iso3: "BOL", iso2: "BO", name: "Bolivia", name_en: "Bolivia", name_pt: "Bolívia", region: "andina", centroid: [-63.59, -16.29], bbox: [-69.6, -22.9, -57.5, -9.7], capital: "Sucre", capital_en: "Sucre", capital_pt: "Sucre", population: 12400000 },
  { iso3: "BRA", iso2: "BR", name: "Brasil", name_en: "Brazil", name_pt: "Brasil", region: "brasil", centroid: [-51.93, -14.24], bbox: [-73.99, -33.8, -34.8, 5.3], capital: "Brasília", capital_en: "Brasília", capital_pt: "Brasília", population: 215000000 },
  { iso3: "PRY", iso2: "PY", name: "Paraguay", name_en: "Paraguay", name_pt: "Paraguai", region: "cono-sur", centroid: [-58.44, -23.44], bbox: [-62.6, -27.6, -54.3, -19.3], capital: "Asunción", capital_en: "Asunción", capital_pt: "Assunção", population: 6800000 },
  { iso3: "URY", iso2: "UY", name: "Uruguay", name_en: "Uruguay", name_pt: "Uruguai", region: "cono-sur", centroid: [-55.77, -32.52], bbox: [-58.4, -34.9, -53.1, -30.1], capital: "Montevideo", capital_en: "Montevideo", capital_pt: "Montevidéu", population: 3400000 },
  { iso3: "ARG", iso2: "AR", name: "Argentina", name_en: "Argentina", name_pt: "Argentina", region: "cono-sur", centroid: [-63.62, -38.42], bbox: [-73.6, -55.1, -53.6, -21.8], capital: "Buenos Aires", capital_en: "Buenos Aires", capital_pt: "Buenos Aires", population: 46600000 },
  { iso3: "CHL", iso2: "CL", name: "Chile", name_en: "Chile", name_pt: "Chile", region: "cono-sur", centroid: [-71.54, -35.68], bbox: [-75.6, -56.0, -66.4, -17.5], capital: "Santiago", capital_en: "Santiago", capital_pt: "Santiago", population: 19600000 },
];

// Hydrate states[] for every country from the full ADM1 list (~455 rows total).
// Done once at module load so consumers can read country.states synchronously.
import { ADM1_BY_ISO3 } from "./adm1-units";
for (const c of COUNTRIES) {
  const units = ADM1_BY_ISO3[c.iso3];
  if (units && units.length > 0) c.states = units;
}

// Countries sorted alphabetically by Spanish display name — for dropdowns / pickers.
// COUNTRIES itself stays in geographic (north→south) order because the map and
// region-grouped UIs depend on it; selection menus should be A→Z for easy scanning.
export const COUNTRIES_ALPHA: Geography[] = [...COUNTRIES].sort((a, b) =>
  a.name.localeCompare(b.name, "es"),
);

export const LATAM_BBOX: [number, number, number, number] = [-118.4, -56.0, -34.8, 32.7];
export const LATAM_CENTER: [number, number] = [-65.0, -10.0];

export function countryByIso(iso3: string): Geography | undefined {
  return COUNTRIES.find((c) => c.iso3 === iso3);
}

/** Display-only name triplet for an ISO3 outside the covered roster. */
export interface ExtraCountryName {
  name: string;      // ES
  name_en: string;
  name_pt: string;
}

/**
 * Display-name fallback for ISO3 codes that appear in shipped data but are NOT
 * part of the 25-economy scope (50 persona cards rendered a
 * raw "BRB"/"BHS"/"USA"; the casos de éxito cards fell back to their Spanish
 * label in EN/PT).
 *
 * **This is a label roster, never a scope roster.** `COUNTRIES` stays at 25 —
 * every coverage claim, every "las 25 economías" string, every map, index and
 * ingest path reads COUNTRIES and must keep reading exactly 25. Adding a row
 * here only stops a code from rendering as a code; it grants no data coverage.
 *
 * Every entry is a code that actually occurs in `public/data/**` today:
 * BRB/BHS (CARICOM government rosters under `personas/`), USA/ESP (one regional
 * journalist and one multilateral lead), and the non-LATAM benchmarks used by
 * `cases/` and two pilot records. Do not pre-populate speculative codes.
 */
export const EXTRA_COUNTRY_NAMES: Record<string, ExtraCountryName> = {
  BRB: { name: "Barbados", name_en: "Barbados", name_pt: "Barbados" },
  BHS: { name: "Bahamas", name_en: "Bahamas", name_pt: "Bahamas" },
  USA: { name: "Estados Unidos", name_en: "United States", name_pt: "Estados Unidos" },
  ESP: { name: "España", name_en: "Spain", name_pt: "Espanha" },
  DNK: { name: "Dinamarca", name_en: "Denmark", name_pt: "Dinamarca" },
  EST: { name: "Estonia", name_en: "Estonia", name_pt: "Estônia" },
  FIN: { name: "Finlandia", name_en: "Finland", name_pt: "Finlândia" },
  GBR: { name: "Reino Unido", name_en: "United Kingdom", name_pt: "Reino Unido" },
  IND: { name: "India", name_en: "India", name_pt: "Índia" },
  ISR: { name: "Israel", name_en: "Israel", name_pt: "Israel" },
  KEN: { name: "Kenia", name_en: "Kenya", name_pt: "Quênia" },
  KOR: { name: "Corea del Sur", name_en: "South Korea", name_pt: "Coreia do Sul" },
  NOR: { name: "Noruega", name_en: "Norway", name_pt: "Noruega" },
  RWA: { name: "Ruanda", name_en: "Rwanda", name_pt: "Ruanda" },
  SGP: { name: "Singapur", name_en: "Singapore", name_pt: "Singapura" },
  TWN: { name: "Taiwán", name_en: "Taiwan", name_pt: "Taiwan" },
};

/** Out-of-roster display name for an ISO3, or undefined. Never widens scope. */
export function extraCountryByIso(iso3: string): ExtraCountryName | undefined {
  return EXTRA_COUNTRY_NAMES[iso3];
}
