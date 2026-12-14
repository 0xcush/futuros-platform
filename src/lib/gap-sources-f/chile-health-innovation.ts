import { srcMeta, type SourceModule } from "./_shared";

/**
 * Chile INE.Stat health/innovation — documented gap. Unemployment and
 * informality stay on the existing INE adapter; these cubes are not wired.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  CHILE_INE_HEALTH: srcMeta({
    key: "CHILE_INE_HEALTH",
    acronym: "INE.Stat salud/innovación",
    full: "INE Chile · INE.Stat (salud e innovación — no ingerido)",
    agency: "Instituto Nacional de Estadísticas de Chile",
    jurisdiction: "Chile",
    url_root: "https://stat.ine.cl",
    cadence: "Los flujos ENE_TD e INF_OI sí se refrescan; salud e innovación no tienen flujo cableado.",
    cadence_en: "ENE_TD and INF_OI do refresh; health and innovation have no wired flow.",
    cadence_pt: "ENE_TD e INF_OI são atualizados; saúde e inovação não têm fluxo ligado.",
    methodology:
      "INE.Stat publica el desempleo (ENE_TD) y la informalidad (INF_OI) que Futuros ya ingiere en trabajo-economía. Los códigos de flujo candidatos de salud e innovación devolvieron HTTP 400 el 22 de agosto de 2026. Esta ola no inventa una serie CASEN ni un IDI a partir de un boletín. La celda chilena de salud o de innovación se cita por OMS, Banco Mundial y CEPAL.",
    methodology_en:
      "INE.Stat publishes the unemployment (ENE_TD) and informality (INF_OI) series Futuros already ingests in work-and-economy. Candidate health and innovation flow codes returned HTTP 400 on 22 August 2026. This wave does not invent a CASEN or IDI series from a bulletin. Chile's health or innovation cell is cited from WHO, the World Bank and ECLAC.",
    methodology_pt:
      "O INE.Stat publica o desemprego (ENE_TD) e a informalidade (INF_OI) que a Futuros já ingere em trabalho-economia. Os códigos de fluxo candidatos de saúde e inovação devolveram HTTP 400 em 22 de agosto de 2026. Esta onda não inventa uma série CASEN nem um IDI a partir de um boletim. A célula chilena de saúde ou inovação se cita pela OMS, Banco Mundial e CEPAL.",
    tier: "secondary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["ine-chl-salud-", "CHILE_INE_HEALTH"]];
