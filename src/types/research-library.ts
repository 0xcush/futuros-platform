/** Document kinds in the research library. Folder on disk → `tipo`. */
export const RESEARCH_TIPOS = [
  "sector",
  "pais",
  "par",
  "instrumento",
  "metodo",
  "territorio",
  "riesgo",
  "briefing",
] as const;

export type ResearchTipo = (typeof RESEARCH_TIPOS)[number];

/** Index row. No markdown. Served at `/data/research-library.json`. */
export interface ResearchIndexEntry {
  slug: string;
  path: string;
  titulo: string;
  fecha: string;
  tipo: ResearchTipo;
  resumen: string;
  palabras: number;
  fuentes: number;
  dois: number;
  tablas: number;
  tiene_anexo_verificacion: boolean;
  tiene_revision_pares: boolean;
  tiene_falsadores: boolean;
  paises: string[];
  etiquetas: string[];
}

export interface ResearchLibraryIndex {
  count: number;
  documents: ResearchIndexEntry[];
}

/** Per-document payload at `/research/<slug>.json`. */
export interface ResearchDocument extends ResearchIndexEntry {
  markdown: string;
}
