/**
 * catalog.ts — the pinned set of Base dos Dados tables Futuros ingests.
 *
 * Every row was probe-verified live on 2026-09-04 against the BD public GraphQL
 * backend (node ids, row counts, `isClosed`) AND against the anonymous
 * one-click-download object (existence, byte size, header). Nothing here is
 * inferred from documentation.
 *
 * Why these tables: the platform's Brazilian subnational layer stops at UF
 * (`scripts/bake-adm1-ibge.ts`, 27 units, IBGE/SIDRA live). BD is the only
 * keyless surface that carries the SAME concepts at MUNICIPIO grain for all
 * 5,570 municipalities — which is the grain a mayor's cabinet or an allocator
 * screening a state actually asks for.
 *
 * ── Vintage honesty ──────────────────────────────────────────────────────────
 * BD is a MIRROR and it lags the producer. `bake-adm1-ibge.ts` reads IBGE SIDRA
 * live and ships PIB 2023 at UF; BD's `br_ibge_pib.municipio` mirror stops at
 * 2021. These are therefore DIFFERENT vintages of the same concept and must not
 * be blended. That is precisely why this integration writes its own store under
 * `public/data/basedosdados/` instead of overwriting `parameter-cache-adm1`:
 * a BD municipio value never silently replaces a fresher SIDRA UF value.
 *
 * ── What needs GCP ───────────────────────────────────────────────────────────
 * `BQ_ONLY_TABLES` lists high-value slices BD publishes ONLY through BigQuery
 * (no one-click-download object exists — verified by listing the bucket prefix).
 * They are documented, not faked. See bigquery.ts and README.md.
 */

import type { BdGrain, BdTableRef } from "./types.ts";
import { datasetPageUrl } from "./graphql.ts";

export interface BdTableSpec extends BdTableRef {
  /** Stable slug used for artifact filenames and citation ids. */
  key: string;
  /** BD metadata slug — what `verifyTable()` looks up before downloading. */
  datasetSlug: string;
  datasetNodeId: string;
  tableNodeId: string;
  grain: BdGrain;
  /** Acronym of the agency that PRODUCED the number (BD only redistributes). */
  producer: string;
  producerName: string;
  /** Deep link to the producing agency's own record for the same series. */
  originUrl: string;
  /** Columns the ingest reads; asserted against the downloaded header. */
  requiredColumns: string[];
  titleEs: string;
  noteEs: string;
  /** Floor for the sanity check — a run below this is treated as a partial pull. */
  minRows: number;
}

