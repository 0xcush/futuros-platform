import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * ReliefWeb (UN OCHA) disasters list, read through its keyless HDX mirror.
 * Adapter: scripts/sources/gap/wave-i/reliefweb-disasters.ts. Per-country
 * citations deep-link ReliefWeb's disasters listing filtered to that country
 * (advanced-search C<id>), strictly more specific than the landing below.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  RELIEFWEB: srcMeta({
    key: "RELIEFWEB",
    acronym: "ReliefWeb",
    full: "ReliefWeb · lista de desastres (publicada en HDX)",
    agency: "Oficina de las Naciones Unidas para la Coordinación de Asuntos Humanitarios (OCHA)",
    jurisdiction: "Global (25 países Futuros de América Latina y el Caribe)",
    url_root: "https://reliefweb.int/disasters",
    cadence: "Exportación diaria en HDX; Futuros publica solo años calendario completos (2000 hasta el año anterior).",
    cadence_en: "Daily export on HDX; Futuros publishes complete calendar years only (2000 to the previous year).",
    cadence_pt: "Exportação diária no HDX; a Futuros publica apenas anos civis completos (2000 até o ano anterior).",
    methodology:
      "ReliefWeb, el servicio de información de OCHA, abre una ficha por cada desastre sobre el que informan actores humanitarios, con número GLIDE, países afectados y tipo de amenaza. Futuros lee la lista completa que ReliefWeb publica en HDX (CC BY 4.0) y cuenta desastres únicos por país afectado y año de inicio del evento, desde 2000 y solo años completos. Un desastre multinacional suma uno en cada país afectado. La variante climática incluye inundaciones, ciclones, sequías, olas de frío o calor, tormentas y fuegos forestales. Es un registro de relevancia humanitaria, no un censo de amenazas: neutral en el índice compuesto. Los países sin ningún desastre en el período no reciben serie.",
    methodology_en:
      "ReliefWeb, OCHA's information service, opens a page for every disaster humanitarian actors report on, with GLIDE number, affected countries and hazard type. Futuros reads the full list ReliefWeb publishes on HDX (CC BY 4.0) and counts unique disasters per affected country and event-start year, from 2000 and complete years only. A multi-country disaster adds one to each affected country. The climate variant covers floods, cyclones, droughts, cold or heat waves, storms and wildfires. It is a humanitarian-relevance register, not a hazard census: neutral in the composite. Countries with no disaster over the period get no series.",
    methodology_pt:
      "O ReliefWeb, serviço de informação do OCHA, abre uma ficha para cada desastre sobre o qual atores humanitários informam, com número GLIDE, países afetados e tipo de ameaça. A Futuros lê a lista completa que o ReliefWeb publica no HDX (CC BY 4.0) e conta desastres únicos por país afetado e ano de início do evento, desde 2000 e apenas anos completos. Um desastre multinacional soma um em cada país afetado. A variante climática inclui inundações, ciclones, secas, ondas de frio ou calor, tempestades e incêndios florestais. É um registro de relevância humanitária, não um censo de ameaças: neutro no índice composto. Países sem nenhum desastre no período não recebem série.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["reliefweb-disasters-climate-", "RELIEFWEB"],
  ["reliefweb-disasters-all-", "RELIEFWEB"],
];
