import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * WIPO IP Statistics Data Center (patents + trademarks by applicant origin).
 * Distinct from WIPO_LEX (legal texts, built-in registry). Prefixes `wipo-pat-`
 * and `wipo-tm-` never collide with the WDI mirror `wb-ip-pat-*`.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  WIPO_IPSTATS: srcMeta({
    key: "WIPO_IPSTATS",
    acronym: "OMPI IP Stats",
    full: "WIPO IP Statistics Data Center (patentes y marcas por origen)",
    agency: "Organización Mundial de la Propiedad Intelectual (OMPI / WIPO)",
    jurisdiction: "Global (23-24 de los 25 países Futuros con serie por origen)",
    url_root: "https://www3.wipo.int/ipstats/",
    cadence: "Anual (base actualizada cada año; edición mayo 2026 llega hasta 2024).",
    cadence_en: "Annual (database updated yearly; May 2026 release runs through 2024).",
    cadence_pt: "Anual (base atualizada anualmente; edição de maio de 2026 vai até 2024).",
    methodology:
      "La OMPI compila solicitudes de patente y de marca reportadas por las oficinas nacionales y regionales de propiedad intelectual y las reasigna al país de origen del primer solicitante. Futuros toma, por país de origen: solicitudes de patente totales (directas más fase nacional PCT), de residentes y presentadas en el extranjero; solicitudes de patente de residentes por millón de habitantes; solicitudes de marca totales (directas más sistema de Madrid) y clases de marca de residentes por millón de habitantes. Las celdas vacías se omiten y no se imputan; los países cuyo último dato es anterior a 2024 se excluyen. Los conteos absolutos escalan con el tamaño del país y quedan fuera del índice compuesto; sólo cuentan las series por millón.",
    methodology_en:
      "WIPO compiles patent and trademark applications reported by national and regional IP offices and reassigns them to the country of origin of the first-named applicant. Futuros takes, by origin: total patent applications (direct plus PCT national phase), resident filings and filings abroad; resident patent applications per million population; total trademark applications (direct plus Madrid system) and resident trademark class count per million population. Blank cells are omitted, never imputed; countries whose latest value predates 2024 are excluded. Absolute counts scale with country size and are kept out of the composite index; only the per-million series count.",
    methodology_pt:
      "A OMPI compila pedidos de patente e de marca informados pelos escritórios nacionais e regionais de propriedade intelectual e os reatribui ao país de origem do primeiro requerente. A Futuros usa, por país de origem: pedidos de patente totais (diretos mais fase nacional PCT), de residentes e depositados no exterior; pedidos de patente de residentes por milhão de habitantes; pedidos de marca totais (diretos mais sistema de Madri) e classes de marca de residentes por milhão de habitantes. Células vazias são omitidas, nunca imputadas; países cujo último dado é anterior a 2024 ficam de fora. Contagens absolutas crescem com o tamanho do país e ficam fora do índice composto; só as séries por milhão entram.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["wipo-pat-tot-", "WIPO_IPSTATS"],
  ["wipo-pat-res-", "WIPO_IPSTATS"],
  ["wipo-pat-abr-", "WIPO_IPSTATS"],
  ["wipo-pat-rpm-", "WIPO_IPSTATS"],
  ["wipo-tm-tot-", "WIPO_IPSTATS"],
  ["wipo-tm-rpm-", "WIPO_IPSTATS"],
  ["wipo-pat-", "WIPO_IPSTATS"],
  ["wipo-tm-", "WIPO_IPSTATS"],
];
