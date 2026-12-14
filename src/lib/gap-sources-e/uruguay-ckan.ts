/**
 * Uruguay Catálogo Nacional de Datos Abiertos (CKAN) — MIDES homicide rates.
 */
import { srcMeta, type SourceModule } from "./_shared";

export const SOURCES: SourceModule["SOURCES"] = {
  UY_CKAN: srcMeta({
    key: "UY_CKAN",
    acronym: "UY CKAN",
    full: "Uruguay · Catálogo Nacional de Datos Abiertos (MIDES indicadores)",
    agency: "AGESIC / MIDES · República Oriental del Uruguay",
    jurisdiction: "Uruguay (serie nacional)",
    url_root: "https://catalogodatos.gub.uy/",
    cadence:
      "Anual: los indicadores MIDES de procesamientos y denuncias de homicidio se actualizan por año calendario en el datastore CKAN.",
    cadence_en:
      "Annual: MIDES homicide prosecution and reporting indicators update by calendar year in the CKAN datastore.",
    cadence_pt:
      "Anual: os indicadores MIDES de processamentos e denúncias de homicídio atualizam por ano civil no datastore CKAN.",
    methodology:
      "Futuros lee el API datastore_search del catálogo uruguayo (resource_id fijado) para dos series nacionales: tasa de procesamientos por homicidios y tasa de denuncia de homicidios consumados. Cada observación es el par (año, valor) publicado; se exigen ≥2 años. La cita apunta al dataset del catálogo, no a un landing genérico. No se imputan huecos.",
    methodology_en:
      "Futuros reads Uruguay's catalog datastore_search API (pinned resource_id) for two national series: homicide prosecution rate and completed-homicide reporting rate. Each observation is the published (year, value) pair; ≥2 years are required. The citation points at the catalog dataset, not a generic landing. Gaps are never imputed.",
    methodology_pt:
      "A Futuros lê a API datastore_search do catálogo uruguaio (resource_id fixo) para duas séries nacionais: taxa de processamentos por homicídios e taxa de denúncia de homicídios consumados. Cada observação é o par (ano, valor) publicado; exigem-se ≥2 anos. A citação aponta para o dataset do catálogo, não para um landing genérico. Lacunas nunca são imputadas.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["uy-ckan-", "UY_CKAN"]];
