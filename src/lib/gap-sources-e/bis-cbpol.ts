import { srcMeta, type SourceModule } from "./_shared";

/**
 * BIS WS_CBPOL — central bank policy rates (stats.bis.org SDMX, keyless).
 * Open BIS data; attribution expected. Only six LAC geos publish (ARG BRA CHL
 * COL MEX PER); the adapter omits the rest honestly.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  BIS_CBPOL: srcMeta({
    key: "BIS_CBPOL",
    acronym: "BPI CBPOL",
    full: "Banco de Pagos Internacionales · tasas de política monetaria (WS_CBPOL)",
    agency: "Bank for International Settlements (BIS), Basilea",
    jurisdiction: "Seis bancos centrales de ALC con serie publicada (ARG, BRA, CHL, COL, MEX, PER)",
    url_root: "https://data.bis.org/",
    cadence:
      "Mensual; Futuros agrega al último valor del año calendario (fin de período).",
    cadence_en:
      "Monthly; Futuros keeps the last observation of each calendar year (end of period).",
    cadence_pt:
      "Mensal; a Futuros conserva o último valor de cada ano calendário (fim de período).",
    methodology:
      "El BPI publica la tasa oficial de política monetaria de cada banco central que la reporta, en frecuencia mensual y marcada como fin de período. En América Latina solo seis países Futuros tienen serie (Argentina, Brasil, Chile, Colombia, México y Perú); el resto se omite, no se imputa. Futuros toma el último OBS_VALUE de cada año como observación anual y cita el CSV SDMX exacto por país (`/dataflow/BIS/WS_CBPOL/1.0/M.{ISO2}`). Licencia de datos abiertos del BPI con atribución.",
    methodology_en:
      "The BIS publishes each reporting central bank's official policy rate at monthly frequency, marked end of period. In Latin America only six Futuros countries have a series (Argentina, Brazil, Chile, Colombia, Mexico and Peru); the rest are omitted, never imputed. Futuros takes the last OBS_VALUE of each year as the annual observation and cites the exact per-country SDMX CSV (`/dataflow/BIS/WS_CBPOL/1.0/M.{ISO2}`). BIS open data with attribution.",
    methodology_pt:
      "O BPI publica a taxa oficial de política monetária de cada banco central que a reporta, em frequência mensal e marcada como fim de período. Na América Latina só seis países Futuros têm série (Argentina, Brasil, Chile, Colômbia, México e Peru); o resto é omitido, nunca imputado. A Futuros toma o último OBS_VALUE de cada ano como observação anual e cita o CSV SDMX exato por país (`/dataflow/BIS/WS_CBPOL/1.0/M.{ISO2}`). Dados abertos do BPI com atribuição.",
    tier: "primary",
    license: "open",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["bis-cbpol-", "BIS_CBPOL"]];