/** BD table pages we read on the keyless path. */
export const BD_TABLES: BdTableSpec[] = [
  {
    key: "ibge-pib-municipio",
    datasetSlug: "pib",
    datasetNodeId: "DatasetNode:fcf025ca-8b19-4131-8e2d-5ddb12492347",
    tableNodeId: "TableNode:fbbbe77e-d234-4113-8af5-98724a956943",
    datasetId: "br_ibge_pib",
    tableId: "municipio",
    grain: "municipio",
    producer: "IBGE",
    producerName: "Instituto Brasileiro de Geografia e Estatística",
    originUrl: "https://sidra.ibge.gov.br/tabela/5938",
    requiredColumns: ["id_municipio", "ano", "pib", "va", "va_agropecuaria", "va_industria", "va_servicos"],
    titleEs: "PIB municipal a precios corrientes (PIB dos Municípios)",
    noteEs:
      "IBGE · Produto Interno Bruto dos Municípios. La columna `pib` está en reales corrientes (R$), no en miles: São Paulo município 2021 = R$ 828.980.608.000, que reproduce la cifra publicada por IBGE (828.980.608 mil R$). Espejo BD hasta 2021; SIDRA 5938 ya publica 2023 a nivel UF — no se mezclan.",
    minRows: 100_000,
  },
  {
    key: "ibge-populacao-municipio",
    datasetSlug: "populacao",
    datasetNodeId: "DatasetNode:d30222ad-7a5c-4778-a1ec-f0785371d1ca",
    tableNodeId: "TableNode:0c279444-165b-41da-92cd-50fd7e66baa1",
    datasetId: "br_ibge_populacao",
    tableId: "municipio",
    grain: "municipio",
    producer: "IBGE",
    producerName: "Instituto Brasileiro de Geografia e Estatística",
    originUrl: "https://www.ibge.gov.br/estatisticas/sociais/populacao/9103-estimativas-de-populacao.html",
    requiredColumns: ["ano", "sigla_uf", "id_municipio", "populacao"],
    titleEs: "Población residente por municipio (censos y estimaciones IBGE)",
    noteEs:
      "IBGE · población residente por municipio, 1991-2021. Serie mixta por construcción del productor: años censales son conteo, el resto estimación intercensal de IBGE. Es el denominador de todo valor per cápita de esta tienda.",
    minRows: 150_000,
  },
  {
    key: "inep-ideb-municipio",
    datasetSlug: "ideb",
    datasetNodeId: "DatasetNode:96eab476-5d30-459b-82be-f888d4d0d6b9",
    tableNodeId: "TableNode:8873f899-fdca-4ae4-808a-cdaaa1735d6a",
    datasetId: "br_inep_ideb",
    tableId: "municipio",
    grain: "municipio",
    producer: "INEP",
    producerName: "Instituto Nacional de Estudos e Pesquisas Educacionais Anísio Teixeira",
    originUrl: "https://www.gov.br/inep/pt-br/areas-de-atuacao/pesquisas-estatisticas-e-indicadores/ideb/resultados",
    requiredColumns: ["ano", "sigla_uf", "id_municipio", "rede", "ensino", "anos_escolares", "ideb", "taxa_aprovacao"],
    titleEs: "IDEB · Índice de Desarrollo de la Educación Básica, por municipio",
    noteEs:
      "INEP · IDEB, bienal 2005-2023. Se ingiere el corte `rede=publica`, que es el agregado que INEP publica para la red pública del municipio; los cortes municipal/estadual/federal quedan en la tabla original. `ideb` es el índice (0-10); `taxa_aprovacao` el rendimiento que lo compone.",
    minRows: 300_000,
  },
  {
    key: "inep-ideb-uf",
    datasetSlug: "ideb",
    datasetNodeId: "DatasetNode:96eab476-5d30-459b-82be-f888d4d0d6b9",
    tableNodeId: "TableNode:1f8967ee-162d-48ec-b788-33a3f1b6f6cd",
    datasetId: "br_inep_ideb",
    tableId: "uf",
    grain: "uf",
    producer: "INEP",
    producerName: "Instituto Nacional de Estudos e Pesquisas Educacionais Anísio Teixeira",
    originUrl: "https://www.gov.br/inep/pt-br/areas-de-atuacao/pesquisas-estatisticas-e-indicadores/ideb/resultados",
    requiredColumns: ["ano", "sigla_uf", "rede", "ensino", "anos_escolares", "ideb"],
    titleEs: "IDEB por unidad federativa (agregado propio de INEP)",
    noteEs:
      "INEP · IDEB agregado a UF por el propio productor. Se ingiere en lugar de promediar los municipios: el IDEB es un índice compuesto ponderado por matrícula, así que la media simple de los IDEB municipales NO es el IDEB del estado. Cuando el productor publica el agregado, se usa el agregado.",
    minRows: 2_000,
  },
  {
    key: "ms-sim-obitos-municipio",
    datasetSlug: "sim",
    datasetNodeId: "DatasetNode:5beeec93-cbf3-43f6-9eea-9bee6a0d1683",
    tableNodeId: "TableNode:5c355ed0-f7c1-471f-a8d2-6e9a97d03a29",
    datasetId: "br_ms_sim",
    tableId: "municipio",
    grain: "municipio",
    producer: "MS/SVSA",
    producerName: "Ministério da Saúde · Secretaria de Vigilância em Saúde e Ambiente (SIM)",
    // datasus.saude.gov.br and svs.aids.gov.br were both unreachable from the
    // ingest host on 2026-09-04 (connection refused, not 404). The SVSA
    // systems-of-information hub is the most specific FIRST-PARTY record that
    // resolves; the canonical TabNet path is noted in `noteEs`.
    originUrl:
      "https://www.gov.br/saude/pt-br/composicao/svsa/vigilancia-de-doencas-cronicas-nao-transmissiveis/sistemas-de-informacao",
    requiredColumns: ["ano", "sigla_uf", "id_municipio", "numero_obitos"],
    titleEs: "Defunciones registradas por municipio (SIM)",
    noteEs:
      "Ministerio de Salud · Sistema de Informações sobre Mortalidade, 1996-2019 en el espejo BD. Conteo de defunciones por municipio de residencia. El registro canónico es DATASUS/TabNet (datasus.saude.gov.br), inalcanzable desde el host de ingesta el 2026-09-04; se cita la página de sistemas de información de SVSA/MS, que sí resuelve.",
    minRows: 100_000,
  },
  {
    key: "stn-siconfi-uf-receitas",
    datasetSlug: "siconfi",
    datasetNodeId: "DatasetNode:5a3dec52-8740-460e-b31d-0e0347979da0",
    tableNodeId: "TableNode:99cc1f4f-274e-432e-8e7d-9c54bfe4da2d",
    datasetId: "br_me_siconfi",
    tableId: "uf_receitas_orcamentarias",
    grain: "uf",
    producer: "STN",
    producerName: "Secretaria do Tesouro Nacional · SICONFI",
    originUrl: "https://siconfi.tesouro.gov.br/siconfi/pages/public/consulta_finbra/finbra_list.jsf",
    requiredColumns: ["ano", "sigla_uf", "estagio", "portaria", "conta", "valor"],
    titleEs: "Ingresos presupuestarios de los estados (SICONFI/FINBRA)",
    noteEs:
      "Tesouro Nacional · SICONFI, declaración contable de los 26 estados + DF, 2013-2023. Se ingiere `estagio='Receitas Brutas Realizadas'` sumando las portarias 1.0.0.0.00.0.0 (Receitas Correntes) y 2.0.0.0.00.0.0 (Receitas de Capital), en R$ corrientes. Se selecciona por CÓDIGO de portaria y no por etiqueta: el plan de cuentas de SICONFI renombra líneas entre años y no existe una línea «Receitas Orçamentárias» en esta etapa. Las intraorçamentárias (portarias 7 y 8) se excluyen porque son transferencias entre órganos del mismo gobierno y duplicarían el total.",
    minRows: 50_000,
  },
  {
    key: "stn-siconfi-uf-despesas-funcao",
    datasetSlug: "siconfi",
    datasetNodeId: "DatasetNode:5a3dec52-8740-460e-b31d-0e0347979da0",
    tableNodeId: "TableNode:ade7b609-77e0-426d-9fed-d3ecd3fcd879",
    datasetId: "br_me_siconfi",
    tableId: "uf_despesas_funcao",
    grain: "uf",
    producer: "STN",
    producerName: "Secretaria do Tesouro Nacional · SICONFI",
    originUrl: "https://siconfi.tesouro.gov.br/siconfi/pages/public/consulta_finbra/finbra_list.jsf",
    requiredColumns: ["ano", "sigla_uf", "estagio", "conta", "valor"],
    titleEs: "Gasto estatal por función (SICONFI/FINBRA)",
    noteEs:
      "Tesouro Nacional · SICONFI, gasto declarado por función de gobierno, 2013-2023. Se ingiere `estagio='Despesas Empenhadas'` para las funciones Saúde, Educação y Segurança Pública — el corte que un gabinete estatal compara. R$ corrientes.",
    minRows: 100_000,
  },
  {
    key: "bd-diretorio-municipio",
    datasetSlug: "diretorios_brasil",
    datasetNodeId: "DatasetNode:33b49786-fb5f-496f-bb7c-9811c985af8e",
    tableNodeId: "TableNode:dffb65ac-9df9-4151-94bf-88c45bfcb056",
    datasetId: "br_bd_diretorios_brasil",
    tableId: "municipio",
    grain: "municipio",
    producer: "BD",
    producerName: "Base dos Dados (directorio derivado de la malla municipal IBGE)",
    originUrl: "https://www.ibge.gov.br/geociencias/organizacao-do-territorio/estrutura-territorial/15774-malhas.html",
    requiredColumns: ["id_municipio", "nome", "sigla_uf", "nome_uf", "nome_regiao", "capital_uf"],
    titleEs: "Directorio de municipios brasileños (llaves de unión)",
    noteEs:
      "Base dos Dados · directorio canónico de 5.570 municipios: código IBGE de 7 dígitos, nombre, UF, región, condición de capital y códigos equivalentes (TSE, RF, BCB). Es la tabla de unión que hace joinables entre sí a todas las demás; BD es aquí el productor del cruce, sobre la malla municipal de IBGE.",
    minRows: 5_000,
  },
];

