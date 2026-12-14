import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * Global Entrepreneurship Monitor · Adult Population Survey (national key
 * indicators). Key is GEMAPS, NOT `GEM`: `GEM` is already Global Energy Monitor
 * and owns the `gem-` citation prefix, so every id here starts with `gemaps-`.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  GEMAPS: srcMeta({
    key: "GEMAPS",
    acronym: "GEM APS",
    full: "Global Entrepreneurship Monitor (GEM) · Adult Population Survey, indicadores nacionales clave",
    agency: "Global Entrepreneurship Research Association (GERA) / London Business School",
    jurisdiction: "Global (economías que participan en cada ola; 10 de los 25 países Futuros con dato 2024+)",
    url_root: "https://www.gemconsortium.org/data/key-aps",
    cadence: "Anual por ola; cada país entra y sale de las olas según su equipo nacional.",
    cadence_en: "Annual by wave; each country joins or skips waves depending on its national team.",
    cadence_pt: "Anual por onda; cada país entra ou sai das ondas conforme sua equipe nacional.",
    methodology:
      "Encuesta anual a una muestra representativa de la población adulta (18-64 años, mínimo unas 2.000 personas por país) que realiza cada equipo nacional de GEM con un cuestionario común. Futuros toma de la exportación pública de indicadores nacionales clave (sin cuenta ni clave) la tasa de actividad emprendedora temprana (TEA), la propiedad de negocios establecidos, oportunidades y capacidades percibidas, miedo al fracaso (sobre quienes ven oportunidades, no sobre toda la población), intención de emprender, la razón mujeres/hombres de TEA y la expectativa de crear 6+ empleos. Solo agregados nacionales; nunca microdatos. Un país se publica solo si su última ola es de hace dos años o menos; los años sin encuesta quedan vacíos, sin imputar. Licencia no explícita: uso con cita [SUPUESTO].",
    methodology_en:
      "Annual survey of a representative sample of the adult population (ages 18-64, roughly 2,000 people minimum per country) run by each GEM national team with a common questionnaire. From the public key-indicator export (no account, no key) Futuros takes the total early-stage entrepreneurial activity rate (TEA), established business ownership, perceived opportunities and capabilities, fear of failure (among those who see opportunities, not the whole population), entrepreneurial intentions, the female/male TEA ratio and the expectation of creating 6+ jobs. National aggregates only; never microdata. A country is published only if its latest wave is at most two years old; unsurveyed years stay empty, never imputed. No explicit licence: use with citation [ASSUMPTION].",
    methodology_pt:
      "Pesquisa anual com amostra representativa da população adulta (18-64 anos, cerca de 2.000 pessoas no mínimo por país) realizada por cada equipe nacional do GEM com questionário comum. Da exportação pública de indicadores nacionais-chave (sem conta nem chave) a Futuros toma a taxa de atividade empreendedora inicial (TEA), a propriedade de negócios estabelecidos, oportunidades e capacidades percebidas, medo do fracasso (entre quem vê oportunidades, não toda a população), intenção de empreender, a razão mulheres/homens da TEA e a expectativa de criar 6+ empregos. Apenas agregados nacionais; nunca microdados. Um país só é publicado se sua última onda tiver no máximo dois anos; anos sem pesquisa ficam vazios, sem imputação. Licença não explícita: uso com citação [PRESSUPOSTO].",
    tier: "primary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["gemaps-tea-", "GEMAPS"],
  ["gemaps-ebo-", "GEMAPS"],
  ["gemaps-opp-", "GEMAPS"],
  ["gemaps-cap-", "GEMAPS"],
  ["gemaps-fear-", "GEMAPS"],
  ["gemaps-intent-", "GEMAPS"],
  ["gemaps-fmtea-", "GEMAPS"],
  ["gemaps-jobexp-", "GEMAPS"],
  ["gemaps-", "GEMAPS"],
];
