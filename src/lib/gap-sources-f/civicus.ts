import { srcMeta, type SourceModule } from "./_shared";

/**
 * CIVICUS Monitor — civic-space score for all 25 Futuros geos.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  CIVICUS: srcMeta({
    key: "CIVICUS",
    acronym: "CIVICUS Monitor",
    full: "CIVICUS Monitor · espacio cívico",
    agency: "CIVICUS: World Alliance for Citizen Participation",
    jurisdiction: "Global (los 25 países Futuros, verificados por nombre en la API)",
    url_root: "https://monitor.civicus.org/",
    cadence:
      "Continua: el Monitor revisa la calificación de cada país cuando cambia el entorno; varias revisiones pueden caer en el mismo año civil.",
    cadence_en:
      "Continuous: the Monitor revises each country's rating when the environment changes; several revisions can fall in the same calendar year.",
    cadence_pt:
      "Contínua: o Monitor revisa a classificação de cada país quando o ambiente muda; várias revisões podem cair no mesmo ano civil.",
    methodology:
      "El Monitor califica el espacio cívico de cada país en una escala 0–100 (más alto = más abierto) y en cinco estados (Open, Narrowed, Obstructed, Repressed, Closed). Futuros ingiere la serie numérica desde la API pública `/api/countries/`: cuando un año tiene varias revisiones, se conserva la de `created_at` más reciente. La cita apunta a la ficha de país (`/country/{slug}/`), no al listado mundial. No se recodifican las etiquetas de estado: viven en la página citada. Cobertura de los 25 geos. Licencia: uso con atribución de CIVICUS.",
    methodology_en:
      "The Monitor rates each country's civic space on a 0–100 scale (higher = more open) and in five statuses (Open, Narrowed, Obstructed, Repressed, Closed). Futuros ingests the numeric series from the public `/api/countries/` endpoint: when a year has several revisions, the latest `created_at` is kept. The citation points at the country page (`/country/{slug}/`), not the world list. Status labels are not re-encoded: they live on the cited page. Coverage of all 25 geos. Licence: CIVICUS attribution.",
    methodology_pt:
      "O Monitor classifica o espaço cívico de cada país numa escala 0–100 (mais alto = mais aberto) e em cinco estados (Open, Narrowed, Obstructed, Repressed, Closed). A Futuros ingere a série numérica da API pública `/api/countries/`: quando um ano tem várias revisões, conserva-se a de `created_at` mais recente. A citação aponta para a ficha de país (`/country/{slug}/`), não para a lista mundial. Os rótulos de estado não se recodificam: vivem na página citada. Cobertura dos 25 geos. Licença: atribuição da CIVICUS.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["civicus-score-", "CIVICUS"]];
