import { srcMeta, type SourceModule } from "./_shared";

/**
 * JRC EDGAR — Emissions Database for Global Atmospheric Research, the European
 * Commission's own bottom-up greenhouse-gas inventory (release EDGAR_2024_GHG,
 * octubre 2024, 1970-2023). Third independent leg beside Climate Watch (CAIT,
 * built on national self-reporting) and Climate TRACE (satellite inversion):
 * EDGAR is what the EU and the IPCC cite, and the only one of the three that
 * gives Futuros the IPCC-2006 sector split and the per-gas split.
 *
 * Transport: four keyless ZIPs on jeodpp.jrc.ec.europa.eu (~23 MB); citations
 * point at the per-country EDGAR profile page, which is server-rendered with
 * that country's own figures.
 *
 * Licence: CC BY 4.0 (copyright.txt on the dataset directory + Commission
 * Decision 2011/833/EU on the reuse of Commission documents). The IEA-EDGAR CO2
 * component is licensed more strictly (CC BY-NC-ND 4.0), so Futuros does not
 * ingest it at all — only the CC BY 4.0 EDGAR series.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  JRC_EDGAR: srcMeta({
    key: "JRC_EDGAR",
    acronym: "EDGAR (JRC)",
    full: "EDGAR — Emissions Database for Global Atmospheric Research, versión EDGAR_2024_GHG (1970-2023)",
    agency: "Comisión Europea · Centro Común de Investigación (Joint Research Centre, JRC), Ispra",
    jurisdiction: "Global (los 25 países Futuros)",
    url_root: "https://edgar.jrc.ec.europa.eu/",
    cadence:
      "Anual: cada octubre el JRC publica una versión completa que agrega el año de inventario más reciente y revisa toda la serie desde 1970 (la vigente, EDGAR_2024_GHG, llega hasta 2023).",
    cadence_en:
      "Annual: each October the JRC releases a full version that adds the most recent inventory year and revises the whole series back to 1970 (the current one, EDGAR_2024_GHG, runs to 2023).",
    cadence_pt:
      "Anual: a cada outubro o JRC publica uma versão completa que acrescenta o ano de inventário mais recente e revisa toda a série desde 1970 (a vigente, EDGAR_2024_GHG, vai até 2023).",
    methodology:
      "EDGAR estima las emisiones de gases de efecto invernadero de cada país de abajo hacia arriba: datos de actividad (sobre todo los balances energéticos de la AIE y estadísticas agrícolas e industriales) multiplicados por factores de emisión de las Directrices IPCC 2006, sin depender de los autorreportes nacionales. Por eso complementa a Climate Watch y a Climate TRACE en lugar de repetirlos. Futuros no reingiere el total nacional, que ya está en el corpus por esas dos vías: toma la desagregación que ninguna otra fuente aporta — ocho categorías IPCC 2006 (electricidad y calor, manufactura, transporte interno, residencial, fugitivas de combustibles, procesos industriales, agricultura y residuos) en Gg de CO2e con GWP-100 AR5, dos participaciones estructurales sobre el total, y los gases no-CO2 por separado: CH4 y N2O en Gg del propio gas y los gases fluorados en CO2e. Advertencias: estas cifras excluyen UTCUTS (uso de la tierra), por lo que no son comparables con el total de Climate Watch; la aviación y la navegación internacionales se contabilizan aparte y no se asignan a ningún país; los gases fluorados empiezan en 1990 y faltan en Belice, Guyana y Haití, y en Surinam terminan en 1999; no se ingiere el componente IEA-EDGAR de CO2 fósil por su licencia CC BY-NC-ND. Serie 1970-2023, sin proyecciones.",
    methodology_en:
      "EDGAR estimates each country's greenhouse-gas emissions bottom-up: activity data (chiefly IEA energy balances plus agricultural and industrial statistics) multiplied by IPCC 2006 Guidelines emission factors, without relying on national self-reporting. That is why it complements Climate Watch and Climate TRACE rather than repeating them. Futuros does not re-ingest the national total, already in the corpus through those two: it takes the breakdown no other source provides — eight IPCC 2006 categories (electricity and heat, manufacturing, domestic transport, residential, fugitive emissions from fuels, industrial processes, agriculture and waste) in Gg CO2e under AR5 GWP-100, two structural shares of the national total, and the non-CO2 gases separately: CH4 and N2O in Gg of the gas itself and fluorinated gases in CO2e. Caveats: these figures exclude LULUCF, so they are not comparable with Climate Watch's total; international aviation and shipping are booked separately and assigned to no country; F-gases start in 1990 and are absent for Belize, Guyana and Haiti and stop in 1999 for Suriname; the IEA-EDGAR fossil-CO2 component is not ingested because of its CC BY-NC-ND licence. Series 1970-2023, no projections.",
    methodology_pt:
      "O EDGAR estima as emissões de gases de efeito estufa de cada país de baixo para cima: dados de atividade (sobretudo os balanços energéticos da AIE e estatísticas agrícolas e industriais) multiplicados por fatores de emissão das Diretrizes IPCC 2006, sem depender dos autorrelatos nacionais. Por isso complementa o Climate Watch e o Climate TRACE em vez de repeti-los. A Futuros não reingere o total nacional, já presente no corpus por essas duas vias: toma a desagregação que nenhuma outra fonte oferece — oito categorias IPCC 2006 (eletricidade e calor, manufatura, transporte interno, residencial, fugitivas de combustíveis, processos industriais, agricultura e resíduos) em Gg de CO2e com GWP-100 AR5, duas participações estruturais sobre o total, e os gases não-CO2 separadamente: CH4 e N2O em Gg do próprio gás e os gases fluorados em CO2e. Ressalvas: estes números excluem UTLUCF (uso da terra), logo não são comparáveis com o total do Climate Watch; a aviação e a navegação internacionais são contabilizadas à parte e não atribuídas a nenhum país; os gases fluorados começam em 1990 e faltam em Belize, Guiana e Haiti, e no Suriname terminam em 1999; o componente IEA-EDGAR de CO2 fóssil não é ingerido por sua licença CC BY-NC-ND. Série 1970-2023, sem projeções.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["edgar-sec-", "JRC_EDGAR"],
  ["edgar-share-", "JRC_EDGAR"],
  ["edgar-gas-", "JRC_EDGAR"],
];
