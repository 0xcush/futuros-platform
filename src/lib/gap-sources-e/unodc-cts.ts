import { srcMeta, type SourceModule } from "./_shared";

/**
 * UNODC CTS — the United Nations Survey of Crime Trends and Operations of
 * Criminal Justice Systems, read from three of its bulk workbooks (violent and
 * sexual crime, access and functioning of justice, corruption and economic
 * crime) on the dataUNODC portal.
 *
 * A separate key from the wired `UNODC` record on purpose: that one covers the
 * homicide and prison series Futuros already ingests and cites dataunodc.un.org
 * generically, while everything here cites the specific bulk workbook the row
 * was read from, is restricted to `Rate per 100,000 population` observations,
 * and comes with its own caveats (mixed national reporting sources, recorded
 * crime ≠ incidence). Keeping the two apart keeps those caveats attached to the
 * right numbers.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  UNODC_CTS: srcMeta({
    key: "UNODC_CTS",
    acronym: "UNODC CTS",
    full: "Oficina de las Naciones Unidas contra la Droga y el Delito · Encuesta de las Naciones Unidas sobre Tendencias Delictivas y Funcionamiento de los Sistemas de Justicia Penal (CTS)",
    agency: "UNODC — Sección de Investigación y Análisis de Tendencias (Viena), portal dataUNODC",
    jurisdiction: "Global (los 25 países Futuros; cobertura efectiva 11–23 según la serie)",
    url_root: "https://data.unodc.org",
    cadence:
      "Anual: los Estados responden el cuestionario CTS cada año y UNODC republica los libros de trabajo completos varias veces al año (las copias leídas aquí son de noviembre y diciembre de 2025).",
    cadence_en:
      "Annual: states answer the CTS questionnaire each year and UNODC republishes the full workbooks several times a year (the copies read here are from November and December 2025).",
    cadence_pt:
      "Anual: os Estados respondem ao questionário CTS a cada ano e o UNODC republica as planilhas completas várias vezes ao ano (as cópias lidas aqui são de novembro e dezembro de 2025).",
    methodology:
      "La CTS recoge de los ministerios de interior, justicia y fiscalías los delitos registrados por la policía y el flujo de personas por el sistema penal, bajo la clasificación ICCS. Futuros ingiere únicamente las filas con unidad «Rate per 100,000 population» y con Sexo = Total y Edad = Total: los conteos no son comparables entre países y las tasas por sexo se publican sobre la población total, no sobre la población de ese sexo. Se toman las series que ninguna otra fuente del corpus aporta — violencia no letal y sexual, hurto, robo, fraude, corrupción, lavado, ciberdelito y delitos ambientales, y sobre todo la capacidad y el rendimiento del sistema de justicia (policías, fiscales, jueces y personal penitenciario por 100.000 habitantes; personas detenidas, procesadas y condenadas, en total y por homicidio, violación, soborno y drogas). Se excluyen la prevalencia de soborno (ya ingerida como ODS 16.5.1) y las series de homicidio y población penitenciaria, ya presentes. Advertencia central: es delito registrado, no incidencia; refleja también la capacidad de denuncia y de registro. Cobertura desigual (Cuba y Haití casi ausentes) y fuentes mixtas (CTS, ministerios, ONG y tasas calculadas por UNODC). Atribución a UNODC obligatoria; los términos exactos de redistribución no pudieron verificarse en línea, por lo que se registra la postura conservadora «no comercial». UNODC no publica un permalink por país e indicador para la CTS: la cita apunta al libro Excel exacto y versionado que contiene la fila — el archivo dataportal del que se leyó el dato — que es el objetivo honesto disponible.",
    methodology_en:
      "The CTS collects police-recorded offences and the flow of people through the criminal justice system from interior ministries, justice ministries and prosecution services, under the ICCS classification. Futuros ingests only rows whose unit is 'Rate per 100,000 population' with Sex = Total and Age = Total: counts are not comparable across countries, and the sex-split rates are published against the whole population rather than the population of that sex. It takes the series no other source in the corpus carries — non-lethal and sexual violence, theft, robbery, fraud, corruption, money laundering, cybercrime and environmental offences, and above all the capacity and throughput of the justice system (police, prosecutors, judges and prison staff per 100,000 inhabitants; persons arrested, prosecuted and convicted, in total and for homicide, rape, bribery and drug offences). Bribery prevalence (already ingested as SDG 16.5.1) and the homicide and prison-population series (already present) are excluded. Core caveat: this is recorded crime, not incidence, and it also reflects reporting and recording capacity. Coverage is uneven (Cuba and Haiti nearly absent) and the underlying sources are mixed (CTS, ministries, NGOs and rates computed by UNODC). Attribution to UNODC is required; the exact redistribution terms could not be verified online, so the conservative 'non-commercial' posture is recorded. UNODC publishes no per-country, per-indicator permalink for the CTS: the citation points at the exact versioned Excel workbook containing the row — the dataportal file the value was read from — which is the honest target available.",
    methodology_pt:
      "A CTS coleta, junto a ministérios do interior e da justiça e a ministérios públicos, os delitos registrados pela polícia e o fluxo de pessoas pelo sistema penal, sob a classificação ICCS. A Futuros ingere apenas as linhas cuja unidade é 'Rate per 100,000 population' com Sexo = Total e Idade = Total: as contagens não são comparáveis entre países e as taxas por sexo são publicadas sobre a população total, não sobre a população daquele sexo. Toma as séries que nenhuma outra fonte do corpus oferece — violência não letal e sexual, furto, roubo, fraude, corrupção, lavagem de dinheiro, cibercrime e crimes ambientais e, sobretudo, a capacidade e a vazão do sistema de justiça (policiais, promotores, juízes e pessoal penitenciário por 100.000 habitantes; pessoas presas, processadas e condenadas, no total e por homicídio, estupro, suborno e drogas). Ficam de fora a prevalência de suborno (já ingerida como ODS 16.5.1) e as séries de homicídio e população prisional, já presentes. Ressalva central: trata-se de crime registrado, não de incidência, e reflete também a capacidade de denúncia e de registro. A cobertura é desigual (Cuba e Haiti quase ausentes) e as fontes subjacentes são mistas (CTS, ministérios, ONGs e taxas calculadas pelo UNODC). A atribuição ao UNODC é obrigatória; os termos exatos de redistribuição não puderam ser verificados on-line, de modo que se registra a postura conservadora 'não comercial'. O UNODC não publica um permalink por país e indicador para a CTS: a citação aponta para a planilha Excel exata e versionada que contém a linha — o arquivo do dataportal de onde o dado foi lido — que é o alvo honesto disponível.",
    tier: "primary",
    license: "non-commercial",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["unodccts-", "UNODC_CTS"]];
