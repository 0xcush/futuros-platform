import { srcMeta, type SourceModule } from "./_shared";

/**
 * SIPRI Military Expenditure Database — the reference compilation of military
 * spending, and the upstream origin of the World Bank's MS.MIL.* series (already
 * in the corpus as `wb_military_expenditure`, % of GDP). Futuros ingests only
 * what that republication does not carry: the share of total government
 * spending, the per-capita level and the constant-price volume.
 *
 * Licence: free non-commercial use with attribution; commercial use and
 * redistribution require SIPRI's written permission → `non-commercial`, tier
 * primary (SIPRI compiles the figures itself from national budgets, NATO and
 * IMF sources).
 */
export const SOURCES: SourceModule["SOURCES"] = {
  SIPRI_MILEX: srcMeta({
    key: "SIPRI_MILEX",
    acronym: "SIPRI Milex",
    full: "Stockholm International Peace Research Institute · Base de datos de gasto militar (SIPRI Military Expenditure Database)",
    agency: "Stockholm International Peace Research Institute (SIPRI), Solna, Suecia — Programa de Gasto Militar y Producción de Armas",
    jurisdiction: "Global (24 de los 25 países Futuros; Surinam no se compila)",
    url_root: "https://www.sipri.org/databases/milex",
    cadence:
      "Anual: la edición de abril agrega el año calendario recién cerrado y revisa toda la serie; se publican versiones correctivas dentro del mismo año (la edición vigente cubre 1949-2025).",
    cadence_en:
      "Annual: the April edition adds the calendar year just closed and revises the whole series; corrective versions are issued within the same year (the current edition covers 1949-2025).",
    cadence_pt:
      "Anual: a edição de abril acrescenta o ano civil recém-encerrado e revisa toda a série; versões corretivas são publicadas no mesmo ano (a edição vigente cobre 1949-2025).",
    methodology:
      "SIPRI reconstruye el gasto militar de cada país a partir de presupuestos y cuentas nacionales, informes a la ONU y la OTAN y datos del FMI, aplicando una definición común (fuerzas armadas, ministerios de defensa, fuerzas paramilitares, pensiones militares, I+D y ayuda militar) para hacer comparables cifras que los países presentan de formas distintas. Futuros no reingiere el gasto militar como % del PIB, que ya está en el corpus vía el Banco Mundial (que republica esta misma base): toma la participación en el gasto público total —denominador de gasto general de gobierno del WEO del FMI, no gasto central—, el nivel per cápita en US$ corrientes y el volumen a precios constantes. Los valores faltantes se publican como '...', '. .' o 'xxx' y se descartan. Surinam no figura en ninguna hoja y Costa Rica, sin ejército permanente, falta en varias. Las cifras en azul son estimaciones de SIPRI. Licencia: uso no comercial con atribución; la redistribución requiere permiso. SIPRI no publica una página por país: la cita de las dos series tomadas del archivo (gasto per cápita y gasto en US$ constantes) apunta al libro Excel exacto y versionado que contiene la fila, no a un registro por país, porque no existe tal permalink; la serie de participación en el gasto público sí cita el registro por país del Banco Mundial, que republica esta base.",
    methodology_en:
      "SIPRI reconstructs each country's military spending from budgets and national accounts, UN and NATO reporting and IMF data, applying a common definition (armed forces, defence ministries, paramilitary forces, military pensions, R&D and military aid) to make comparable figures that countries present in different ways. Futuros does not re-ingest military expenditure as % of GDP, already in the corpus via the World Bank (which republishes this same database): it takes the share of total government spending — denominator is IMF WEO general government expenditure, not central government — the per-capita level in current US$, and the constant-price volume. Missing values are published as '...', '. .' or 'xxx' and are discarded. Suriname appears on no sheet and Costa Rica, with no standing army, is missing from several. Figures in blue are SIPRI estimates. Licence: non-commercial use with attribution; redistribution requires permission. SIPRI publishes no per-country page: the citation for the two series taken from the workbook (per-capita and constant-US$ spending) points at the exact versioned Excel file containing the row rather than a per-country record, because no such permalink exists; the government-spending-share series does cite the World Bank's per-country record, which republishes this database.",
    methodology_pt:
      "O SIPRI reconstrói o gasto militar de cada país a partir de orçamentos e contas nacionais, relatórios à ONU e à OTAN e dados do FMI, aplicando uma definição comum (forças armadas, ministérios da defesa, forças paramilitares, pensões militares, P&D e ajuda militar) para tornar comparáveis cifras que os países apresentam de formas distintas. A Futuros não reingere o gasto militar como % do PIB, já presente no corpus via Banco Mundial (que republica esta mesma base): toma a participação no gasto público total — denominador de despesa geral do governo do WEO do FMI, não do governo central —, o nível per capita em US$ correntes e o volume a preços constantes. Valores ausentes são publicados como '...', '. .' ou 'xxx' e são descartados. O Suriname não consta de nenhuma planilha e a Costa Rica, sem exército permanente, falta em várias. Cifras em azul são estimativas do SIPRI. Licença: uso não comercial com atribuição; a redistribuição requer permissão. O SIPRI não publica uma página por país: a citação das duas séries extraídas do arquivo (gasto per capita e gasto em US$ constantes) aponta para a planilha Excel exata e versionada que contém a linha, e não para um registro por país, porque tal permalink não existe; a série de participação no gasto público cita o registro por país do Banco Mundial, que republica esta base.",
    tier: "primary",
    license: "non-commercial",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["sipri-milex-", "SIPRI_MILEX"]];
