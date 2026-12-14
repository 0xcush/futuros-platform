/**
 * Glottolog (CLDF release v5.3) · languages per country and AES endangerment.
 * Adapter: scripts/sources/gap/wave-h/glottolog-languages.ts
 */
import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

export const SOURCES: SourceModule["SOURCES"] = {
  GLOTTOLOG: srcMeta({
    key: "GLOTTOLOG",
    acronym: "Glottolog",
    full: "Glottolog · catálogo de lenguas del mundo y estatus de peligro agregado (AES)",
    agency: "Max Planck Institute for Evolutionary Anthropology (Leipzig)",
    jurisdiction: "Global (los 25 países Futuros tienen lenguas asignadas)",
    url_root: "https://glottolog.org/",
    cadence: "Por edición (1 a 2 publicaciones al año; v5.3 = marzo 2026; sin serie anual).",
    cadence_en: "By release (1 to 2 per year; v5.3 = March 2026; no annual series).",
    cadence_pt: "Por edição (1 a 2 por ano; v5.3 = março 2026; sem série anual).",
    methodology:
      "Glottolog cataloga las lenguas del mundo y les asigna países (ISO 3166) y un estatus de peligro agregado (AES) que combina UNESCO, Ethnologue y ELCat. Futuros lee la edición CLDF v5.3 (CC BY 4.0), cuenta por país solo los languoids de nivel lengua, excluye las entradas contables (familia book1242) y clasifica: vivas = AES 1 a 5, en peligro = AES 2 a 5, extintas = AES 6, porcentaje = en peligro / vivas. Una lengua hablada en varios países cuenta en cada uno. Las lenguas sin código AES no se cuentan ni se imputan. Es una sola edición, fechada 2026.",
    methodology_en:
      "Glottolog catalogues the world's languages, assigns them countries (ISO 3166) and an Agglomerated Endangerment Status (AES) that combines UNESCO, Ethnologue and ELCat. Futuros reads the CLDF v5.3 release (CC BY 4.0), counts only language-level languoids per country, drops bookkeeping entries (family book1242) and classifies: living = AES 1 to 5, endangered = AES 2 to 5, extinct = AES 6, share = endangered / living. A language spoken in several countries counts in each. Languages without an AES code are neither counted nor imputed. It is a single edition, dated 2026.",
    methodology_pt:
      "O Glottolog cataloga as línguas do mundo e lhes atribui países (ISO 3166) e um status agregado de risco (AES) que combina UNESCO, Ethnologue e ELCat. A Futuros lê a edição CLDF v5.3 (CC BY 4.0), conta por país apenas languoids de nível língua, exclui entradas contábeis (família book1242) e classifica: vivas = AES 1 a 5, em perigo = AES 2 a 5, extintas = AES 6, percentual = em perigo / vivas. Uma língua falada em vários países conta em cada um. Línguas sem código AES não são contadas nem imputadas. É uma única edição, datada de 2026.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["glottolog-lang-endangered-", "GLOTTOLOG"],
  ["glottolog-lang-endshare-", "GLOTTOLOG"],
  ["glottolog-lang-extinct-", "GLOTTOLOG"],
  ["glottolog-lang-living-", "GLOTTOLOG"],
  ["glottolog-", "GLOTTOLOG"],
];
