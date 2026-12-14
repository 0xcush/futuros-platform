import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * Media Cloud keyless mirror path: the Internet Archive Wayback news-search
 * collection (Media Cloud's `onlinenews-waybackmachine` provider). Distinct from
 * the keyed Media Cloud API (MEDIACLOUD in the scripts registry, env-gated).
 * Aggregate counts only; article text belongs to publishers.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  MEDIACLOUD_WAYBACK: srcMeta({
    key: "MEDIACLOUD_WAYBACK",
    acronym: "Media Cloud · Wayback",
    full: "Media Cloud · Internet Archive Wayback news-search collection",
    agency: "Internet Archive / Media Cloud (UMass Amherst, Northeastern, Berkman Klein)",
    jurisdiction: "Global (medios alojados en el dominio nacional de los 25 países Futuros)",
    url_root: "https://wayback-api.archive.org/colsearch/v1/mediacloud/",
    cadence: "Diaria (desfase de ~4 días); Futuros agrega por año calendario completo.",
    cadence_en: "Daily (~4-day lag); Futuros aggregates by complete calendar year.",
    cadence_pt: "Diária (defasagem de ~4 dias); a Futuros agrega por ano civil completo.",
    methodology:
      "Índice de noticias en línea que el Internet Archive expone sin clave y que Media Cloud usa como proveedor de búsqueda. Futuros cuenta, por país y año, las historias publicadas en dominios bajo el ccTLD nacional (por ejemplo .cl y *.cl) que mencionan \"inteligencia artificial\" (también en portugués, inglés y francés), y las divide por el total de historias del mismo alcance: resultado en historias por 10.000. Normalizar por el total cancela los saltos de volumen del rastreo. Se descartan los años con menos de 5.000 historias en alcance, sin imputar. Medios alojados en dominios .com genéricos quedan fuera. Solo se guardan conteos agregados, nunca textos ni URLs de artículos.",
    methodology_en:
      "Online-news index that the Internet Archive exposes without a key and that Media Cloud uses as a search provider. For each country and year, Futuros counts stories published on domains under the national ccTLD (for example .cl and *.cl) that mention \"artificial intelligence\" (also in Spanish, Portuguese and French), and divides by all stories in the same scope: the result is stories per 10,000. Normalising by the total cancels crawl-volume swings. Years with fewer than 5,000 in-scope stories are dropped, never imputed. Outlets hosted on generic .com domains are out of scope. Only aggregate counts are stored, never article text or URLs.",
    methodology_pt:
      "Índice de notícias online que o Internet Archive expõe sem chave e que a Media Cloud usa como provedor de busca. Para cada país e ano, a Futuros conta as matérias publicadas em domínios sob o ccTLD nacional (por exemplo .cl e *.cl) que mencionam \"inteligência artificial\" (também em espanhol, inglês e francês) e divide pelo total de matérias do mesmo escopo: resultado em matérias por 10.000. Normalizar pelo total cancela as oscilações de volume do rastreamento. Anos com menos de 5.000 matérias no escopo são descartados, nunca imputados. Veículos em domínios .com genéricos ficam fora. Apenas contagens agregadas são guardadas, nunca textos ou URLs de artigos.",
    tier: "secondary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["mcwayback-ainews-", "MEDIACLOUD_WAYBACK"],
  ["mcwayback-", "MEDIACLOUD_WAYBACK"],
];
