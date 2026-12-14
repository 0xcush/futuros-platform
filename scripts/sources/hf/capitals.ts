/**
 * One capital / administrative seat per Atlas ISO3, labelled
 * geo_method=capital_point. CRI is the live-verified POWER point
 * (9.93, -84.09) from 24 Aug 2026. Other seats are the conventional
 * national capitals (La Paz for BOL, the administrative seat).
 */
import { ISO3_COUNTRIES, type Iso3 } from "../lib";

export const GEO_METHOD_CAPITAL = "capital_point";

export interface CapitalPoint {
  iso3: Iso3;
  name: string;
  lat: number;
  lon: number;
  geo_method: typeof GEO_METHOD_CAPITAL;
}

export const CAPITAL_POINTS: readonly CapitalPoint[] = [
  { iso3: "ARG", name: "Buenos Aires", lat: -34.60, lon: -58.38, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "BLZ", name: "Belmopan", lat: 17.25, lon: -88.77, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "BOL", name: "La Paz", lat: -16.50, lon: -68.15, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "BRA", name: "Brasília", lat: -15.79, lon: -47.88, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "CHL", name: "Santiago", lat: -33.45, lon: -70.67, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "COL", name: "Bogotá", lat: 4.71, lon: -74.07, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "CRI", name: "San José", lat: 9.93, lon: -84.09, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "CUB", name: "La Habana", lat: 23.13, lon: -82.38, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "DOM", name: "Santo Domingo", lat: 18.49, lon: -69.93, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "ECU", name: "Quito", lat: -0.18, lon: -78.47, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "GTM", name: "Guatemala", lat: 14.63, lon: -90.51, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "GUY", name: "Georgetown", lat: 6.80, lon: -58.16, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "HND", name: "Tegucigalpa", lat: 14.08, lon: -87.21, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "HTI", name: "Port-au-Prince", lat: 18.54, lon: -72.34, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "JAM", name: "Kingston", lat: 17.97, lon: -76.79, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "MEX", name: "Ciudad de México", lat: 19.43, lon: -99.13, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "NIC", name: "Managua", lat: 12.14, lon: -86.25, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "PAN", name: "Ciudad de Panamá", lat: 8.98, lon: -79.52, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "PER", name: "Lima", lat: -12.05, lon: -77.04, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "PRY", name: "Asunción", lat: -25.28, lon: -57.64, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "SLV", name: "San Salvador", lat: 13.69, lon: -89.19, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "SUR", name: "Paramaribo", lat: 5.85, lon: -55.20, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "TTO", name: "Port of Spain", lat: 10.66, lon: -61.51, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "URY", name: "Montevideo", lat: -34.90, lon: -56.19, geo_method: GEO_METHOD_CAPITAL },
  { iso3: "VEN", name: "Caracas", lat: 10.48, lon: -66.90, geo_method: GEO_METHOD_CAPITAL },
] as const;

const BY_ISO = new Map(CAPITAL_POINTS.map((p) => [p.iso3, p]));

export function capitalFor(iso3: string): CapitalPoint | undefined {
  return BY_ISO.get(iso3 as Iso3);
}

/** Compile-time: the table covers every Atlas ISO3 exactly once. */
export function assertCapitalCoverage(): void {
  if (CAPITAL_POINTS.length !== ISO3_COUNTRIES.length) {
    throw new Error(`capital table has ${CAPITAL_POINTS.length} rows, Atlas has ${ISO3_COUNTRIES.length}`);
  }
  for (const iso of ISO3_COUNTRIES) {
    if (!BY_ISO.has(iso)) throw new Error(`missing capital for ${iso}`);
  }
}
