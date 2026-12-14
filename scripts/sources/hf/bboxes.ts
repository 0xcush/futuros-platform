/**
 * Tight-ish country bboxes (west, south, east, north) for FIRMS /api/area.
 * Country CSV endpoints returned HTTP 400 on 24 Aug 2026; bbox is the live path.
 * Overlap at borders can double-count a hotspot — documented as geo_method=bbox.
 */
import type { Iso3 } from "../lib";

export const GEO_METHOD_BBOX = "bbox";

export interface CountryBbox {
  iso3: Iso3;
  west: number;
  south: number;
  east: number;
  north: number;
}

export const COUNTRY_BBOXES: readonly CountryBbox[] = [
  { iso3: "ARG", west: -73.6, south: -55.1, east: -53.6, north: -21.8 },
  { iso3: "BLZ", west: -89.3, south: 15.8, east: -87.4, north: 18.5 },
  { iso3: "BOL", west: -69.7, south: -22.9, east: -57.5, north: -9.7 },
  { iso3: "BRA", west: -74.0, south: -33.8, east: -34.7, north: 5.3 },
  { iso3: "CHL", west: -75.7, south: -56.0, east: -66.3, north: -17.5 },
  { iso3: "COL", west: -79.1, south: -4.3, east: -66.8, north: 13.5 },
  { iso3: "CRI", west: -86.0, south: 8.0, east: -82.5, north: 11.3 },
  { iso3: "CUB", west: -85.0, south: 19.8, east: -74.1, north: 23.3 },
  { iso3: "DOM", west: -72.1, south: 17.5, east: -68.3, north: 19.9 },
  { iso3: "ECU", west: -81.1, south: -5.0, east: -75.2, north: 1.5 },
  { iso3: "GTM", west: -92.3, south: 13.7, east: -88.2, north: 17.8 },
  { iso3: "GUY", west: -61.4, south: 1.2, east: -56.5, north: 8.6 },
  { iso3: "HND", west: -89.4, south: 12.9, east: -83.1, north: 16.5 },
  { iso3: "HTI", west: -74.5, south: 18.0, east: -71.6, north: 20.1 },
  { iso3: "JAM", west: -78.4, south: 17.7, east: -76.2, north: 18.6 },
  { iso3: "MEX", west: -117.1, south: 14.5, east: -86.7, north: 32.7 },
  { iso3: "NIC", west: -87.7, south: 10.7, east: -82.6, north: 15.0 },
  { iso3: "PAN", west: -83.1, south: 7.2, east: -77.2, north: 9.7 },
  { iso3: "PER", west: -81.4, south: -18.4, east: -68.7, north: 0.0 },
  { iso3: "PRY", west: -62.7, south: -27.6, east: -54.2, north: -19.3 },
  { iso3: "SLV", west: -90.2, south: 13.1, east: -87.7, north: 14.5 },
  { iso3: "SUR", west: -58.1, south: 1.8, east: -53.9, north: 6.0 },
  { iso3: "TTO", west: -61.9, south: 10.0, east: -60.5, north: 11.4 },
  { iso3: "URY", west: -58.5, south: -35.0, east: -53.1, north: -30.1 },
  { iso3: "VEN", west: -73.4, south: 0.6, east: -59.8, north: 12.2 },
] as const;

export function bboxPath(b: CountryBbox): string {
  return `${b.west},${b.south},${b.east},${b.north}`;
}
