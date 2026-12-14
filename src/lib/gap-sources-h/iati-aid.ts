import { srcMeta, type SourceModule } from "../gap-sources-e/_shared";

/**
 * IATI aid activities, queried through d-portal (IATI Secretariat).
 * Key `IATI` matches the existing SOURCE_REGISTRY_V2 catalog record in
 * scripts/sources/registry/sources.ts. Not present in SOURCE_REGISTRY, so the
 * gap table owns it. Citation ids are `iati-aid-<metric>-<iso3>-<year>`.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  IATI: srcMeta({
    key: "IATI",
    acronym: "IATI",
    full: "Iniciativa Internacional para la Transparencia de la Ayuda (IATI) · d-portal",
    agency: "Secretaría de IATI (UNDP, UNOPS y Development Initiatives); d-portal.org",
    jurisdiction: "Global (25 países Futuros como receptores)",
    url_root: "https://d-portal.org/",
    cadence: "Continua (registro actualizado a diario); Futuros agrega por año calendario completo.",
    cadence_en: "Continuous (registry refreshed daily); Futuros aggregates by complete calendar year.",
    cadence_pt: "Contínua (registro atualizado diariamente); a Futuros agrega por ano civil completo.",
    methodology:
      "IATI reúne las transacciones que cada donante, banco o agencia publica sobre sus actividades de cooperación, bajo la licencia abierta que declara cada publicador. Futuros consulta d-portal, la capa de consulta abierta de la Secretaría de IATI, y suma por país receptor y año calendario completo los desembolsos (código D) y compromisos (código C) en USD corrientes, ponderados por el porcentaje de país declarado en cada actividad. Una serie adicional excluye nueve bancos multilaterales de desarrollo (IFC, Banco Mundial, BID, BID Invest, BCIE, CAF, BDC, FONPLATA, BEI), cuyos préstamos son voluminosos y concentrados. Advertencias: los flujos intermediados pueden contarse dos veces si los reportan financiador e implementador, los préstamos bilaterales (p. ej. JICA, AFD) siguen incluidos, la cobertura de publicadores creció con el tiempo y el año en curso se omite por incompleto. Sin imputación.",
    methodology_en:
      "IATI collects the transactions that each donor, bank or agency publishes about its cooperation activities, under the open licence each publisher declares. Futuros queries d-portal, the IATI Secretariat's open query layer, and sums disbursements (code D) and commitments (code C) in current USD by recipient country and complete calendar year, weighted by the country percentage declared on each activity. An additional series excludes nine multilateral development banks (IFC, World Bank, IDB, IDB Invest, CABEI, CAF, CDB, FONPLATA, EIB), whose loans are large and lumpy. Caveats: pass-through flows can be double-counted when both funder and implementer report them, bilateral loans (e.g. JICA, AFD) remain included, publisher coverage grew over time, and the running year is omitted as incomplete. No imputation.",
    methodology_pt:
      "A IATI reúne as transações que cada doador, banco ou agência publica sobre suas atividades de cooperação, sob a licença aberta declarada por cada publicador. A Futuros consulta o d-portal, a camada aberta de consulta do Secretariado da IATI, e soma por país receptor e ano civil completo os desembolsos (código D) e compromissos (código C) em USD correntes, ponderados pelo percentual de país declarado em cada atividade. Uma série adicional exclui nove bancos multilaterais de desenvolvimento (IFC, Banco Mundial, BID, BID Invest, BCIE, CAF, BDC, FONPLATA, BEI), cujos empréstimos são volumosos e concentrados. Ressalvas: fluxos intermediados podem ser contados duas vezes quando financiador e implementador os reportam, empréstimos bilaterais (p. ex. JICA, AFD) continuam incluídos, a cobertura de publicadores cresceu com o tempo e o ano corrente é omitido por estar incompleto. Sem imputação.",
    tier: "secondary",
    license: "open",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["iati-aid-disbnomdb-", "IATI"],
  ["iati-aid-commit-", "IATI"],
  ["iati-aid-disb-", "IATI"],
  ["iati-aid-", "IATI"],
];
