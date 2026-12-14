import { srcMeta, type SourceModule } from "./_shared";

/**
 * DesInventar (UNDRR/Sendai) — national disaster-event inventories.
 * Keyless bulk ZIP export per country (www.desinventar.net); open UNDRR
 * data. 22 of 25 Futuros geos publish a profile; bra/cub/sur 404 and are
 * omitted honestly (verified live 2026-08-24).
 */
export const SOURCES: SourceModule["SOURCES"] = {
  DESINVENTAR: srcMeta({
    key: "DESINVENTAR",
    acronym: "DesInventar",
    full: "DesInventar · Sistema de Inventario de Efectos de Desastres",
    agency: "Oficina de las Naciones Unidas para la Reducción del Riesgo de Desastres (UNDRR)",
    jurisdiction: "22 de 25 geografías Futuros con perfil nacional publicado (sin BRA, CUB, SUR)",
    url_root: "https://www.desinventar.net/",
    cadence:
      "Histórico, sin cadencia de actualización activa; cada país publica su inventario acumulado hasta la última carga registrada por su comité nacional.",
    cadence_en:
      "Historical, with no active update cadence; each country publishes its cumulative inventory through the last load its national committee recorded.",
    cadence_pt:
      "Histórico, sem cadência de atualização ativa; cada país publica seu inventário acumulado até a última carga registrada por seu comitê nacional.",
    methodology:
      "DesInventar es la base de datos de referencia de la UNDRR para el monitoreo del Marco de Sendái en América Latina y el Caribe: cada comité nacional carga fichas de eventos individuales de desastre (fecha, ubicación, evento, pérdidas). Futuros descarga el export ZIP público por país (`DI_export_{iso3}.zip`), extrae el XML embebido sin materializarlo completo en memoria, y cuenta el número de fichas por año calendario como proxy de eventos de desastre reportados. Los años inválidos (errores de tipeo evidentes, fuera del rango 1900–presente) se excluyen, nunca se corrigen ni se imputan. Brasil, Cuba y Surinam no tienen perfil DesInventar publicado y se omiten. La cobertura temporal de cada país termina en la última carga de su comité nacional, no en el presente.",
    methodology_en:
      "DesInventar is UNDRR's reference database for Sendai Framework monitoring in Latin America and the Caribbean: each national committee uploads individual disaster-event records (date, location, event type, losses). Futuros downloads the public per-country ZIP export (`DI_export_{iso3}.zip`), extracts the embedded XML without ever materializing it fully in memory, and counts the number of records per calendar year as a proxy for reported disaster events. Invalid years (evident typos, outside the 1900–present range) are excluded, never corrected or imputed. Brazil, Cuba and Suriname have no published DesInventar profile and are omitted. Each country's temporal coverage ends at its national committee's last upload, not at the present.",
    methodology_pt:
      "O DesInventar é a base de dados de referência da UNDRR para o monitoramento do Marco de Sendai na América Latina e no Caribe: cada comitê nacional carrega fichas de eventos individuais de desastre (data, local, tipo de evento, perdas). A Futuros baixa a exportação ZIP pública por país (`DI_export_{iso3}.zip`), extrai o XML embutido sem jamais materializá-lo por completo em memória, e conta o número de fichas por ano calendário como proxy de eventos de desastre reportados. Anos inválidos (erros de digitação evidentes, fora do intervalo 1900–presente) são excluídos, nunca corrigidos ou imputados. Brasil, Cuba e Suriname não têm perfil DesInventar publicado e são omitidos. A cobertura temporal de cada país termina no último carregamento de seu comitê nacional, não no presente.",
    tier: "primary",
    license: "open",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["desinventar-events-", "DESINVENTAR"],
];
