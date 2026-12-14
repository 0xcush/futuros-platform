/**
 * VIIRS / OpenGeoHub Zenodo — annual country mean night-light radiance.
 */
import { srcMeta, type SourceModule } from "./_shared";

export const SOURCES: SourceModule["SOURCES"] = {
  VIIRS_NTL: srcMeta({
    key: "VIIRS_NTL",
    acronym: "VIIRS NTL",
    full: "VIIRS nighttime lights · country mean annual radiance (OpenGeoHub Zenodo)",
    agency: "OpenGeoHub / NOAA VNL V2 lineage (Elvidge et al.)",
    jurisdiction: "Global mosaics · Futuros zonal mean for 25 LAC ISO3",
    url_root: "https://zenodo.org/records/17294744",
    cadence:
      "Composites anuales 2012–2024 en Zenodo; Futuros publica media zonal por país. Años pre-2012 extrapolados del depósito se excluyen.",
    cadence_en:
      "Annual 2012–2024 composites on Zenodo; Futuros publishes country zonal means. Pre-2012 extrapolated years in the deposit are excluded.",
    cadence_pt:
      "Compósitos anuais 2012–2024 no Zenodo; a Futuros publica médias zonais por país. Anos pré-2012 extrapolados do depósito são excluídos.",
    methodology:
      "Media de radiancia sobre el polígono Natural Earth de cada ISO3 a partir de los COG anuales nightlights.average_viirs (doi:10.5281/zenodo.17294744), linaje VNL V2. Píxeles <0 = nodata. 2012–2021 usan encoding OpenLandMap 0–2000 y se dividen por 10 para alinear con 2022–2024 (unidades nativas). No se convierte a PIB: el IMF WP 2022/109 es elasticidad de tasas de crecimiento, no beta de niveles. Snapshot versionado en scripts/sources/gap/wave-e/data/.",
    methodology_en:
      "Mean radiance over each ISO3 Natural Earth polygon from annual nightlights.average_viirs COGs (doi:10.5281/zenodo.17294744), VNL V2 lineage. Pixels <0 = nodata. 2012–2021 OpenLandMap 0–2000 encoding is ÷10 to align with 2022–2024 native units. No GDP conversion: IMF WP 2022/109 is a growth-rate elasticity, not a level beta. Versioned snapshot under scripts/sources/gap/wave-e/data/.",
    methodology_pt:
      "Média de radiância sobre o polígono Natural Earth de cada ISO3 a partir dos COGs anuais nightlights.average_viirs (doi:10.5281/zenodo.17294744), linhagem VNL V2. Pixels <0 = nodata. 2012–2021 usam encoding OpenLandMap 0–2000 e dividem-se por 10 para alinhar com 2022–2024 (unidades nativas). Sem conversão para PIB: o IMF WP 2022/109 é elasticidade de taxas de crescimento, não beta de níveis. Snapshot versionado em scripts/sources/gap/wave-e/data/.",
    tier: "secondary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["viirs-ntl-mean-", "VIIRS_NTL"],
  ["viirs-ntl-", "VIIRS_NTL"],
];
