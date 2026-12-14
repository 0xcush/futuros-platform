import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * SECOP II department-level aggregates (Colombia, ADM1 series, wave H).
 * Distinct from the national OCDS aggregate (key OCDS, prefix `ocds-*`):
 * this key owns only the `secop-dept-*` namespace, which is never a leading
 * segment of an `ocds-*` id, so neither ingest prunes the other.
 * License is CC BY-SA 4.0 on datos.gov.co, hence "share-alike".
 */
export const SOURCES: SourceModule["SOURCES"] = {
  SECOP_COL: srcMeta({
    key: "SECOP_COL",
    acronym: "SECOP II",
    full: "SECOP II · Contratos Electrónicos (Sistema Electrónico de Contratación Pública)",
    agency: "Agencia Nacional de Contratación Pública · Colombia Compra Eficiente",
    jurisdiction: "Colombia (32 departamentos y Bogotá D.C.)",
    url_root:
      "https://www.datos.gov.co/Gastos-Gubernamentales/SECOP-II-Contratos-Electr-nicos/jbjy-vk9h",
    cadence:
      "Actualización diaria en datos.gov.co; Futuros agrega por año calendario completo (2022-2025, el año en curso nunca se publica).",
    cadence_en:
      "Updated daily on datos.gov.co; Futuros aggregates by full calendar year (2022-2025, the current year is never published).",
    cadence_pt:
      "Atualização diária no datos.gov.co; a Futuros agrega por ano civil completo (2022-2025, o ano corrente nunca é publicado).",
    methodology:
      "Futuros ejecuta una sola consulta SoQL agregada (departamento × año de firma × modalidad) sobre el conjunto jbjy-vk9h y nunca almacena contratos individuales. Por departamento publica la participación de la contratación directa en el valor firmado, más el número de contratos, el valor contratado y el valor por contratación directa. Se excluyen contratos de más de 1 billón COP (errores de digitación, mismo tope que la serie nacional OCDS) y el grupo 'No Definido'. 'Departamento' es la sede de la entidad contratante, no el lugar de ejecución: Bogotá absorbe la contratación de las entidades nacionales. Solo cubre SECOP II; la serie empieza en 2022 porque 2020-2021 reflejan la adopción de la plataforma.",
    methodology_en:
      "Futuros runs a single aggregate SoQL query (department × signing year × procurement method) on dataset jbjy-vk9h and never stores individual contracts. For each department it publishes the direct-award share of signed value, plus contract count, contracted value and direct-award value. Contracts above 1 trillion COP (data-entry errors, same ceiling as the national OCDS series) and the 'No Definido' bucket are excluded. 'Department' is where the contracting entity sits, not where the work happens: Bogotá absorbs national-agency procurement. SECOP II only; the series starts in 2022 because 2020-2021 mostly track platform adoption.",
    methodology_pt:
      "A Futuros executa uma única consulta SoQL agregada (departamento × ano de assinatura × modalidade) sobre o conjunto jbjy-vk9h e nunca armazena contratos individuais. Para cada departamento publica a participação da contratação direta no valor assinado, além do número de contratos, do valor contratado e do valor por contratação direta. Excluem-se contratos acima de 1 trilhão de COP (erros de digitação, mesmo teto da série nacional OCDS) e o grupo 'No Definido'. 'Departamento' é a sede da entidade contratante, não o local de execução: Bogotá absorve a contratação das entidades nacionais. Cobre apenas o SECOP II; a série começa em 2022 porque 2020-2021 refletem a adoção da plataforma.",
    tier: "primary",
    license: "share-alike",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["secop-dept-", "SECOP_COL"]];
