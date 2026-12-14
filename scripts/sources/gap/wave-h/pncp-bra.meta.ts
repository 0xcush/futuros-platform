import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * PNCP (Brasil) · Portal Nacional de Contratações Públicas.
 * Key PNCP_BRA matches the SourceRecord key in scripts/sources/registry/sources.ts.
 * Citations: `pncp-bra-pregao-<uf-slug>-<year>` (adm1 series, gobernanza-democratica).
 */
export const SOURCES: SourceModule["SOURCES"] = {
  PNCP_BRA: srcMeta({
    key: "PNCP_BRA",
    acronym: "PNCP",
    full: "Portal Nacional de Contratações Públicas (Brasil)",
    agency: "Ministério da Gestão e da Inovação em Serviços Públicos · operado por Serpro",
    jurisdiction: "Brasil (27 UF)",
    url_root: "https://pncp.gov.br/",
    cadence: "Publicación continua (diaria); Futuros agrega por UF y año calendario completo.",
    cadence_en: "Continuous (daily) publication; Futuros aggregates by UF and complete calendar year.",
    cadence_pt: "Publicação contínua (diária); a Futuros agrega por UF e ano civil completo.",
    methodology:
      "Registro federal obligatorio de contrataciones públicas bajo la Lei 14.133/2021 (art. 174). Futuros cuenta los procesos de pregón electrónico (modalidade 6) publicados en PNCP por órganos con sede en cada UF, con el conteo totalRegistros de la API de consulta sin clave (consulta anual por UF; si falla, suma de doce meses). Un año con algún mes sin respuesta se omite, nunca se imputa. La serie arranca en 2024, cuando la ley pasó a ser obligatoria para todos los entes; los años previos subcuentan municipios. Es un conteo de procesos, no de valores: valorTotalEstimado trae atípicos de registro de precios (SRP). La cita apunta a la consulta anual exacta por UF.",
    methodology_en:
      "Mandatory federal public-procurement register under Lei 14.133/2021 (art. 174). Futuros counts electronic reverse-auction (pregão, modalidade 6) processes published in PNCP by public bodies located in each UF, using the totalRegistros count from the keyless consulta API (annual query per UF; if it fails, the sum of twelve months). A year with any unanswered month is dropped, never imputed. The series starts in 2024, when the law became mandatory for every public body; earlier years undercount municipalities. It is a count of processes, not of values: valorTotalEstimado carries price-registration (SRP) outliers. The citation points at the exact annual query per UF.",
    methodology_pt:
      "Registro federal obrigatório de contratações públicas sob a Lei 14.133/2021 (art. 174). A Futuros conta os processos de pregão eletrônico (modalidade 6) publicados no PNCP por órgãos sediados em cada UF, com a contagem totalRegistros da API de consulta sem chave (consulta anual por UF; se falhar, soma de doze meses). Um ano com algum mês sem resposta é omitido, nunca imputado. A série começa em 2024, quando a lei passou a ser obrigatória para todos os entes; anos anteriores subcontam municípios. É uma contagem de processos, não de valores: valorTotalEstimado traz atípicos de registro de preços (SRP). A citação aponta para a consulta anual exata por UF.",
    tier: "primary",
    license: "open",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["pncp-bra-pregao-", "PNCP_BRA"],
  ["pncp-bra-", "PNCP_BRA"],
];
