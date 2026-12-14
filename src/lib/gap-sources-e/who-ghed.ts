import { srcMeta, type SourceModule } from "./_shared";

/**
 * WHO GHED — the Global Health Expenditure Database, the WHO's own health
 * accounts compilation (SHA 2011) and the upstream origin of the health-spending
 * series the World Bank, OWID and PAHO republish. Downloaded as one keyless
 * ~39 MB workbook from apps.who.int/nha/database; the citations point at the WHO
 * GHO OData mirror per country where GHO republishes the code, and at the GHED
 * file itself for the PPP, scheme-mix and macro variables GHO does not carry.
 *
 * Licence: WHO publishing/copyright policy (CC BY-NC-SA 3.0 IGO) — attribution,
 * non-commercial, share-alike. Recorded as `non-commercial`, the stricter of the
 * two legs the registry vocabulary can express; the share-alike obligation is
 * spelled out in the methodology text so a human reading the citation drawer
 * sees it. Stricter than the PAHO CC BY-NC 3.0 IGO already in the corpus.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  WHO_GHED: srcMeta({
    key: "WHO_GHED",
    acronym: "OMS GHED",
    full: "Organización Mundial de la Salud · Base de datos mundial de gasto en salud (GHED)",
    agency: "Organización Mundial de la Salud (OMS / WHO), Ginebra — Departamento de Gobernanza y Financiamiento de los Sistemas de Salud",
    jurisdiction: "Global (los 25 países Futuros)",
    url_root: "https://apps.who.int/nha/database",
    cadence:
      "Anual: una actualización en diciembre agrega el año de referencia más reciente y revisa la serie completa (la edición vigente, del 12 de diciembre de 2025, incorporó 2023).",
    cadence_en:
      "Annual: a December update adds the most recent reference year and revises the whole series (the current edition, 12 December 2025, added 2023).",
    cadence_pt:
      "Anual: uma atualização em dezembro acrescenta o ano de referência mais recente e revisa a série completa (a edição vigente, de 12 de dezembro de 2025, incorporou 2023).",
    methodology:
      "La OMS compila las cuentas de salud de cada país bajo el System of Health Accounts 2011, que clasifica el gasto por fuente de financiamiento (FS), esquema (HF) y proveedor (HP); es la fuente original de la que derivan las series de gasto en salud del Banco Mundial, de OWID y de la OPS. Futuros no reingiere el gasto corriente como % del PIB ni el gasto de bolsillo, que ya están en el corpus por esas vías: toma lo que ninguna otra fuente aporta — la prioridad fiscal de la salud (GGHE-D sobre el gasto público total), la participación pública en el gasto corriente, los niveles per cápita en US$ y en $ PPA, el financiamiento externo y la composición por esquemas (seguridad social, seguros voluntarios, arreglos obligatorios). La serie se corta en 2023: 2024 es preliminar y solo existe para Chile y Colombia. La cobertura no es pareja: Venezuela empieza en 2018, las series per cápita en US$ de Cuba terminan en 2020 y el financiamiento externo de Perú en 2019. Licencia CC BY-NC-SA 3.0 IGO: atribución, uso no comercial y misma licencia.",
    methodology_en:
      "WHO compiles each country's health accounts under the System of Health Accounts 2011, which classifies spending by financing source (FS), scheme (HF) and provider (HP); it is the original source behind the health-expenditure series republished by the World Bank, OWID and PAHO. Futuros does not re-ingest current health expenditure as % of GDP or out-of-pocket share, which the corpus already carries through those channels: it takes what no other source provides — the fiscal priority of health (GGHE-D over total government expenditure), the public share of current health expenditure, per-capita levels in US$ and PPP int$, external financing, and the scheme mix (social health insurance, voluntary insurance, compulsory arrangements). The series is cut at 2023: 2024 is preliminary and exists only for Chile and Colombia. Coverage is uneven: Venezuela starts in 2018, Cuba's US$ per-capita series end in 2020 and Peru's external financing in 2019. Licensed CC BY-NC-SA 3.0 IGO: attribution, non-commercial, share-alike.",
    methodology_pt:
      "A OMS compila as contas de saúde de cada país sob o System of Health Accounts 2011, que classifica o gasto por fonte de financiamento (FS), esquema (HF) e prestador (HP); é a fonte original das séries de gasto em saúde republicadas pelo Banco Mundial, pela OWID e pela OPAS. A Futuros não reingere o gasto corrente como % do PIB nem o gasto direto do bolso, já presentes no corpus por essas vias: toma o que nenhuma outra fonte oferece — a prioridade fiscal da saúde (GGHE-D sobre o gasto público total), a participação pública no gasto corrente, os níveis per capita em US$ e em $ PPC, o financiamento externo e a composição por esquemas (seguridade social, seguros voluntários, arranjos obrigatórios). A série é cortada em 2023: 2024 é preliminar e existe apenas para Chile e Colômbia. A cobertura é desigual: a Venezuela começa em 2018, as séries per capita em US$ de Cuba terminam em 2020 e o financiamento externo do Peru em 2019. Licença CC BY-NC-SA 3.0 IGO: atribuição, uso não comercial e compartilhamento pela mesma licença.",
    tier: "primary",
    license: "non-commercial",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["ghed-", "WHO_GHED"]];
