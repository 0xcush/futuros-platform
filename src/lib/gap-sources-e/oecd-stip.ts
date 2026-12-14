import { srcMeta, type SourceModule } from "./_shared";

/**
 * OECD STIP Compass Survey — STI policy initiative registry.
 * Keyless CSV download; only a subset of LAC geos participate (ARG BRA CHL
 * COL CRI MEX PER in the 2025 vintage). Open OECD attribution.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  OECD_STIP: srcMeta({
    key: "OECD_STIP",
    acronym: "OCDE STIP",
    full: "OCDE · STIP Compass (encuesta de políticas de ciencia, tecnología e innovación)",
    agency: "Organización para la Cooperación y el Desarrollo Económicos (OCDE)",
    jurisdiction: "Siete geografías Futuros en la encuesta 2025 (ARG, BRA, CHL, COL, CRI, MEX, PER); el resto de ALC no participa y se omite",
    url_root: "https://stip.oecd.org/",
    cadence:
      "Encuesta periódica; el libro de trabajo publicado concentra la última oleada (SurveyYear) y conserva StartDateYear por iniciativa.",
    cadence_en:
      "Periodic survey; the published workbook concentrates the latest wave (SurveyYear) and keeps StartDateYear per initiative.",
    cadence_pt:
      "Pesquisa periódica; o livro publicado concentra a última onda (SurveyYear) e conserva StartDateYear por iniciativa.",
    methodology:
      "STIP Compass registra iniciativas de política de ciencia, tecnología e innovación reportadas por los países en la encuesta OCDE. Futuros descarga el CSV abierto, cuenta por país e año de inicio (StartDateYear) las iniciativas con año entre 1990 y el presente, y omite geografías ausentes del panel (no imputa). Cada cita enlaza al tablero del país en stip.oecd.org. Atribución OCDE.",
    methodology_en:
      "STIP Compass records science, technology and innovation policy initiatives reported by countries in the OECD survey. Futuros downloads the open CSV, counts initiatives per country and start year (StartDateYear) for years 1990–present, and omits geographies absent from the panel (never imputes). Each citation links to the country dashboard on stip.oecd.org. OECD attribution.",
    methodology_pt:
      "O STIP Compass registra iniciativas de política de ciência, tecnologia e inovação reportadas pelos países na pesquisa da OCDE. A Futuros baixa o CSV aberto, conta por país e ano de início (StartDateYear) as iniciativas com ano entre 1990 e o presente, e omite geografias ausentes do painel (nunca imputa). Cada citação aponta para o painel do país em stip.oecd.org. Atribuição OCDE.",
    tier: "primary",
    license: "open",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["oecd-stip-started-", "OECD_STIP"],
];
