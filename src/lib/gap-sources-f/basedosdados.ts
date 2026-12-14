import { srcMeta, type SourceModule } from "./_shared";

/**
 * Base dos Dados — the Brazilian public data lake Futuros reads for MUNICIPIO
 * and UF grain (5,570 municipalities, 27 federative units).
 *
 * BD is a MIRROR, not a producer. Every value Futuros takes from it was measured
 * by IBGE, INEP, the Ministério da Saúde (SIM) or the Tesouro Nacional
 * (SICONFI); BD's contribution is standardising them onto IBGE municipality
 * codes so they join to each other. Citations therefore carry BOTH links — the
 * BD table page that was actually read, and the producing agency's own record —
 * which is why `url_root` here is BD's landing and every citation deep-links a
 * level below it (`/dataset/<uuid>?table=<uuid>`), satisfying the fail-closed
 * `check-source-links` gate.
 *
 * Ingested keylessly: BD's `one-click-download` objects are public GCS objects.
 * The BigQuery lake needs a caller-side billing project and is NOT used.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  BASEDOSDADOS: srcMeta({
    key: "BASEDOSDADOS",
    acronym: "Base dos Dados",
    full: "Base dos Dados — datalake público brasileiro",
    agency: "Base dos Dados (organización sin fines de lucro) · Brasil",
    jurisdiction: "Brasil (5.570 municipios, 27 unidades federativas)",
    url_root: "https://basedosdados.org",
    cadence:
      "Continua por tabla: cada espejo sigue el calendario de su agencia productora (PIB municipal anual, IDEB bienal, SIM anual, SICONFI anual).",
    cadence_en:
      "Per-table and continuous: each mirror follows its producing agency's calendar (municipal GDP annual, IDEB biennial, SIM annual, SICONFI annual).",
    cadence_pt:
      "Contínua por tabela: cada espelho segue o calendário da sua agência produtora (PIB municipal anual, Ideb bienal, SIM anual, Siconfi anual).",
    methodology:
      "Base dos Dados es una organización brasileña sin fines de lucro que republica datos públicos ya producidos por agencias del Estado, estandarizados sobre el código municipal de IBGE de 7 dígitos para que las tablas se puedan unir entre sí. No mide nada propio: el productor de cada cifra es IBGE (PIB dos Municípios, población), INEP (IDEB), el Ministerio de Salud (SIM) o el Tesouro Nacional (SICONFI), y cada cita de Futuros enlaza tanto la tabla en BD como el registro de la agencia. Futuros lee la vía sin credenciales (objetos públicos one-click-download); el lago BigQuery de BD requiere proyecto de facturación propio y no se usa. Como espejo, BD puede ir por detrás del productor: su PIB municipal llega a 2021 mientras IBGE/SIDRA ya publica 2023 a nivel estatal, y por eso las dos capas se mantienen separadas.",
    methodology_en:
      "Base dos Dados is a Brazilian non-profit that republishes public data already produced by state agencies, standardised onto IBGE's 7-digit municipality code so tables join to one another. It measures nothing itself: each figure is produced by IBGE (municipal GDP, population), INEP (IDEB), the Ministry of Health (SIM) or the National Treasury (SICONFI), and every Futuros citation links both the BD table and the agency's own record. Futuros reads the keyless path (public one-click-download objects); BD's BigQuery lake requires the caller's own billing project and is not used. Being a mirror, BD can lag the producer: its municipal GDP reaches 2021 while IBGE/SIDRA already publishes 2023 at state level, which is why the two layers are kept separate.",
    methodology_pt:
      "A Base dos Dados é uma organização brasileira sem fins lucrativos que republica dados públicos já produzidos por órgãos do Estado, padronizados sobre o código municipal do IBGE de 7 dígitos para que as tabelas se juntem entre si. Não mede nada por conta própria: cada cifra é produzida pelo IBGE (PIB dos Municípios, população), pelo Inep (Ideb), pelo Ministério da Saúde (SIM) ou pelo Tesouro Nacional (Siconfi), e cada citação da Futuros liga tanto a tabela na BD quanto o registro da agência. A Futuros lê a via sem credenciais (objetos públicos one-click-download); o data lake BigQuery da BD exige projeto de faturamento próprio e não é usado. Sendo espelho, a BD pode ficar atrás do produtor: seu PIB municipal chega a 2021 enquanto o IBGE/SIDRA já publica 2023 no nível estadual, e por isso as duas camadas ficam separadas.",
    tier: "secondary",
    license: "cc-by",
  }),
};

/** `bd-<table-key>-<year>`. Does not shadow `bdm-` (BANXICO): the hyphen differs. */
export const PREFIXES: SourceModule["PREFIXES"] = [["bd-", "BASEDOSDADOS"]];
