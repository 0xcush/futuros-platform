/**
 * São Paulo municipio (IBGE código 3550308) — the one first-cohort city that is
 * a genuinely finer grain than its ADM1 unit (São Paulo STATE holds the
 * `sao-paulo` slug in parameter-cache-adm1; hence the sibling city store).
 *
 * All values probed and re-verified 2026-09-01 against IBGE SIDRA N6 (keyless).
 * PIB per cápita mirrors bake-adm1-ibge: PIB municipal 2023 (SIDRA 5938 v37,
 * Mil R$) ÷ población del Censo 2022 (SIDRA 4714 v93) — IBGE publica sin
 * estimaciones de población 2022-2023, y usa ese mismo denominador censal en su
 * propio per cápita municipal. Municipal Gini/rendimiento-by-class do NOT exist
 * at N6 (tables 10301/10315 are N1-N3 only) — not imputed, simply absent.
 */

import type { CitySpec } from "../city-lib";

export const BRA_SAO_PAULO: CitySpec = {
  iso3: "BRA",
  slug: "sao-paulo",
  source: "IBGE · Censo Demográfico 2022 / PIB dos Municípios",
  coverage: "official",
  note_es:
    "SIDRA de IBGE sirve el grano municipal (N6) sin llave. El PIB per cápita es " +
    "PIB municipal 2023 ÷ población del Censo 2022 — el mismo denominador censal " +
    "que usa IBGE (no publicó estimaciones de población 2022-2023). Gini y " +
    "rendimiento por clases del Censo 2022 no existen a nivel municipal " +
    "(tablas 10301/10315 son N1-N3); se omiten, nunca se imputan.",
  indicators: [
    {
      key: "poblacion",
      label_es: "Población residente (Censo 2022)",
      unit_es: "personas",
      year: 2022,
      value: 11451999,
      citation: {
        id: "ibge-pop-mun-sao-paulo-2022",
        source: "IBGE · Censo Demográfico 2022",
        title: "População residente · Município de São Paulo (SIDRA 4714, var. 93)",
        url: "https://apisidra.ibge.gov.br/values/t/4714/n6/3550308/v/93/p/2022",
      },
      source_url: "https://apisidra.ibge.gov.br/values/t/4714/n6/3550308/v/93/p/2022",
      coverage: "official",
      notes_es: "Censo Demográfico 2022, tabla SIDRA 4714, variable 93, nivel N6 (municipio).",
    },
    {
      key: "pib_per_capita",
      label_es: "PIB per cápita (2023, R$ corrientes)",
      unit_es: "R$/hab.",
      year: 2023,
      derive: { numerator: 1066825105, denominator: 11451999, scale: 1000 },
      round: 2,
      citation: {
        id: "ibge-pib-pc-mun-sao-paulo-2023",
        source: "IBGE · PIB dos Municípios",
        title: "PIB a preços correntes · Município de São Paulo, 2023 (SIDRA 5938, var. 37)",
        url: "https://apisidra.ibge.gov.br/values/t/5938/n6/3550308/v/37/p/2023",
      },
      source_url: "https://apisidra.ibge.gov.br/values/t/5938/n6/3550308/v/37/p/2023",
      coverage: "official",
      notes_es:
        "Cociente transparente: PIB 2023 (1.066.825.105 mil R$, SIDRA 5938 v37, " +
        "vigencia confirmada vía metadados periodicidade.fim=2023) ÷ población del " +
        "Censo 2022 (SIDRA 4714 v93). Valor nativo en reales; sin supuesto cambiario.",
    },
    {
      key: "alfabetizacion",
      label_es: "Tasa de alfabetización (15 años o más, Censo 2022)",
      unit_es: "%",
      year: 2022,
      value: 97.42,
      citation: {
        id: "ibge-alfabetizacion-mun-sao-paulo-2022",
        source: "IBGE · Censo Demográfico 2022",
        title: "Taxa de alfabetização 15+ · Município de São Paulo (SIDRA 9543, var. 2513)",
        url: "https://apisidra.ibge.gov.br/values/t/9543/n6/3550308/v/2513/p/2022",
      },
      source_url: "https://apisidra.ibge.gov.br/values/t/9543/n6/3550308/v/2513/p/2022",
      coverage: "official",
      notes_es: "Celda Total/Total/Total (sexo, cor ou raça, idade) de la tabla SIDRA 9543.",
    },
    {
      key: "rendimiento_domiciliar_pc",
      label_es: "Rendimiento nominal medio mensual domiciliario per cápita (Censo 2022)",
      unit_es: "R$/mes",
      year: 2022,
      value: 2713.36,
      citation: {
        id: "ibge-rendimiento-mun-sao-paulo-2022",
        source: "IBGE · Censo Demográfico 2022",
        title: "Rendimento domiciliar per capita médio · Município de São Paulo (SIDRA 10295, var. 13431)",
        url: "https://apisidra.ibge.gov.br/values/t/10295/n6/3550308/v/13431/p/2022",
      },
      source_url: "https://apisidra.ibge.gov.br/values/t/10295/n6/3550308/v/13431/p/2022",
      coverage: "official",
      notes_es:
        "Moradores en domicilios particulares permanentes ocupados; la misma tabla " +
        "publica la mediana (R$ 1.340,00, var. 13534).",
    },
    {
      key: "densidad",
      label_es: "Densidad demográfica (Censo 2022)",
      unit_es: "hab./km²",
      year: 2022,
      value: 7528.26,
      citation: {
        id: "ibge-densidad-mun-sao-paulo-2022",
        source: "IBGE · Censo Demográfico 2022",
        title: "Densidade demográfica · Município de São Paulo (SIDRA 4714, var. 614)",
        url: "https://apisidra.ibge.gov.br/values/t/4714/n6/3550308/v/614/p/2022",
      },
      source_url: "https://apisidra.ibge.gov.br/values/t/4714/n6/3550308/v/614/p/2022",
      coverage: "official",
      notes_es: "Área territorial 1.521,202 km² (var. 6318 de la misma tabla).",
    },
  ],
};
