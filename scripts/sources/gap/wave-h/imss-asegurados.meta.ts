import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * IMSS · Asegurados (datos.imss.gob.mx). Mexico only, ADM1 (32 entidades).
 * Citation ids: `imss-asg-<ta|sbc|aseg|eventual>-mex-<YYYY-MM>`. The prefix is
 * `imss-asg-`, not `imss-`, so it never claims the legacy `imss-mex-*` id.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  IMSS: srcMeta({
    key: "IMSS",
    acronym: "IMSS",
    full: "Instituto Mexicano del Seguro Social · Datos abiertos, Asegurados (asg)",
    agency: "Instituto Mexicano del Seguro Social (IMSS)",
    jurisdiction: "México (32 entidades federativas)",
    url_root: "http://datos.imss.gob.mx/",
    cadence: "Mensual (corte al último día del mes; publicado ~8 días después).",
    cadence_en: "Monthly (month-end snapshot; published ~8 days later).",
    cadence_pt: "Mensal (corte no último dia do mês; publicado ~8 dias depois).",
    methodology:
      "Registro administrativo del IMSS: cada archivo mensual asg-AAAA-MM-DD.csv desagrega asegurados, puestos de trabajo afiliados (ta), eventuales urbanos y del campo (teu, tec) y masa salarial por entidad, municipio, sector, tamaño de patrón, sexo y edad. Futuros suma por cve_entidad INEGI y publica cuatro series: puestos afiliados, asegurados totales, salario base de cotización diario promedio (masa_sal_ta / ta_sal, pesos corrientes) y proporción de empleo eventual. La serie anual usa el corte de diciembre; el último mes publicado se agrega aparte. Mide empleo formal afiliado, no empleo total: la informalidad queda fuera por construcción.",
    methodology_en:
      "IMSS administrative register: each monthly asg-YYYY-MM-DD.csv breaks down insured people, registered jobs (ta), urban and rural temporary jobs (teu, tec) and wage mass by state, municipality, sector, employer size, sex and age. Futuros sums by INEGI cve_entidad and publishes four series: registered jobs, total insured, average daily contribution base wage (masa_sal_ta / ta_sal, current pesos) and temporary-job share. The annual series uses the December snapshot; the newest published month is added separately. It measures formal registered employment, not total employment: informality is excluded by construction.",
    methodology_pt:
      "Registro administrativo do IMSS: cada arquivo mensal asg-AAAA-MM-DD.csv desagrega segurados, postos de trabalho filiados (ta), eventuais urbanos e rurais (teu, tec) e massa salarial por estado, município, setor, porte do empregador, sexo e idade. A Futuros soma por cve_entidad do INEGI e publica quatro séries: postos filiados, segurados totais, salário-base de contribuição diário médio (masa_sal_ta / ta_sal, pesos correntes) e participação do emprego eventual. A série anual usa o corte de dezembro; o mês mais recente é agregado à parte. Mede emprego formal filiado, não emprego total: a informalidade fica de fora por construção.",
    tier: "primary",
    license: "open",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["imss-asg-", "IMSS"]];