/**
 * Slices worth having that BD publishes ONLY through BigQuery — no
 * one-click-download object exists for them (verified 2026-09-04 by listing
 * `one-click-download/<dataset>/`). Ingesting these needs a GCP billing project;
 * until one is configured they stay documented and UNBAKED. No placeholder rows,
 * no imputation.
 */
export interface BdBlockedTable {
  datasetId: string;
  tableId: string;
  approxRows: number;
  whyEs: string;
}

export const BQ_ONLY_TABLES: BdBlockedTable[] = [
  {
    datasetId: "br_me_siconfi",
    tableId: "municipio_receitas_orcamentarias",
    approxRows: 19_977_711,
    whyEs:
      "Ingresos municipales declarados (5.570 municipios × cuenta × año). Es la pieza que faltaría para dar capacidad fiscal a grano municipal; ~20 M filas, sin objeto de descarga abierta. Requiere GCP_PROJECT_ID.",
  },
  {
    datasetId: "br_me_siconfi",
    tableId: "municipio_despesas_funcao",
    approxRows: 22_098_549,
    whyEs:
      "Gasto municipal por función (salud/educación/seguridad a grano municipal). ~22 M filas, solo BigQuery. Requiere GCP_PROJECT_ID.",
  },
  {
    datasetId: "br_inep_censo_escolar",
    tableId: "escola",
    approxRows: 3_000_000,
    whyEs:
      "Censo Escolar por escuela (matrícula, infraestructura, docentes). En el bucket abierto BD solo publica el `dicionario`; las tablas de datos son BigQuery/BD Pro. Requiere GCP_PROJECT_ID.",
  },
  {
    datasetId: "br_ms_cnes",
    tableId: "estabelecimento",
    approxRows: 5_000_000,
    whyEs:
      "CNES · establecimientos de salud (capacidad instalada, camas). El bucket abierto solo trae tablas auxiliares (gestão/metas, filantrópicos). Requiere GCP_PROJECT_ID.",
  },
];

/** Public BD page for a spec — the URL every citation of it deep-links to. */
export function specPageUrl(spec: BdTableSpec): string {
  return datasetPageUrl(spec.datasetNodeId, spec.tableNodeId);
}

export function specByKey(key: string): BdTableSpec | undefined {
  return BD_TABLES.find((t) => t.key === key);
}

/** `br_ibge_pib.municipio` — the identifier BD's own docs and SQL use. */
export function fqTableName(t: BdTableRef): string {
  return `${t.datasetId}.${t.tableId}`;
}
