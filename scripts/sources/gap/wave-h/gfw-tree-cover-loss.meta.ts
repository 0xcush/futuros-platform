import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * Global Forest Watch · UMD Hansen annual tree cover loss (wave H).
 *
 * New key GFW_TCL. The prefixes are deliberately specific (gfw-tcl-,
 * gfw-tclpct-, gfw-tclemis-, gfw-primloss-): a bare "gfw-" rule would re-route
 * the older gfw-forest / gfw-fires archetype citations, and a bare "gfw"
 * citation_prefix would let ingest prune them.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  GFW_TCL: srcMeta({
    key: "GFW_TCL",
    acronym: "GFW TCL",
    full: "Global Forest Watch · Tree Cover Loss (University of Maryland, Hansen et al.)",
    agency: "World Resources Institute (Global Forest Watch) / University of Maryland GLAD",
    jurisdiction: "Global (25 de 25 países Futuros; bosque primario en 23)",
    url_root: "https://www.globalforestwatch.org/",
    cadence: "Anual (serie 2001-2025; el nuevo año UMD se publica hacia abril).",
    cadence_en: "Annual (series 2001-2025; the new UMD year is released around April).",
    cadence_pt: "Anual (série 2001-2025; o novo ano UMD é publicado por volta de abril).",
    methodology:
      "Pérdida bruta de cobertura arbórea detectada con Landsat (UMD/Hansen), agregada por país por la API de datos de GFW (gadm__tcl__iso_change) con el umbral de dosel de 30%, el valor por defecto de GFW. Futuros ingiere hectáreas perdidas por año, la pérdida dentro del bosque primario húmedo tropical (desde 2002), las emisiones brutas asociadas (Mt CO2e) y la pérdida como % de la extensión arbórea del año 2000. Es pérdida BRUTA, no deforestación neta: incluye incendios, huracanes y rotación de plantaciones, y no descuenta regeneración. Países sin bosque primario (Chile, Uruguay) no reciben esa serie; nada se imputa. Licencia CC BY 4.0.",
    methodology_en:
      "Gross tree cover loss detected from Landsat (UMD/Hansen), aggregated by country by the GFW Data API (gadm__tcl__iso_change) at the 30% canopy threshold, GFW's default. Futuros ingests hectares lost per year, loss inside humid tropical primary forest (from 2002), the associated gross emissions (Mt CO2e) and loss as a % of 2000 tree cover extent. It is GROSS loss, not net deforestation: it includes fire, hurricanes and plantation rotation, and does not net out regrowth. Countries with no primary forest (Chile, Uruguay) get no such series; nothing is imputed. Licence CC BY 4.0.",
    methodology_pt:
      "Perda bruta de cobertura arbórea detectada por Landsat (UMD/Hansen), agregada por país pela API de dados do GFW (gadm__tcl__iso_change) com o limiar de dossel de 30%, o padrão do GFW. A Futuros ingere hectares perdidos por ano, a perda dentro da floresta primária tropical úmida (desde 2002), as emissões brutas associadas (Mt CO2e) e a perda como % da extensão arbórea de 2000. É perda BRUTA, não desmatamento líquido: inclui incêndios, furacões e rotação de plantações, e não desconta regeneração. Países sem floresta primária (Chile, Uruguai) não recebem essa série; nada é imputado. Licença CC BY 4.0.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["gfw-tclemis-", "GFW_TCL"],
  ["gfw-primloss-", "GFW_TCL"],
  ["gfw-tclpct-", "GFW_TCL"],
  ["gfw-tcl-", "GFW_TCL"],
];
