import { ogdilacDeepLink } from "../ogdilac-country";
import { srcMeta, type SourceModule } from "./_shared";

/**
 * OGDILAC — BID observatory of digital government and public-sector AI.
 * 32 series from the pinned extract enter the pillars as ordinary
 * indicators, sub-indices included. The catalogues, trust lists, IDB
 * projects, printed ranks and the reprinted EGDI, GTMI, ILIA and GAIR
 * totals stay outside the composite.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  OGDILAC: {
    ...srcMeta({
      key: "OGDILAC",
      acronym: "OGDILAC",
      full: "Observatorio de Gobierno Digital de América Latina y el Caribe",
      agency: "Banco Interamericano de Desarrollo · División de Capacidad Institucional del Estado",
      jurisdiction: "26 países con ficha; 24 de ellos están en el atlas Futuros",
      url_root: "https://ogdilac.org/",
      cadence: "La ficha de habilitadores trae corte 2026-10-01. Este extracto se leyó el 2026-10-02.",
      cadence_en: "The enabler sheet is stamped 2026-10-01. This extract was read on 2026-10-02.",
      cadence_pt: "A ficha de habilitadores traz corte em 2026-10-01. Este extrato foi lido em 2026-10-02.",
      methodology:
        "OGDILAC publica la ficha de gobierno digital. Futuros leyó la API pública el 2 de octubre de 2026. De ese extracto entran 32 series. El DGI OCDE-BID queda en su escala 0–1, año 2023, en gobernanza democrática. El GCI de la UIT entra en gobernanza democrática y el NRI de Portulans en infraestructura, ambos restaurados a 0–100: OGDILAC los imprime divididos por 100, y la comprobación es ILIA Uruguay 2025, donde 0,6232 por 100 da 62,32, el total que publica CENIA. El GCI no va a seguridad: ese eje mide homicidio y delito. Las cinco partes de la lista de habilitadores entran como porcentaje de «sí» sobre el largo de cada parte, con año 2026: institucionalidad, marco normativo y servicios digitales en gobernanza democrática, talento digital en educación, infraestructura digital en infraestructura. El porcentaje único de toda la lista no entra, para no contar la misma lista dos veces. La ventana del índice es 2010–2024, así que esa observación única se arrastra hacia atrás con la misma regla que cualquier edición de un solo año. Los subíndices entran en los mismos ejes que su índice, con el año de su última edición: GAIR (6) e ILIA (3) en gobernanza democrática e innovación, NRI (4) en infraestructura, GCI (5, cada uno sobre 20, que suman el total) y DGI (6) en gobernanza democrática. EGDI, GTMI y sus componentes, y los totales de ILIA y GAIR ya vienen de su fuente primaria y no se reingresan. El GAIR 2025 total que imprime OGDILAC no entra: la tabla de rankings 2025 de Oxford no trae un total general. Los puestos que imprime OGDILAC no se trasladan. Los catálogos, las listas de confianza y los proyectos BID quedan fuera del índice. Un país sin fila no se imputa. Cuba no está en OGDILAC.",
      methodology_en:
        "OGDILAC publishes the digital-government sheet. Futuros read the public API on 2 October 2026. 32 series from that extract enter the pillars. The OECD-IDB DGI stays on its native 0–1 scale, year 2023, on democratic governance. The ITU GCI enters democratic governance and the Portulans NRI enters infrastructure, both restored to 0–100: OGDILAC prints them divided by 100, and the check is ILIA Uruguay 2025, where 0.6232 times 100 is 62.32, the total CENIA publishes. The GCI does not go on the security pillar: that pillar measures homicide and crime. The five parts of the enabler checklist enter as the share marked yes over the length of each part, dated 2026: institutions, legal framework and digital services on democratic governance, digital talent on education, digital infrastructure on infrastructure. The single share of the whole checklist does not enter, so the same list is not counted twice. The index window is 2010–2024, so that single observation is carried backward by the same rule as any one-edition series. Sub-indices enter the same pillars as their index, dated with its latest edition: GAIR (6) and ILIA (3) on democratic governance and innovation, NRI (4) on infrastructure, GCI (5, each out of 20, summing to the total) and DGI (6) on democratic governance. EGDI, GTMI and their components, and the ILIA and GAIR totals already come from their primary source and are not ingested again. The GAIR 2025 total OGDILAC prints does not enter: Oxford's 2025 rankings table has no overall total. The ranks OGDILAC prints are not carried over. Catalogues, trust lists and IDB projects stay outside the index. A country with no row is not imputed. Cuba is not in OGDILAC.",
      methodology_pt:
        "O OGDILAC publica a ficha de governo digital. A Futuros leu a API pública em 2 de outubro de 2026. Desse extrato entram 32 séries. O DGI OCDE-BID fica na escala 0–1, ano 2023, em governança democrática. O GCI da UIT entra em governança democrática e o NRI da Portulans em infraestrutura, ambos restaurados para 0–100: o OGDILAC os imprime divididos por 100, e a verificação é o ILIA Uruguai 2025, em que 0,6232 vezes 100 dá 62,32, o total que a CENIA publica. O GCI não vai para segurança: esse eixo mede homicídio e crime. As cinco partes da lista de habilitadores entram como a proporção em sim sobre o tamanho de cada parte, com ano 2026: institucionalidade, marco normativo e serviços digitais em governança democrática, talento digital em educação, infraestrutura digital em infraestrutura. A proporção única da lista inteira não entra, para a mesma lista não contar duas vezes. A janela do índice é 2010–2024, então essa observação única é carregada para trás com a mesma regra de qualquer edição de um só ano. Os subíndices entram nos mesmos eixos que seu índice, com o ano da última edição: GAIR (6) e ILIA (3) em governança democrática e inovação, NRI (4) em infraestrutura, GCI (5, cada um sobre 20, que somam o total) e DGI (6) em governança democrática. EGDI, GTMI e seus componentes, e os totais de ILIA e GAIR já vêm da fonte primária e não são reingeridos. O GAIR 2025 total que o OGDILAC imprime não entra: a tabela de rankings 2025 da Oxford não traz um total geral. As posições que o OGDILAC imprime não são trasladadas. Os catálogos, as listas de confiança e os projetos do BID ficam fora do índice. Um país sem linha não é imputado. Cuba não está no OGDILAC.",
      tier: "secondary",
      license: "cite-only",
    }),
    url_template: (id) => ogdilacDeepLink(id),
  },
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["ogdilac-habilitadores-", "OGDILAC"],
  ["ogdilac-hab-talento-", "OGDILAC"],
  ["ogdilac-hab-norma-", "OGDILAC"],
  ["ogdilac-hab-infra-", "OGDILAC"],
  ["ogdilac-hab-inst-", "OGDILAC"],
  ["ogdilac-hab-serv-", "OGDILAC"],
  ["ogdilac-evid-", "OGDILAC"],
  ["ogdilac-dgi-", "OGDILAC"],
  ["ogdilac-gci-", "OGDILAC"],
  ["ogdilac-nri-", "OGDILAC"],
  ["ogdilac-", "OGDILAC"],
];
