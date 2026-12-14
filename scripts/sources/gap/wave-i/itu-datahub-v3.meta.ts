import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * ITU DataHub v3 (keyless backend) · wave I. Adapter:
 * scripts/sources/gap/wave-i/itu-datahub-v3.ts.
 *
 * Why a separate key from "ITU_DH": ITU_DH (src/lib/gap-sources.ts, wave D)
 * describes the World Bank Data360 republication path and its methodology
 * text says so. These series are read straight from ITU's own backend
 * (api.datahub.itu.int/v3), so they get their own key and `itu3-*` prefixes.
 * No existing prefix starts with "itu3", and "itu3-" is not a leading segment
 * of the wave-D `itud-*` ids or any `itu-*` citation, so the ingest prune
 * cannot touch other sources.
 *
 * License posture: ITU World Telecommunication/ICT Indicators Database,
 * CC BY-NC-SA 3.0 IGO (same posture already declared for ITU_DH): free
 * non-commercial reuse with attribution to ITU.
 */

export const ITU_V3_KEY = "ITU_DH_V3";
export const ITU_V3_API = "https://api.datahub.itu.int/v3";
/** Landing page of the publisher (url_root). Every citation deep-links further. */
export const ITU_V3_LANDING = "https://datahub.itu.int";

/** Citation prefix → ITU codeID of the series the figure comes from. */
export const ITU_V3_CODES = {
  "itu3-mobown": 28027, // xHH18_IDI  individuals who own a mobile phone (%)
  "itu3-imtspec": 33436, // i271_spec_li spectrum licensed for IMT (MHz)
  "itu3-mbb100": 11632, // i271mw active mobile-broadband subscriptions (numerator)
} as const;
export type ItuV3Prefix = keyof typeof ITU_V3_CODES;

/** The exact ITU record for one indicator and one country (JSON, all years). */
export function ituRecordUrl(codeID: number, iso3: string): string {
  return `${ITU_V3_API}/data/bycode/${codeID}/byiso/${iso3.toUpperCase()}`;
}

/** Citation id `<prefix>-<iso3>-<year>` back to its per-country ITU record. */
export function ituV3UrlForId(id: string): string {
  const lc = id.toLowerCase();
  for (const [prefix, code] of Object.entries(ITU_V3_CODES)) {
    if (!lc.startsWith(`${prefix}-`)) continue;
    const m = lc.slice(prefix.length + 1).match(/^([a-z]{3})(?:-|$)/);
    if (m) return ituRecordUrl(code, m[1]); // "latam-<year>" never matches (5 letters)
    return `${ITU_V3_API}/data/bycode/${code}`;
  }
  return ITU_V3_LANDING;
}

export const SOURCES: SourceModule["SOURCES"] = {
  [ITU_V3_KEY]: {
    ...srcMeta({
      key: ITU_V3_KEY,
      acronym: "UIT",
      full: "Unión Internacional de Telecomunicaciones · World Telecommunication/ICT Indicators Database (DataHub v3)",
      agency: "Unión Internacional de Telecomunicaciones (UIT/ITU), organismo especializado de la ONU",
      jurisdiction: "Global (18-25 países Futuros según serie)",
      url_root: ITU_V3_LANDING,
      cadence: "Anual (cuestionario a reguladores y operadores; filas con fecha lastModifiedOn).",
      cadence_en: "Annual (questionnaire to regulators and operators; rows carry a lastModifiedOn date).",
      cadence_pt: "Anual (questionário a reguladores e operadoras; linhas com data lastModifiedOn).",
      methodology:
        "Estadísticas oficiales de TIC de la UIT, reportadas por reguladores, ministerios e institutos de estadística y completadas con estimaciones de la UIT cuando falta el dato nacional; cada fila indica su fuente. Futuros lee el servicio abierto y sin clave api.datahub.itu.int/v3 y toma tres series que el corpus no tenía: personas que poseen un teléfono móvil (% de individuos), espectro licenciado para sistemas IMT (MHz) y suscripciones activas de banda ancha móvil por cada 100 habitantes, calculadas por Futuros como suscripciones UIT divididas por la población UIT del mismo año. Se descartan celdas vacías y países cuyo dato más reciente supera el umbral de vigencia de dos años; nada se imputa.",
      methodology_en:
        "The ITU's official ICT statistics, reported by regulators, ministries and statistics offices and filled with ITU estimates where the national figure is missing; every row names its source. Futuros reads the open, keyless api.datahub.itu.int/v3 service and takes three series the corpus lacked: individuals who own a mobile phone (% of individuals), spectrum licensed for IMT systems (MHz) and active mobile-broadband subscriptions per 100 inhabitants, computed by Futuros as ITU subscriptions divided by ITU population for the same year. Empty cells and countries whose newest point is older than the two-year freshness threshold are dropped; nothing is imputed.",
      methodology_pt:
        "Estatísticas oficiais de TIC da UIT, informadas por reguladores, ministérios e institutos de estatística e completadas com estimativas da UIT quando falta o dado nacional; cada linha indica sua fonte. A Futuros lê o serviço aberto e sem chave api.datahub.itu.int/v3 e usa três séries que o corpus não tinha: pessoas que possuem telefone celular (% de indivíduos), espectro licenciado para sistemas IMT (MHz) e assinaturas ativas de banda larga móvel por 100 habitantes, calculadas pela Futuros como assinaturas UIT divididas pela população UIT do mesmo ano. Células vazias e países cujo dado mais recente ultrapassa o limiar de vigência de dois anos são descartados; nada é imputado.",
      tier: "primary",
      license: "non-commercial",
    }),
    url_template: ituV3UrlForId,
  },
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["itu3-mobown-", ITU_V3_KEY],
  ["itu3-imtspec-", ITU_V3_KEY],
  ["itu3-mbb100-", ITU_V3_KEY],
];
