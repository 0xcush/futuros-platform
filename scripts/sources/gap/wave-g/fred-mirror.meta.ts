import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * IMF International Financial Statistics, read through DBnomics as the keyless
 * mirror of the FRED series that re-host it. New key IMF_IFS so these
 * citations do not fall through to the generic `imf-` -> IMF (WEO) rule.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  IMF_IFS: srcMeta({
    key: "IMF_IFS",
    acronym: "FMI IFS",
    full: "Fondo Monetario Internacional · International Financial Statistics (vía DBnomics)",
    agency: "Fondo Monetario Internacional (FMI / IMF), Departamento de Estadística; espejo DBnomics (CEPREMAP)",
    jurisdiction: "Global (23 de los 25 países Futuros con tipo de cambio 2024; Cuba y Venezuela sin dato reciente)",
    url_root: "https://db.nomics.world/IMF/IFS",
    cadence:
      "Anual (el FMI publica también mensual). El espejo DBnomics de IFS se reindexó por última vez el 2025-08-26; última observación anual 2024.",
    cadence_en:
      "Annual (the IMF also publishes monthly). The DBnomics IFS mirror was last re-indexed 2025-08-26; latest annual observation 2024.",
    cadence_pt:
      "Anual (o FMI publica também mensal). O espelho DBnomics do IFS foi reindexado pela última vez em 2025-08-26; última observação anual 2024.",
    methodology:
      "Las IFS del FMI compilan tipos de cambio oficiales y reservas internacionales reportados por cada banco central. FRED las republica con sus propios códigos y exige clave; Futuros lee las mismas series del FMI en DBnomics, sin clave. Se toman dos cortes: (1) el tipo de cambio promedio del período (moneda nacional por USD), convertido en variación anual %: positivo = depreciación; solo hay punto cuando existen el año t y el t-1; (2) reservas totales sin oro en millones de USD, tal como se reportan. Países cuya última observación tiene más de dos años de antigüedad (Cuba, Venezuela; Jamaica y Paraguay en reservas) se omiten, no se imputan.",
    methodology_en:
      "The IMF's IFS compiles official exchange rates and international reserves reported by each central bank. FRED republishes them under its own codes and requires a key; Futuros reads the same IMF series on DBnomics, keyless. Two cuts are taken: (1) the period-average exchange rate (national currency per USD), converted to an annual % change: positive = depreciation; a point exists only when both year t and t-1 are observed; (2) total reserves excluding gold in USD millions, as reported. Countries whose latest observation is more than two years old (Cuba, Venezuela; Jamaica and Paraguay for reserves) are omitted, never imputed.",
    methodology_pt:
      "As IFS do FMI compilam taxas de câmbio oficiais e reservas internacionais reportadas por cada banco central. O FRED as republica com códigos próprios e exige chave; a Futuros lê as mesmas séries do FMI no DBnomics, sem chave. São tomados dois recortes: (1) a taxa de câmbio média do período (moeda nacional por USD), convertida em variação anual %: positivo = depreciação; só há ponto quando existem o ano t e o t-1; (2) reservas totais excluindo ouro em milhões de USD, tal como reportadas. Países cuja última observação tem mais de dois anos (Cuba, Venezuela; Jamaica e Paraguai em reservas) são omitidos, nunca imputados.",
    tier: "primary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["imf-ifs-fxdep-", "IMF_IFS"],
  ["imf-ifs-reserves-", "IMF_IFS"],
  ["imf-ifs-", "IMF_IFS"],
];
