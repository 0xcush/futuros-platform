/**
 * VIIRS night-lights — country mean annual radiance (2012–2024).
 *
 * Snapshot baked from OpenGeoHub Zenodo annual COGs (doi:10.5281/zenodo.17294744),
 * VNL V2 lineage (Elvidge et al. 2021). Pre-2012 logistic extrapolations in that
 * deposit are excluded. 2012–2021 OpenLandMap 0–2000 encoding is ÷10 so the
 * series matches 2022–2024 native units. No GDP conversion — IMF WP 2022/109 is
 * a growth-rate elasticity, not a level beta.
 *
 * Rebuild: `python3 scripts/bake-viirs-country-mean.py` (needs rasterio).
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Adapter,
  type IndicatorData,
  type SeriesPoint,
  ISO3_COUNTRIES,
  toSeries,
} from "../../lib";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT = path.join(
  HERE,
  "data/viirs-country-mean-radiance-2012-2024.json",
);
const ZENODO_FILE_2024 =
  "https://zenodo.org/records/17294744/files/nightlights.average_viirs.v21_m_500m_s_20240101_20241231_go_epsg4326_v20250904.tif";

interface Snap {
  scores: Record<string, Record<string, number>>;
  method?: string;
  scale_note?: string;
}

export const adapterViirsNtlMean: Adapter = {
  name: "VIIRS · country mean night-light radiance (2012–2024)",
  run: async () => {
    if (!existsSync(SNAPSHOT)) {
      console.warn("  [viirs-ntl] missing snapshot JSON");
      return [];
    }
    const snap = JSON.parse(readFileSync(SNAPSHOT, "utf8")) as Snap;
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const iso of ISO3_COUNTRIES) {
      const byYear = snap.scores[iso];
      if (!byYear) continue;
      const pts = Object.entries(byYear).map(([y, value]) => ({
        year: parseInt(y, 10),
        value,
      }));
      const series = toSeries(pts);
      if (series.length >= 2) byCountry.set(iso, series);
    }
    if (byCountry.size === 0) {
      console.warn("  [viirs-ntl] no geos");
      return [];
    }
    console.log(
      `  [viirs-ntl] ${byCountry.size} geos · mean radiance 2012–2024` +
        (snap.scale_note ? ` (${snap.scale_note})` : ""),
    );
    const out: IndicatorData = {
      spec: {
        id: "viirs_ntl_mean_radiance",
        label_es: "Radiancia media nocturna VIIRS (media país)",
        label_en: "VIIRS night-light mean radiance (country mean)",
        unit: "nW/cm²/sr (escala VNL)",
        good_direction: "neutral",
        pillars: ["trabajo-economia", "innovacion-soberania-tecnologica"],
        source_key: "VIIRS_NTL",
        source_name:
          "OpenGeoHub / Zenodo · annual VIIRS mean radiance (VNL V2 lineage)",
        citation_prefix: "viirs-ntl-mean",
        source_url: () => ZENODO_FILE_2024,
      },
      byCountry,
    };
    return [out];
  },
};
