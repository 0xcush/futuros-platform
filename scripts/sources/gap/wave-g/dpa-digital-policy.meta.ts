import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * Digital Policy Alert (SGEPT, St. Gallen). Keyless path via the site's own
 * JSON backend; the keyed API (DPA_API_KEY) is not required. CC BY-NC 4.0.
 * Key DPALERT is distinct from the catalog records DIGITAL_POLICY_ALERT(_REG)
 * in scripts/sources/registry/*, which are metadata only.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  DPALERT: srcMeta({
    key: "DPALERT",
    acronym: "DPA",
    full: "Digital Policy Alert",
    agency: "St. Gallen Endowment for Prosperity through Trade (SGEPT)",
    jurisdiction: "Global (16 de los 25 países Futuros sobre el umbral de cobertura)",
    url_root: "https://digitalpolicyalert.org/",
    cadence: "Diaria (eventos); Futuros agrega por año calendario completo.",
    cadence_en: "Daily (events); Futuros aggregates by complete calendar year.",
    cadence_pt: "Diária (eventos); a Futuros agrega por ano civil completo.",
    methodology:
      "Rastreador de acciones de política digital (datos, IA, moderación de contenido, competencia, comercio digital, tributación) con fuentes oficiales por evento. Futuros cuenta, por país y año calendario completo desde 2021, los eventos en que DPA nombra al país como implementador, incluidos acuerdos y declaraciones conjuntas; no cuenta acciones de grupos (OMC, ONU, región ALC). Sólo entran países con al menos 10 eventos en la ventana: por debajo, el conteo refleja la cobertura del monitor y no la actividad regulatoria. Indicador neutral (no entra al índice compuesto). Licencia CC BY-NC 4.0.",
    methodology_en:
      "Tracker of digital-policy actions (data, AI, content moderation, competition, digital trade, taxation) with official sources per event. Futuros counts, per country and complete calendar year since 2021, the events in which DPA names the country as an implementer, joint agreements and statements included; actions by groups (WTO, UN, the LAC region) are not counted. Only countries with at least 10 events in the window enter: below that, the count reflects the monitor's coverage rather than regulatory activity. Neutral indicator (excluded from the composite). Licence CC BY-NC 4.0.",
    methodology_pt:
      "Rastreador de ações de política digital (dados, IA, moderação de conteúdo, concorrência, comércio digital, tributação) com fontes oficiais por evento. A Futuros conta, por país e ano civil completo desde 2021, os eventos em que a DPA nomeia o país como implementador, incluindo acordos e declarações conjuntas; ações de grupos (OMC, ONU, região ALC) não são contadas. Só entram países com pelo menos 10 eventos na janela: abaixo disso, a contagem reflete a cobertura do monitor e não a atividade regulatória. Indicador neutro (fora do índice composto). Licença CC BY-NC 4.0.",
    tier: "secondary",
    license: "non-commercial",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["dpalert-events-", "DPALERT"],
  ["dpalert-", "DPALERT"],
];
