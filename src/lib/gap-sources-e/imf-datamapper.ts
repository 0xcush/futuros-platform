import { srcMeta, type SourceModule } from "./_shared";

/**
 * IMF DataMapper — two distinct IMF fiscal datasets, registered as two source
 * records because they are two publications with different vintages, cadences
 * and definitions:
 *
 *   IMF_FPP — "Public Finances in Modern History" (FAD), the Fund's historical
 *     compilation of revenue, expenditure, primary balance, interest and debt,
 *     some series from the early 19th century. December vintage; ends 2024.
 *   IMF_FM  — the semiannual Fiscal Monitor, source of the net-debt and
 *     cyclically-adjusted-balance concepts. April/October vintage; publishes
 *     projections to 2031 that Futuros does NOT ingest.
 *
 * Both are read from the keyless DataMapper API
 * (www.imf.org/external/datamapper/api/v1/<CODE>), and both cite the IMF's own
 * per-country DataMapper view — never the DBnomics mirror, which was measured
 * on 2026-08-18 to be a stale Fiscal Monitor vintage (BRA net debt 2026 = 70.35
 * against 70.84 live, horizon 2030 against 2031).
 *
 * Licence: IMF Data / DataMapper terms — free reuse with attribution to the
 * IMF, no key and no account, but not a Creative Commons grant; recorded as
 * `cite-only`.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  IMF_FPP: srcMeta({
    key: "IMF_FPP",
    acronym: "FMI FPP",
    full: "Fondo Monetario Internacional · Public Finances in Modern History Database",
    agency: "Fondo Monetario Internacional (FMI / IMF), Washington D.C. — Departamento de Finanzas Públicas (FAD)",
    jurisdiction: "Global (24 de los 25 países Futuros; Cuba no figura)",
    url_root: "https://www.imf.org/external/datamapper/datasets/FPP",
    cadence:
      "Anual: una actualización en diciembre revisa la serie completa y agrega el último año histórico (la edición vigente, del 12 de diciembre de 2025, llega hasta 2024).",
    cadence_en:
      "Annual: a December update revises the whole series and adds the latest historical year (the current edition, 12 December 2025, reaches 2024).",
    cadence_pt:
      "Anual: uma atualização em dezembro revisa toda a série e acrescenta o último ano histórico (a edição vigente, de 12 de dezembro de 2025, chega a 2024).",
    methodology:
      "El FMI reconstruye en esta base las cuentas fiscales del gobierno general de cada país a lo largo de más de un siglo, empalmando fuentes históricas nacionales con las estadísticas modernas: ingresos, gasto, gasto primario, resultado primario, intereses pagados y deuda bruta, todos como porcentaje del PIB. Futuros toma cuatro series —ingresos, gasto, resultado primario e intereses— y deja fuera la deuda bruta, que el corpus ya trae del World Economic Outlook, y el gasto primario, que es idénticamente el gasto menos los intereses. La cobertura empieza en 1810 en Argentina y en 1865 para las series de intereses y resultado primario, pero es desigual: cada país entra cuando existen sus registros y Cuba no figura en la base. Los datos se leen de la API pública de DataMapper (www.imf.org/external/datamapper/api/v1/rev), sin clave. Uso libre con atribución al FMI.",
    methodology_en:
      "In this database the IMF reconstructs each country's general-government fiscal accounts across more than a century, splicing national historical sources onto modern statistics: revenue, expenditure, primary expenditure, primary balance, interest paid and gross debt, all as a percentage of GDP. Futuros takes four series — revenue, expenditure, primary balance and interest — and leaves out gross debt, which the corpus already carries from the World Economic Outlook, and primary expenditure, which is identically expenditure minus interest. Coverage starts in 1810 for Argentina and in 1865 for the interest and primary-balance series, but it is uneven: each country enters when its records exist, and Cuba is absent from the database. Data are read from the public DataMapper API (www.imf.org/external/datamapper/api/v1/rev), no key required. Free reuse with attribution to the IMF.",
    methodology_pt:
      "Nesta base o FMI reconstrói as contas fiscais do governo geral de cada país ao longo de mais de um século, emendando fontes históricas nacionais às estatísticas modernas: receita, despesa, despesa primária, resultado primário, juros pagos e dívida bruta, todos como percentagem do PIB. A Futuros toma quatro séries — receita, despesa, resultado primário e juros — e deixa de fora a dívida bruta, que o corpus já traz do World Economic Outlook, e a despesa primária, que é identicamente a despesa menos os juros. A cobertura começa em 1810 na Argentina e em 1865 nas séries de juros e resultado primário, mas é desigual: cada país entra quando existem seus registros, e Cuba não figura na base. Os dados são lidos da API pública do DataMapper (www.imf.org/external/datamapper/api/v1/rev), sem chave. Uso livre com atribuição ao FMI.",
    tier: "primary",
    license: "cite-only",
  }),
  IMF_FM: srcMeta({
    key: "IMF_FM",
    acronym: "FMI Fiscal Monitor",
    full: "Fondo Monetario Internacional · Fiscal Monitor",
    agency: "Fondo Monetario Internacional (FMI / IMF), Washington D.C. — Departamento de Finanzas Públicas (FAD)",
    jurisdiction: "Global (cobertura parcial en LATAM: 12 a 16 de los 25 países Futuros según la serie)",
    url_root: "https://www.imf.org/external/datamapper/datasets/FM",
    cadence:
      "Semestral (abril y octubre); la edición vigente es la de abril de 2026 y proyecta hasta 2031.",
    cadence_en:
      "Semiannual (April and October); the current edition is April 2026 and projects through 2031.",
    cadence_pt:
      "Semestral (abril e outubro); a edição vigente é a de abril de 2026 e projeta até 2031.",
    methodology:
      "El Fiscal Monitor es el informe fiscal semestral del FMI: armoniza las cuentas del gobierno general de cada país y publica, además del balance y la deuda bruta que Futuros ya ingiere del WEO, tres conceptos que ninguna otra fuente del corpus aporta — la deuda neta (deuda bruta menos los activos financieros en instrumentos de deuda), el resultado ajustado por el ciclo y el resultado primario ajustado por el ciclo, ambos como porcentaje del PIB potencial y por tanto una medida de la postura fiscal discrecional, no del ciclo. La serie publicada llega a 2031, pero de 2025 en adelante son proyecciones: Futuros corta en 2024, el último año que la propia base histórica del FMI (FPP, diciembre de 2025) trata como observado. La cobertura latinoamericana es parcial: la deuda neta existe para 12 países y los balances ajustados para 16; Cuba no figura. Uso libre con atribución al FMI.",
    methodology_en:
      "The Fiscal Monitor is the IMF's semiannual fiscal report: it harmonizes each country's general-government accounts and publishes, beyond the balance and gross debt Futuros already ingests from the WEO, three concepts no other source in the corpus provides — net debt (gross debt minus financial assets held in debt instruments), the cyclically adjusted balance and the cyclically adjusted primary balance, both as a percentage of potential GDP and therefore a measure of the discretionary fiscal stance rather than of the cycle. The published series runs to 2031, but 2025 onward are projections: Futuros cuts at 2024, the last year the IMF's own historical database (FPP, December 2025) treats as observed. Latin American coverage is partial: net debt exists for 12 countries and the adjusted balances for 16; Cuba is absent. Free reuse with attribution to the IMF.",
    methodology_pt:
      "O Fiscal Monitor é o relatório fiscal semestral do FMI: harmoniza as contas do governo geral de cada país e publica, além do saldo e da dívida bruta que a Futuros já ingere do WEO, três conceitos que nenhuma outra fonte do corpus oferece — a dívida líquida (dívida bruta menos os ativos financeiros em instrumentos de dívida), o resultado ajustado ao ciclo e o resultado primário ajustado ao ciclo, ambos como percentagem do PIB potencial e portanto uma medida da postura fiscal discricionária, não do ciclo. A série publicada vai até 2031, mas de 2025 em diante são projeções: a Futuros corta em 2024, o último ano que a própria base histórica do FMI (FPP, dezembro de 2025) trata como observado. A cobertura latino-americana é parcial: a dívida líquida existe para 12 países e os saldos ajustados para 16; Cuba não figura. Uso livre com atribuição ao FMI.",
    tier: "primary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["imfdm-fpp-", "IMF_FPP"],
  ["imfdm-fm-", "IMF_FM"],
];
