import { srcMeta, type SourceModule } from "./_shared";

/**
 * Two internet-measurement publishers, one module (they are ingested by one
 * adapter file because they answer the same question from the two ends of the
 * wire: who operates the network, and what it delivers).
 *
 *   RIPESTAT — the RIPE NCC's public data service. The `country-resource-stats`
 *              data call is derived from RIS (Routing Information Service), the
 *              RIPE NCC's global BGP collector network, plus the five RIRs'
 *              delegated-statistics files.
 *   MLAB_NDT — Measurement Lab's open NDT statistics. The test data are CC0
 *              ("No Rights Reserved", stated at measurementlab.net/data); note
 *              that M-Lab's *site material* carries CC BY-NC-SA, which does not
 *              apply to the measurements themselves.
 *
 * Both `url_root`s are landing pages: the adapter's `source_url(iso3)` resolves
 * to a per-country data call / per-country-year JSON artifact.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  RIPESTAT: srcMeta({
    key: "RIPESTAT",
    acronym: "RIPEstat",
    full: "RIPE NCC · RIPEstat — country resource statistics (Routing Information Service)",
    agency: "Réseaux IP Européens Network Coordination Centre (RIPE NCC), Ámsterdam",
    jurisdiction: "Global (los 25 países Futuros, identificados por código ISO2)",
    url_root: "https://stat.ripe.net",
    cadence:
      "Continua: la serie se recalcula semanalmente (la API también entrega resoluciones de 5 minutos, 1 hora y 1 día). Las observaciones disponibles van del 2016-01-04 al 2025-12-29; Futuros consulta la ventana completa en cada ejecución.",
    cadence_en:
      "Continuous: the series is recomputed weekly (the API also serves 5-minute, 1-hour and 1-day resolutions). Available observations run from 2016-01-04 to 2025-12-29; Futuros queries the full window on every run.",
    cadence_pt:
      "Contínua: a série é recalculada semanalmente (a API também entrega resoluções de 5 minutos, 1 hora e 1 dia). As observações disponíveis vão de 2016-01-04 a 2025-12-29; a Futuros consulta a janela completa a cada execução.",
    methodology:
      "El RIPE NCC opera RIS, una red de colectores BGP que registra qué prefijos y qué sistemas autónomos (ASN) están efectivamente anunciados en la tabla de ruteo global, y publica el conteo por país en el dato country-resource-stats. Futuros toma cuatro columnas: ASN vistos en ruteo (asns_ris), ASN registrados al país (asns_stats), y prefijos IPv4 e IPv6 anunciados (v4/v6_prefixes_ris). Dos advertencias que el lector necesita: las columnas de prefijos por registro (v4_prefixes_stats, v6_prefixes_stats) vienen con el centinela -1 en las 522 semanas de los 25 países, así que se descartan; y a resolución semanal cada fila es un promedio de la semana, no una foto, por lo que aparecen valores fraccionarios. El pliegue anual es la mediana de las semanas del año, exigiendo al menos 26 semanas; 2026 se excluye por estar en curso. El conteo de prefijos IPv4 se marca como neutro: puede crecer por más espacio o por desagregación del mismo espacio. Servicio público gratuito del RIPE NCC, sin licencia CC declarada.",
    methodology_en:
      "The RIPE NCC operates RIS, a network of BGP collectors that records which prefixes and which autonomous systems (ASNs) are actually announced in the global routing table, and publishes the per-country counts in the country-resource-stats data call. Futuros takes four columns: ASNs seen in routing (asns_ris), ASNs registered to the country (asns_stats), and IPv4 and IPv6 prefixes announced (v4/v6_prefixes_ris). Two caveats the reader needs: the registry-side prefix columns (v4_prefixes_stats, v6_prefixes_stats) return the sentinel -1 in all 522 weeks of all 25 countries and are therefore dropped; and at weekly resolution each row is an average over the week, not a snapshot, which is why fractional values appear. The annual fold is the median of that year's weeks, requiring at least 26 weeks; 2026 is excluded as an in-progress year. The IPv4 prefix count is flagged neutral: it can grow from more address space or from de-aggregation of the same space. A free public service of the RIPE NCC, with no CC licence asserted.",
    methodology_pt:
      "O RIPE NCC opera o RIS, uma rede de coletores BGP que registra quais prefixos e quais sistemas autônomos (ASN) estão efetivamente anunciados na tabela de roteamento global, e publica a contagem por país no dado country-resource-stats. A Futuros usa quatro colunas: ASN vistos em roteamento (asns_ris), ASN registrados ao país (asns_stats) e prefixos IPv4 e IPv6 anunciados (v4/v6_prefixes_ris). Dois avisos necessários: as colunas de prefixos do lado registro (v4_prefixes_stats, v6_prefixes_stats) trazem o sentinela -1 nas 522 semanas dos 25 países e por isso são descartadas; e na resolução semanal cada linha é uma média da semana, não uma foto, daí os valores fracionários. A dobra anual é a mediana das semanas do ano, exigindo ao menos 26 semanas; 2026 é excluído por estar em curso. A contagem de prefixos IPv4 é marcada como neutra: pode crescer por mais espaço ou por desagregação do mesmo espaço. Serviço público gratuito do RIPE NCC, sem licença CC declarada.",
    tier: "primary",
    license: "open",
  }),

  MLAB_NDT: srcMeta({
    key: "MLAB_NDT",
    acronym: "M-Lab NDT",
    full: "Measurement Lab (M-Lab) · estadísticas abiertas de la prueba NDT (Network Diagnostic Tool)",
    agency: "Measurement Lab — consorcio de instituciones de investigación, empresas y Code for Science & Society",
    jurisdiction: "Global (los 25 países Futuros; el depósito indexa por continente y código ISO2)",
    url_root: "https://www.measurementlab.net",
    cadence:
      "Panel congelado: el depósito publicaba archivos diarios agregados por país y año, pero se detuvo el 2024-03-26. Hay cuatro años completos (2020-2023) y un 2024 parcial de 86 días que Futuros descarta. No es una serie que se actualice.",
    cadence_en:
      "Frozen panel: the repository published daily aggregates per country and year but stopped on 2024-03-26. There are four complete years (2020-2023) plus a partial 2024 of 86 days that Futuros discards. This is not a refreshing series.",
    cadence_pt:
      "Painel congelado: o repositório publicava agregados diários por país e ano, mas parou em 2024-03-26. Há quatro anos completos (2020-2023) e um 2024 parcial de 86 dias que a Futuros descarta. Não é uma série que se atualize.",
    methodology:
      "M-Lab publica las mediciones NDT —pruebas de velocidad ejecutadas por usuarios contra servidores abiertos— agregadas por país y día: mediana, media, percentiles 25 y 75 de bajada y subida, y latencia mínima. Futuros pliega esos valores diarios a la mediana anual y exige al menos 180 días por país-año. Lo que se toma es solo la parte que el corpus no tiene: la subida mediana y los percentiles 25 y 75 de bajada (la dispersión interna de la calidad); la bajada mediana y la latencia se omiten porque ya están en el corpus vía Cloudflare Radar. Advertencia central: NDT es una muestra autoseleccionada de quien decide correr una prueba, no una muestra probabilística de conexiones, y el volumen varía tres órdenes de magnitud (Brasil 2023: 37,8 millones de pruebas; Cuba 2022: 5.303). El archivo es un histograma con ~8 filas por fecha que repiten los agregados diarios; se colapsa a un registro por fecha. Datos de prueba en dominio público (CC0).",
    methodology_en:
      "M-Lab publishes NDT measurements — speed tests run by users against open servers — aggregated per country and day: median, mean, 25th and 75th percentiles of download and upload, and minimum latency. Futuros folds those daily values to the annual median and requires at least 180 days per country-year. Only the part the corpus lacks is taken: median upload and the 25th and 75th percentiles of download (the internal spread of service quality); median download and latency are omitted because the corpus already carries them via Cloudflare Radar. Central caveat: NDT is a self-selected sample of whoever chooses to run a test, not a probability sample of connections, and volume varies by three orders of magnitude (Brazil 2023: 37.8 million tests; Cuba 2022: 5,303). The file is a histogram with ~8 rows per date repeating the same daily aggregates; it is collapsed to one record per date. Test data are in the public domain (CC0).",
    methodology_pt:
      "O M-Lab publica as medições NDT — testes de velocidade executados por usuários contra servidores abertos — agregadas por país e dia: mediana, média, percentis 25 e 75 de descida e subida, e latência mínima. A Futuros dobra esses valores diários para a mediana anual e exige ao menos 180 dias por país-ano. Toma-se apenas o que o corpus não tem: a subida mediana e os percentis 25 e 75 de descida (a dispersão interna da qualidade); a descida mediana e a latência são omitidas porque já estão no corpus via Cloudflare Radar. Advertência central: o NDT é uma amostra autosselecionada de quem decide rodar um teste, não uma amostra probabilística de conexões, e o volume varia três ordens de grandeza (Brasil 2023: 37,8 milhões de testes; Cuba 2022: 5.303). O arquivo é um histograma com ~8 linhas por data que repetem os agregados diários; é colapsado para um registro por data. Dados de teste em domínio público (CC0).",
    tier: "primary",
    license: "open",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["ripestat-", "RIPESTAT"],
  ["mlabndt-", "MLAB_NDT"],
];
