import { srcMeta, type SourceModule } from "../../../src/lib/gap-sources-e/_shared";

/**
 * Chile SII · Estadísticas de Empresas. Single-country source, baked as ADM1
 * time series (scripts/bake-adm1-sii-empresas.ts), not as a country_series gap
 * adapter. Citation ids: sii-empresas-<metric>-chl-<year>.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  SII_CHL: srcMeta({
    key: "SII_CHL",
    acronym: "SII",
    full: "Servicio de Impuestos Internos · Estadísticas de Empresas",
    agency: "Servicio de Impuestos Internos (SII), Gobierno de Chile",
    jurisdiction: "Chile (16 regiones)",
    url_root: "https://www.sii.cl/sobre_el_sii/estadisticas_de_empresas.html",
    cadence: "Anual por año comercial (año comercial 2024 publicado en octubre de 2025).",
    cadence_en: "Annual by commercial year (commercial year 2024 published in October 2025).",
    cadence_pt: "Anual por ano comercial (ano comercial 2024 publicado em outubro de 2025).",
    methodology:
      "Estadísticas agregadas que el SII construye con las declaraciones tributarias de los contribuyentes identificados como empresa: número de empresas, ventas en UF y trabajadores dependientes informados (por género), por año comercial, tramo de ventas y región. Futuros toma la tabla PUB_TRAM5_REG (5 tramos por región, 2005 en adelante) y publica dos series regionales: número de empresas y participación femenina en trabajadores dependientes. La región es la del domicilio o casa matriz de la empresa, no la del lugar de trabajo, lo que sobrerrepresenta a la Región Metropolitana. Se excluye la fila Sin Información; el total nacional es la suma de las 16 regiones. Sin imputación.",
    methodology_en:
      "Aggregate statistics the SII builds from the tax returns of taxpayers identified as firms: number of firms, sales in UF and reported dependent workers (by gender), by commercial year, sales band and region. Futuros takes table PUB_TRAM5_REG (5 bands by region, 2005 onward) and publishes two regional series: number of firms and women's share of dependent workers. The region is the firm's domicile or head office, not the workplace, which over-represents the Metropolitan Region. The 'Sin Información' row is excluded; the national total is the sum of the 16 regions. No imputation.",
    methodology_pt:
      "Estatísticas agregadas que o SII constrói a partir das declarações tributárias dos contribuintes identificados como empresa: número de empresas, vendas em UF e trabalhadores dependentes informados (por gênero), por ano comercial, faixa de vendas e região. A Futuros usa a tabela PUB_TRAM5_REG (5 faixas por região, desde 2005) e publica duas séries regionais: número de empresas e participação feminina entre trabalhadores dependentes. A região é a do domicílio ou matriz da empresa, não a do local de trabalho, o que sobrerrepresenta a Região Metropolitana. A linha Sin Información é excluída; o total nacional é a soma das 16 regiões. Sem imputação.",
    tier: "primary",
    license: "open",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["sii-empresas-", "SII_CHL"]];
