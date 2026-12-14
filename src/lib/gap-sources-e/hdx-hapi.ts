import { srcMeta, type SourceModule } from "./_shared";

/**
 * OCHA HDX HAPI — the Humanitarian API of the Centre for Humanitarian Data.
 *
 * Three things a reader of the citation drawer needs to know:
 *   1. HAPI is a REPUBLISHER. Every number it serves belongs to an upstream
 *      publisher (ACLED, OCHA FTS, OPHI/UNDP, IPC, IOM, WFP, UNHCR); HAPI's
 *      contribution is the normalization — one schema, ISO3 codes, p-codes and
 *      explicit reference periods. Hence `tier: "secondary"`.
 *   2. Its LAC coverage is thin and crisis-shaped: the humanitarian-needs, IPC
 *      food-security, IDP and operational-presence series exist for only three
 *      to seven of the 25 Futuros countries, so Futuros does not ingest them.
 *   3. The licence travels per upstream dataset (HDX records them as "Other").
 *      ACLED's terms — attribution, non-commercial — are the strictest leg of
 *      what Futuros takes, so the whole record is registered `non-commercial`.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  HDX_HAPI: srcMeta({
    key: "HDX_HAPI",
    acronym: "HDX HAPI",
    full: "Humanitarian API (HAPI) del Humanitarian Data Exchange (HDX)",
    agency:
      "Oficina de Coordinación de Asuntos Humanitarios de las Naciones Unidas (OCHA) — Centre for Humanitarian Data, La Haya",
    jurisdiction: "Global (los 25 países Futuros; cobertura desigual, ver metodología)",
    url_root: "https://hapi.humdata.org",
    cadence:
      "HAPI se refresca a diario, pero cada serie hereda la cadencia de su fuente: los eventos de ACLED son semanales y se agregan por mes; el financiamiento de OCHA FTS se actualiza de forma continua a medida que se registran las contribuciones; el IPM global de OPHI/PNUD se revisa una vez al año y solo cambia cuando hay una encuesta nueva.",
    cadence_en:
      "HAPI refreshes daily, but each series inherits its upstream cadence: ACLED events are weekly and aggregated monthly; OCHA FTS funding updates continuously as contributions are recorded; the OPHI/UNDP global MPI is revised annually and only moves when a new survey lands.",
    cadence_pt:
      "O HAPI é atualizado diariamente, mas cada série herda a cadência de sua fonte: os eventos da ACLED são semanais e agregados por mês; o financiamento do OCHA FTS é atualizado continuamente à medida que as contribuições são registradas; o IPM global do OPHI/PNUD é revisado uma vez por ano e só muda quando há uma nova pesquisa.",
    methodology:
      "HAPI normaliza en un solo esquema los conjuntos que OCHA cura en HDX; no produce datos propios. Futuros toma únicamente lo que ninguna fuente ya cableada cubre. De ACLED: eventos de manifestación (protestas y disturbios) y violencia dirigida contra civiles, con sus muertes; se excluye el agregado de violencia política porque duplica la serie de UCDP ya ingerida, y las categorías de ACLED no son mutuamente excluyentes, así que nunca se suman entre sí. Solo se emiten años calendario con los doce meses presentes, lo que descarta el año en curso. Colombia, Haití y Venezuela no tienen filas nacionales en HAPI: su total se obtiene sumando las filas de nivel admin2, de modo que quedan fuera los eventos que HAPI no pudo mapear a un municipio. De OCHA FTS: requerimientos y cobertura de los llamamientos humanitarios con nombre —se descartan las filas 'Not specified', que son fondos sin llamamiento y sin requerimiento contra el cual medir— y se corta en el último año completo porque FTS contabiliza contribuciones plurianuales en años futuros. De OPHI/PNUD: el IPM global a nivel nacional (incidencia, intensidad, pobreza severa y vulnerabilidad), cuyos periodos son rondas de encuesta, no años; solo 14 de los 25 países tienen dos o más rondas. No se ingieren las series de IPC, necesidades humanitarias, desplazamiento interno ni presencia operacional: cubren entre 3 y 7 de los 25 países. Licencia por fuente; ACLED exige atribución y uso no comercial.",
    methodology_en:
      "HAPI normalizes into a single schema the datasets OCHA curates on HDX; it produces no data of its own. Futuros takes only what no already-wired source covers. From ACLED: demonstration events (protests and riots) and civilian-targeting events with their fatalities; the political-violence aggregate is excluded because it duplicates the already-ingested UCDP series, and ACLED's categories are not mutually exclusive, so they are never summed together. Only calendar years with all twelve months present are emitted, which drops the year in progress. Colombia, Haiti and Venezuela have no national rows in HAPI: their totals are summed from admin2 rows, so events HAPI could not map to a municipality are missing. From OCHA FTS: requirements and funding coverage of named humanitarian appeals — the 'Not specified' rows, which are funding outside any appeal and carry no requirement to measure against, are dropped — cut at the last complete year because FTS books multi-year contributions into future years. From OPHI/UNDP: the national global MPI (headcount, intensity, severe poverty, vulnerability), whose reference periods are survey rounds rather than years; only 14 of the 25 countries have two or more rounds. The IPC, humanitarian-needs, internal-displacement and operational-presence series are not ingested: they cover between 3 and 7 of the 25 countries. Licensing is per upstream source; ACLED requires attribution and non-commercial use.",
    methodology_pt:
      "O HAPI normaliza em um único esquema os conjuntos que a OCHA cura no HDX; não produz dados próprios. A Futuros toma apenas o que nenhuma fonte já integrada cobre. Da ACLED: eventos de manifestação (protestos e distúrbios) e de violência dirigida contra civis, com suas mortes; exclui-se o agregado de violência política por duplicar a série do UCDP já ingerida, e as categorias da ACLED não são mutuamente excludentes, de modo que nunca são somadas entre si. Só se emitem anos-calendário com os doze meses presentes, o que descarta o ano em curso. Colômbia, Haiti e Venezuela não têm linhas nacionais no HAPI: seu total vem da soma das linhas de nível admin2, ficando de fora os eventos que o HAPI não conseguiu mapear a um município. Do OCHA FTS: requisitos e cobertura dos apelos humanitários nomeados — descartam-se as linhas 'Not specified', que são recursos sem apelo e sem requisito contra o qual medir — com corte no último ano completo, pois o FTS registra contribuições plurianuais em anos futuros. Do OPHI/PNUD: o IPM global nacional (incidência, intensidade, pobreza severa e vulnerabilidade), cujos períodos são rodadas de pesquisa e não anos; apenas 14 dos 25 países têm duas ou mais rodadas. As séries de IPC, necessidades humanitárias, deslocamento interno e presença operacional não são ingeridas: cobrem entre 3 e 7 dos 25 países. Licença por fonte; a ACLED exige atribuição e uso não comercial.",
    tier: "secondary",
    license: "non-commercial",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["hdxhapi-", "HDX_HAPI"]];
