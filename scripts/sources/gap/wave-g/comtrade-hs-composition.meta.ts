import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * UN Comtrade, keyless public preview API (COMTRADE_API_KEY path is gated).
 * New key UNCOMTRADE: no prior registry key existed for Comtrade; the
 * dependency bake cites it as free text and OEC (key OEC) is a derived
 * product built on BACI, a different source.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  UNCOMTRADE: srcMeta({
    key: "UNCOMTRADE",
    acronym: "UN Comtrade",
    full: "UN Comtrade Database (comercio de bienes, SA, anual)",
    agency: "División de Estadística de las Naciones Unidas (UNSD)",
    jurisdiction: "Global (declaraciones de cada país informante; 25 países Futuros consultados)",
    url_root: "https://comtradeplus.un.org/",
    cadence: "Anual; cada país informa con rezago de 6 a 18 meses.",
    cadence_en: "Annual; each reporter files with a 6 to 18 month lag.",
    cadence_pt: "Anual; cada país informa com defasagem de 6 a 18 meses.",
    methodology:
      "UN Comtrade reúne las exportaciones de bienes que declara cada país en dólares corrientes, clasificadas por el Sistema Armonizado (SA). Futuros consulta la API pública preview (sin clave), una llamada por país y año: exportaciones al mundo, total y los 97 capítulos SA. Calcula tres participaciones sobre el total propio de cada país: minerales, combustibles, metales preciosos y metales no ferrosos (SA 25-27, 71 y 74-81), agroalimentos (SA 01-24) y maquinaria, electrónica e instrumentos (SA 84, 85, 90). Se descarta el año cuya suma de capítulos no cuadra con el total en 1%, y el país cuyo dato más reciente es anterior a 2024. No se imputan años. Totales y socios comerciales vienen de otras fuentes del corpus.",
    methodology_en:
      "UN Comtrade collects the goods exports each country reports in current dollars, classified by the Harmonized System (HS). Futuros queries the keyless public preview API, one call per country and year: exports to the world, the total and all 97 HS chapters. It computes three shares of each country's own total: minerals, fuels, precious and non-ferrous metals (HS 25-27, 71 and 74-81), agri-food (HS 01-24), and machinery, electronics and instruments (HS 84, 85, 90). A year whose chapters do not sum to the total within 1% is dropped, as is any country whose newest figure predates 2024. No year is imputed. Totals and trading partners come from other corpus sources.",
    methodology_pt:
      "O UN Comtrade reúne as exportações de bens declaradas por cada país em dólares correntes, classificadas pelo Sistema Harmonizado (SH). A Futuros consulta a API pública preview (sem chave), uma chamada por país e ano: exportações para o mundo, o total e os 97 capítulos SH. Calcula três participações sobre o total de cada país: minerais, combustíveis, metais preciosos e metais não ferrosos (SH 25-27, 71 e 74-81), agroalimentos (SH 01-24) e máquinas, eletrônicos e instrumentos (SH 84, 85, 90). Descarta-se o ano cuja soma de capítulos não bate com o total em 1% e o país cujo dado mais recente é anterior a 2024. Nenhum ano é imputado. Totais e parceiros comerciais vêm de outras fontes do corpus.",
    tier: "primary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["comtrade-xext-", "UNCOMTRADE"],
  ["comtrade-xagri-", "UNCOMTRADE"],
  ["comtrade-xmach-", "UNCOMTRADE"],
  ["comtrade-", "UNCOMTRADE"],
];
