/**
 * ClimateSERV country-layer featureids.
 * CRI=49 was dumped live on 24 Aug 2026 via WMS GetFeatureInfo at (9.93, -84.09).
 * Remaining ids are filled at ingest by dumpCountryFeatureIds(); this seed
 * keeps CRI runnable if the WMS dump is down.
 */
export const CHIRPS_FEATURE_ID_SEED: Readonly<Record<string, string>> = {
  CRI: "49",
};
