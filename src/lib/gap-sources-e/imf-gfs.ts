/**
 * IMF Government Finance Statistics (GFS) — COFOG + main aggregates via DBnomics.
 */
import { srcMeta, type SourceModule } from "./_shared";

export const SOURCES: SourceModule["SOURCES"] = {
  IMF_GFS: srcMeta({
    key: "IMF_GFS",
    acronym: "FMI GFS",
    full: "Fondo Monetario Internacional · Government Finance Statistics",
    agency: "Fondo Monetario Internacional (FMI / IMF), Washington D.C. — Estadísticas de finanzas públicas",
    jurisdiction: "Global (cobertura LAC parcial: ~10 geos COFOG gobierno central; ~14 geos agregados principales)",
    url_root: "https://data.imf.org/",
    cadence:
      "Anual; el espejo DBnomics de GFS se actualiza tras cada ronda del FMI. Las series COFOG de gobierno central suelen llegar con 1–2 años de rezago (última observación típica 2023).",
    cadence_en:
      "Annual; the DBnomics GFS mirror updates after each IMF round. Central-government COFOG series usually lag 1–2 years (typical latest observation 2023).",
    cadence_pt:
      "Anual; o espelho DBnomics do GFS atualiza após cada rodada do FMI. As séries COFOG de governo central costumam ter defasagem de 1–2 anos (última observação típica 2023).",
    methodology:
      "El GFS armoniza las cuentas del sector público bajo el GFSM 2014. Futuros toma dos cortes vía DBnomics: (1) GFSCOFOG — gasto del gobierno central (S1311) por función COFOG como % del gasto total (educación GF09, salud GF07, protección social GF10, orden público GF03), el reemplazo vivo del BOOST 2022; (2) GFSMAB — ingresos tributarios (G11) y prestaciones sociales (G27) del gobierno general como % del PIB, composición que FPP/WEO no publican. El gobierno general (S13) en COFOG apenas cubre ~6 países LAC con ≥2 años, por eso se usa S1311. Cada cita apunta a la serie DBnomics exacta. Uso libre con atribución al FMI.",
    methodology_en:
      "GFS harmonises public-sector accounts under GFSM 2014. Futuros takes two cuts via DBnomics: (1) GFSCOFOG — central-government (S1311) expenditure by COFOG function as % of total expenditure (education GF09, health GF07, social protection GF10, public order GF03), the live replacement for BOOST 2022; (2) GFSMAB — general-government tax revenue (G11) and social benefits (G27) as % of GDP, composition FPP/WEO do not publish. General government (S13) in COFOG only clears ~6 LAC countries with ≥2 years, so S1311 is used. Each citation points at the exact DBnomics series. Free reuse with attribution to the IMF.",
    methodology_pt:
      "O GFS harmoniza as contas do setor público sob o GFSM 2014. A Futuros toma dois recortes via DBnomics: (1) GFSCOFOG — despesa do governo central (S1311) por função COFOG como % da despesa total (educação GF09, saúde GF07, proteção social GF10, ordem pública GF03), a substituição viva do BOOST 2022; (2) GFSMAB — receita tributária (G11) e benefícios sociais (G27) do governo geral como % do PIB, composição que FPP/WEO não publicam. O governo geral (S13) no COFOG só cobre ~6 países LAC com ≥2 anos, por isso usa-se S1311. Cada citação aponta para a série DBnomics exata. Uso livre com atribuição ao FMI.",
    tier: "primary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["imf-gfs-", "IMF_GFS"],
];
