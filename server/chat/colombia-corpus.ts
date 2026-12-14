// Colombia · Sala de Crisis — the crisis domain, exposed to the cited assistant.
//
// Nine DatasetSpecs registered from ONE append in datasets.ts (`...COLOMBIA_DATASETS`),
// so the whole crisis corpus becomes reachable through get_dataset / search_corpus
// with zero new tool code. That is the house contract: a new dataset is a registry
// entry, never a hand-written tool.
//
// ## The one rule this file exists to enforce
//
// The crisis corpus mixes a small set of REAL, official aggregate figures (the
// UNGRD balance the President read on 2026-08-12, the commitments he announced)
// with a much larger body of SYNTHETIC demo records (never cited, flagged by `demo()`:
// households, missing-person cases, shelters, shipments, ledger movements, works). An assistant
// that quotes a synthetic shelter roster with an official-looking citation would do
// more damage than the feature is worth, so the separation is mechanical here:
//
//   - a projection built with `real()` attaches a `ColombiaCitation` and nothing else.
//   - a projection built with `demo()` attaches NO citation and stamps every row
//     with `origen: "demostracion"`, and its catalog `summary` says so in the
//     system prompt, where the model reads it before choosing a tool.
//
// The citation records below duplicate `public/data/colombia/fixtures/citations-colombia.json`
// because a `project` fn only sees the record it was handed and cannot read a second
// file. `colombia-corpus.test.ts` asserts the two stay byte-equal on the fields that
// matter, so the duplication cannot silently drift.

import { fold as foldText } from "./fold.js";
import type { DatasetSpec, ProjectResult } from "./datasets.js";
import type { ChatCitation, ChatLang } from "./types.js";

/* ── helpers ──────────────────────────────────────────────────────────── */

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** Lowercase + accent fold, so "Chocó", "choco" and "CHOCO" are one token. */
export const fold = (s: unknown): string => foldText(s, { trim: true });

/**
 * Pick the reader's language variant of a `<base>_es|_en|_pt` field family.
 *
 * Bracket access rather than dot access on purpose: `check-i18n.mjs` flags a
 * literal `.field_es` read in server code as a locale defect, and it is right to,
 * so the language is always a variable here.
 */
function pick(r: Record<string, unknown>, base: string, lang: ChatLang): unknown {
  const key = lang === "en" ? `${base}_en` : lang === "pt" ? `${base}_pt` : `${base}_es`;
  return r[key] ?? r[`${base}_es`];
}

/** Colombia is the only geography this corpus covers; any other ISO3 excludes it. */
function countryOk(a: Record<string, unknown>): boolean {
  if (!a.country) return true;
  const c = fold(a.country);
  return c === "col" || c === "colombia";
}

/* ── citations (mirrors public/data/colombia/fixtures/citations-colombia.json) ── */

export const COLOMBIA_CITATIONS: Record<string, ChatCitation> = {
  "col-adle-alocucion-2026-08-12": {
    id: "col-adle-alocucion-2026-08-12",
    source: "Presidencia · República de Colombia",
    title: "Alocución presidencial · declaratoria de emergencia económica tras el sismo de magnitud 7,4",
    url: "https://x.com/ABDELAESPRIELLA/status/2087701834622198222",
    year: 2026,
    retrieved_at: "2026-08-13",
  },
  "col-ungrd-balance-2026-08-12": {
    id: "col-ungrd-balance-2026-08-12",
    source: "UNGRD · Unidad Nacional para la Gestión del Riesgo de Desastres",
    title: "Balance oficial de afectación · sismo del 10 de agosto de 2026",
    url: "https://portal.gestiondelriesgo.gov.co/",
    year: 2026,
    retrieved_at: "2026-08-13",
  },
  "col-primera-dama-ayuda-2026-08-12": {
    id: "col-primera-dama-ayuda-2026-08-12",
    source: "Presidencia · Despacho de la Primera Dama",
    title: "Balance de la campaña «Colombia Un Solo Corazón»",
    url: "https://x.com/ABDELAESPRIELLA/status/2087701834622198222",
    year: 2026,
    retrieved_at: "2026-08-13",
  },
  "col-divipola-dane-2026": {
    id: "col-divipola-dane-2026",
    source: "DANE · Departamento Administrativo Nacional de Estadística",
    title: "División político-administrativa de Colombia (DIVIPOLA)",
    url: "https://www.dane.gov.co/index.php/servicios-al-ciudadano/servicios-informacion/codigos-estadisticos",
    year: 2026,
    retrieved_at: "2026-08-13",
  },
  "col-sgc-sismologia-2026": {
    id: "col-sgc-sismologia-2026",
    source: "SGC · Servicio Geológico Colombiano",
    title: "Catálogo de sismicidad · Red Sismológica Nacional de Colombia",
    url: "https://www.sgc.gov.co/sismos",
    year: 2026,
    retrieved_at: "2026-08-13",
  },
  "col-constitucion-art-215": {
    id: "col-constitucion-art-215",
    source: "Congreso · República de Colombia",
    title: "Constitución Política de Colombia · artículo 215 (estado de emergencia económica, social y ecológica)",
    url: "https://www.constitucioncolombia.com/titulo-7/capitulo-6/articulo-215",
    year: 1991,
    retrieved_at: "2026-08-13",
  },
  "col-adle-trazabilidad-2026-07-23": {
    id: "col-adle-trazabilidad-2026-07-23",
    source: "El Universal",
    title: "De La Espriella cuestiona el traslado de 4 billones a la UNGRD y exige «trazabilidad de cada peso»",
    url: "https://www.eluniversal.com.co/colombia/2026/07/23/abelardo-de-la-espriella-cuestiona-traslado-de-4-billones-a-la-ungrd-ordenado-por-gustavo-petro/",
    year: 2026,
    retrieved_at: "2026-08-13",
  },
  "col-infobae-art215-escrutinio-2026-08-13": {
    id: "col-infobae-art215-escrutinio-2026-08-13",
    source: "Infobae",
    title:
      "Qué es la emergencia económica y por qué el gasto girado bajo ella queda expuesto al escrutinio de la Corte, el Congreso y los órganos de control",
    url: "https://www.infobae.com/colombia/2026/08/13/terremoto-en-colombia-que-es-la-emergencia-economica-que-declarara-abelardo-de-la-espriella-y-por-que-cada-peso-girado-quedara-expuesto/",
    year: 2026,
    retrieved_at: "2026-08-13",
  },
  "col-decreto-1171-2026": {
    id: "col-decreto-1171-2026",
    source: "Presidencia · República de Colombia",
    title:
      "Decreto 1171 de 2026 · delimitación territorial de la emergencia (12 departamentos nombrados «y otros»)",
    url: "https://dapre.presidencia.gov.co/normativa/decretos-2026",
    year: 2026,
    retrieved_at: "2026-08-13",
  },
  "col-ungrd-alcance-2026-08-12": {
    id: "col-ungrd-alcance-2026-08-12",
    source: "UNGRD · Unidad Nacional para la Gestión del Riesgo de Desastres",
    title: "Alcance territorial del sismo · 14 departamentos y 403 municipios afectados",
    url: "https://portal.gestiondelriesgo.gov.co/",
    year: 2026,
    retrieved_at: "2026-08-13",
  },
  "col-ungrd-muertos-depto-2026-08-12": {
    id: "col-ungrd-muertos-depto-2026-08-12",
    source: "UNGRD · Unidad Nacional para la Gestión del Riesgo de Desastres",
    title:
      "Muertes por departamento · Valle del Cauca 125, Risaralda 94, Chocó 14, Caldas 6, Antioquia 1",
    url: "https://portal.gestiondelriesgo.gov.co/",
    year: 2026,
    retrieved_at: "2026-08-13",
  },
  "col-sgc-epicentro-2026-08-10": {
    id: "col-sgc-epicentro-2026-08-10",
    source: "SGC · Servicio Geológico Colombiano",
    title:
      "Sismo Mw 7,4 del 10 de agosto de 2026 · epicentro San José del Palmar (Chocó), profundidad ~103 km",
    url: "https://www.sgc.gov.co/sismos",
    year: 2026,
    retrieved_at: "2026-08-13",
  },
  "col-prensa-localidades-2026-08-13": {
    id: "col-prensa-localidades-2026-08-13",
    source: "Prensa nacional y regional · consolidado del informe adle-research (2026-08-13)",
    title:
      "Daño por localidad · El Cairo ~80% de viviendas destruidas; Sipí con 4–5 de 65 viviendas en pie; colapso de escuela en Calima–El Darién (4 niños); puerto de Buenaventura suspendido; Armenia 0 muertes con 69 edificios colapsados; torre de la catedral de Manizales; San José del Palmar 0 muertes y 24+ derrumbes sobre su única vía",
    url: "https://www.elpais.com.co/colombia/el-presidente-abelardo-de-la-espriella-declara-la-emergencia-economica-1252.html",
    year: 2026,
    retrieved_at: "2026-08-13",
  },
  "col-dian-zonas-alivio-2026-08-12": {
    id: "col-dian-zonas-alivio-2026-08-12",
    source: "DIAN · Dirección de Impuestos y Aduanas Nacionales",
    title:
      "Proyectos de decreto de alivio tributario · departamentos y municipios cubiertos (incluye Cauca y Popayán)",
    url: "https://www.dian.gov.co/normatividad/Paginas/ProyectosNormatividad.aspx",
    year: 2026,
    retrieved_at: "2026-08-13",
  },
};

/** Resolve one or more colombia citation ids into inline citation records. */
export function colombiaCitations(...ids: (string | undefined)[]): ChatCitation[] {
  const out: ChatCitation[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    const c = COLOMBIA_CITATIONS[id];
    if (c) {
      seen.add(id);
      out.push(c);
    }
  }
  return out;
}

/** The stamp every synthetic row carries into the model's context. */
export const DEMO_STAMP = "demostracion · dato sintetico de la plataforma, NO es cifra oficial y no se cita";

/** A projection over a synthetic record: stamped, never cited. */
function demo(data: Record<string, unknown>): ProjectResult {
  return { data: { ...data, origen: DEMO_STAMP } };
}

/** A projection over an official record: cited, never stamped. */
function real(data: Record<string, unknown>, ...citationIds: (string | undefined)[]): ProjectResult {
  return { data, citations: colombiaCitations(...citationIds) };
}

/* ── shared summary fragments ─────────────────────────────────────────── */

const CRISIS = "Colombia · sismo M7,4 del 2026-08-10 (Chocó, Risaralda, Quindío, Caldas, Valle del Cauca).";
const DEMO_WARNING =
  "REGISTROS DE DEMOSTRACION: cada fila es sintética, generada para un piloto, y llega marcada origen=demostracion. Preséntala siempre como dato de demostración de la plataforma, nunca como cifra oficial, y no le adjuntes citation_id.";

/* ── the specs ────────────────────────────────────────────────────────── */

export const COLOMBIA_DATASETS: DatasetSpec[] = [
  /* the presidential address — the source of record for every real figure */
  {
    id: "colombia-alocucion",
    title_es: "Alocución presidencial del 2026-08-12 (Colombia, emergencia económica)",
    title_en: "Presidential address of 2026-08-12 (Colombia, economic emergency)",
    summary: `${CRISIS} Sin filtros (opcional: id=<section_id>, type=<balance|busqueda|geografia|humanitario|fiscal|emergencia|alivios|fondo|reactivacion|institucional>). Las 10 secciones de la alocución en que el Presidente leyó el balance oficial y declaró la emergencia económica, cada una con sus cifras y su citation_id. FUENTE REAL Y CITABLE. Las frases en español son reconstrucciones fieles de subtítulos traducidos automáticamente al inglés (campo text_en_auto): cita las CIFRAS como oficiales, pero no entrecomilles las frases como textuales.`,
    kind: "news",
    addressing: { mode: "index", indexPath: "colombia/corpus/alocucion-2026-08-12.json", arrayKey: "sections" },
    match: (e, a) =>
      countryOk(a) &&
      (!a.id || fold(e.section_id) === fold(a.id)) &&
      (!a.slug || fold(e.section_id) === fold(a.slug)) &&
      (!a.type || fold(e.topic) === fold(a.type)) &&
      (!a.kind || fold(e.topic) === fold(a.kind)),
    project: (r, lang) => {
      const s = rec(r);
      const figures = arr(s.figures).map((f) => {
        const g = rec(f);
        return { label: pick(g, "label", lang), value: g.value, unit: g.unit, qualifier: pick(g, "qualifier", lang) };
      });
      return real(
        {
          section_id: s.section_id,
          orador: s.speaker,
          tema: s.topic,
          titulo: pick(s, "title", lang),
          texto_es_reconstruido: s.text_es,
          texto_en_traduccion_automatica: s.text_en_auto,
          procedencia_de_la_cita: s.quote_source,
          cifras: figures,
          advertencia: pick(s, "caveat", lang),
          citation_id: s.citation_id,
        },
        String(s.citation_id ?? ""),
      );
    },
    searchable: true,
    searchText: (s) => `Colombia sismo terremoto emergencia económica alocución ${String(s.title_es ?? "")} ${String(s.text_es ?? "")}`,
    searchTitle: (s) => `Alocución 2026-08-12 · ${String(s.title_es ?? s.section_id ?? "")}`,
    searchRef: (s) => ({ dataset: "colombia-alocucion", id: String(s.section_id ?? "") }),
  },

  /* the operating context — including the demo-vs-real policy the model must honor */
  {
    id: "colombia-contexto",
    title_es: "Contexto operativo de la Sala de Crisis Colombia",
    title_en: "Operating context of the Colombia crisis room",
    summary: `${CRISIS} Sin filtros (opcional: id=<note_id>). Notas de contexto de la suite: qué pasó, la REGLA DE PROCEDENCIA que separa lo oficial de lo sintético (note_id=data-real-vs-demostracion), el estado jurídico real del Fondo Milagro y de las cinco medidas de alivio, las superficies de la plataforma y los límites del corpus. Léelo ANTES de responder cualquier pregunta sobre la crisis colombiana: define qué puedes presentar como oficial.`,
    kind: "news",
    addressing: { mode: "index", indexPath: "colombia/corpus/contexto-crisis.json", arrayKey: "notes" },
    match: (e, a) =>
      countryOk(a) &&
      (!a.id || fold(e.note_id) === fold(a.id)) &&
      (!a.slug || fold(e.note_id) === fold(a.slug)) &&
      (!a.type || fold(e.topic) === fold(a.type)),
    project: (r, lang) => {
      const n = rec(r);
      return real(
        {
          note_id: n.note_id,
          tema: n.topic,
          titulo: pick(n, "title", lang),
          nota: pick(n, "body", lang),
          citation_id: n.citation_id,
        },
        String(n.citation_id ?? ""),
      );
    },
    searchable: true,
    searchText: (n) => `Colombia crisis sismo contexto ${String(n.title_es ?? "")} ${String(n.body_es ?? "")}`,
    searchTitle: (n) => `Contexto crisis Colombia · ${String(n.title_es ?? n.note_id ?? "")}`,
    searchRef: (n) => ({ dataset: "colombia-contexto", id: String(n.note_id ?? "") }),
  },

  /* the UNGRD balance snapshots */
  {
    id: "colombia-balance",
    title_es: "Balance de afectación del sismo (UNGRD)",
    title_en: "Earthquake damage balance (UNGRD)",
    summary: `${CRISIS} Sin filtros (opcional: id=<report_id>, status=<oficial_transcrito|reconstruido_demo>). Cortes sucesivos del balance con las 16 cifras de daño (muertos, heridos, desaparecidos, familias y personas afectadas, viviendas, colegios, centros de salud, vías, puentes, acueductos, aeropuertos). SOLO el corte del 2026-08-12 (procedencia=oficial_transcrito) es oficial y citable: es el que el Presidente leyó. Los cortes del 10 y 11 de agosto son reconstrucciones de demostración para poder mostrar una tendencia y llegan marcados origen=demostracion; nunca los cites como balances oficiales.`,
    kind: "signals",
    addressing: { mode: "index", indexPath: "colombia/fixtures/situation-reports.json", arrayKey: "reports" },
    match: (e, a) =>
      countryOk(a) &&
      (!a.id || fold(e.report_id) === fold(a.id)) &&
      (!a.slug || fold(e.report_id) === fold(a.slug)) &&
      (!a.status || fold(e.provenance) === fold(a.status)),
    project: (r) => {
      const s = rec(r);
      const body = {
        report_id: s.report_id,
        publicado: s.published_at,
        fuente: s.source,
        procedencia: s.provenance,
        cifras: s.figures,
        nota: s.note_md,
      };
      return s.provenance === "oficial_transcrito"
        ? real({ ...body, citation_id: s.citation_id }, String(s.citation_id ?? ""))
        : demo(body);
    },
    searchable: true,
    searchText: (s) =>
      `Colombia sismo balance UNGRD muertos heridos desaparecidos viviendas destruidas afectados ${String(s.report_id ?? "")} ${String(s.note_md ?? "")}`,
    searchTitle: (s) => `Balance de afectación · ${String(s.published_at ?? "").slice(0, 10)}`,
    searchRef: (s) => ({ dataset: "colombia-balance", id: String(s.report_id ?? "") }),
  },

  /* affected geographies */
  {
    id: "colombia-zonas",
    title_es: "Zonas afectadas por departamento y municipio",
    title_en: "Affected zones by department and municipality",
    summary: `${CRISIS} Filtros: state=<departamento: código DIVIPOLA (p. ej. 27, 66, 05) o nombre>, slug=<municipio>, level=<departamento|municipio>, limit. Cubre los 14 departamentos afectados (UNGRD): los cinco más golpeados llevan el desglose de las 16 cifras; los nueve secundarios van con severidad 1-2 y sin cifras. Severidad 1-5 y distancia al epicentro por zona. El TOTAL NACIONAL es oficial; el reparto por departamento y municipio es una asignación de demostración (origen=demostracion) que respeta ese total. No presentes una cifra municipal como dato oficial.`,
    kind: "signals",
    addressing: { mode: "index", indexPath: "colombia/fixtures/affected-zones.json", arrayKey: "zones" },
    match: (e, a) => {
      if (!countryOk(a)) return false;
      const isMuni = !!e.municipality_code;
      if (a.level && fold(a.level) !== (isMuni ? "municipio" : "departamento")) return false;
      if (a.state && fold(e.dept_code) !== fold(a.state) && fold(e.dept_name) !== fold(a.state)) return false;
      if (a.slug && fold(e.municipality) !== fold(a.slug) && fold(e.municipality_code) !== fold(a.slug)) return false;
      if (a.id && fold(e.municipality_code) !== fold(a.id) && fold(e.dept_code) !== fold(a.id)) return false;
      return true;
    },
    project: (r) => {
      const z = rec(r);
      return demo({
        nivel: z.municipality_code ? "municipio" : "departamento",
        departamento: z.dept_name,
        dept_code: z.dept_code,
        municipio: z.municipality,
        municipality_code: z.municipality_code,
        severidad_1a5: z.severity,
        km_al_epicentro: z.epicentro_km,
        cifras: z.stats,
      });
    },
    searchable: true,
    searchText: (z) => `Colombia sismo zona afectada ${String(z.dept_name ?? "")} ${String(z.municipality ?? "")} severidad`,
    searchTitle: (z) => `Zona afectada · ${String(z.municipality ?? z.dept_name ?? "")}`,
    searchRef: (z) => ({ dataset: "colombia-zonas", state: String(z.dept_code ?? ""), slug: String(z.municipality ?? "") }),
  },

  /* the accountability spine */
  {
    id: "colombia-promesas",
    title_es: "Compromisos anunciados en la alocución (rastreador)",
    title_en: "Commitments announced in the address (tracker)",
    summary: `${CRISIS} Filtros: status=<anunciado|en_diseno|decretado|operativo|cumplido>, type=<emergencia|alivios|fondo|reconstruccion|reactivacion|busqueda|humanitario|institucional>, id=<promise_id>. Cada compromiso anunciado el 2026-08-12, con su frase en español, su estado actual y su meta cuantificada cuando existe. FUENTE REAL Y CITABLE. La frase es una reconstrucción fiel de una traducción automática: no la entrecomilles como textual.`,
    kind: "events",
    addressing: { mode: "index", indexPath: "colombia/fixtures/promises.json", arrayKey: "promises" },
    match: (e, a) =>
      countryOk(a) &&
      (!a.id || fold(e.promise_id) === fold(a.id)) &&
      (!a.slug || fold(e.promise_id) === fold(a.slug)) &&
      (!a.status || fold(e.status) === fold(a.status)) &&
      (!a.type || fold(e.category) === fold(a.type)) &&
      (!a.kind || fold(e.category) === fold(a.kind)),
    project: (r, lang) => {
      const p = rec(r);
      const m = rec(p.metric);
      return real(
        {
          promise_id: p.promise_id,
          frase_reconstruida: p.quote_es,
          procedencia_de_la_cita: p.quote_source,
          categoria: p.category,
          anunciado_el: p.announced_at,
          estado: p.status,
          orador: p.speaker,
          meta: m.label_es ? { indicador: pick(m, "label", lang), actual: m.current, objetivo: m.target, unidad: m.unit } : undefined,
          evidencia_url: p.evidence_url,
          citation_id: p.citation_id,
        },
        String(p.citation_id ?? ""),
      );
    },
    searchable: true,
    searchText: (p) => `Colombia compromiso anunciado alocución promesa ${String(p.quote_es ?? "")} ${String(p.category ?? "")}`,
    searchTitle: (p) => `Compromiso · ${String(p.promise_id ?? "")}`,
    searchRef: (p) => ({ dataset: "colombia-promesas", id: String(p.promise_id ?? "") }),
  },

  /* the five relief measures */
  {
    id: "colombia-alivios",
    title_es: "Las cinco medidas de alivio anunciadas",
    title_en: "The five announced relief measures",
    summary: `${CRISIS} Filtros: id=<servicios_publicos|arriendo|tributario|apoyo_familias|apoyo_comerciantes>, status. Las cinco medidas anunciadas el 2026-08-12 con su frase de anuncio y su estado. FUENTE REAL Y CITABLE. Al 2026-08-13 las cinco están en estado 'anunciado': sin decreto, sin metas, sin presupuesto y sin giros. No afirmes que están pagando.`,
    kind: "events",
    addressing: { mode: "index", indexPath: "colombia/fixtures/relief-programs.json", arrayKey: "programs" },
    match: (e, a) =>
      countryOk(a) &&
      (!a.id || fold(e.id) === fold(a.id)) &&
      (!a.slug || fold(e.id) === fold(a.slug)) &&
      (!a.status || fold(e.status) === fold(a.status)),
    project: (r, lang) => {
      const p = rec(r);
      return real(
        {
          programa_id: p.id,
          nombre: pick(p, "name", lang),
          frase_reconstruida: p.quote_es,
          estado: p.status,
          decreto: p.decree_ref,
          beneficiarios_meta: p.beneficiaries_target,
          beneficiarios_alcanzados: p.beneficiaries_reached,
          presupuesto_cop: p.budget_cop,
          girado_cop: p.disbursed_cop,
          citation_id: p.citation_id,
        },
        String(p.citation_id ?? ""),
      );
    },
    searchable: true,
    searchText: (p) => `Colombia alivio medida subsidio arriendo servicios públicos tributario comerciantes ${String(p.name_es ?? "")}`,
    searchTitle: (p) => `Medida de alivio · ${String(p.name_es ?? p.id ?? "")}`,
    searchRef: (p) => ({ dataset: "colombia-alivios", id: String(p.id ?? "") }),
  },

  /* shelters — synthetic */
  {
    id: "colombia-albergues",
    title_es: "Red de albergues (datos de demostración)",
    title_en: "Shelter network (demonstration data)",
    summary: `${CRISIS} Filtros: state=<departamento: código DIVIPOLA o nombre>, slug=<municipio>, id=<shelter_id>, limit. Albergues con capacidad, ocupación, servicios y organización responsable. ${DEMO_WARNING} La plataforma NO tiene todavía el censo oficial de albergues.`,
    kind: "signals",
    addressing: { mode: "index", indexPath: "colombia/fixtures/shelters.json", arrayKey: "shelters" },
    match: (e, a) => {
      if (!countryOk(a)) return false;
      if (a.id && fold(e.shelter_id) !== fold(a.id)) return false;
      if (a.state && fold(e.dept_code) !== fold(a.state) && fold(e.dept_name) !== fold(a.state) && fold(deptName(e.dept_code)) !== fold(a.state)) return false;
      if (a.slug && fold(e.municipality) !== fold(a.slug)) return false;
      return true;
    },
    project: (r) => {
      const s = rec(r);
      const cap = Number(s.capacity) || 0;
      const occ = Number(s.occupancy) || 0;
      return demo({
        shelter_id: s.shelter_id,
        nombre: s.name,
        departamento: deptName(s.dept_code),
        municipio: s.municipality,
        capacidad: cap,
        ocupacion: occ,
        ocupacion_pct: cap ? Math.round((occ / cap) * 100) : null,
        servicios: s.services,
        gestor: s.manager_org,
      });
    },
    searchable: true,
    searchText: (s) => `Colombia albergue refugio damnificados ${String(s.name ?? "")} ${String(s.municipality ?? "")}`,
    searchTitle: (s) => `Albergue · ${String(s.name ?? "")} (${String(s.municipality ?? "")})`,
    searchRef: (s) => ({ dataset: "colombia-albergues", id: String(s.shelter_id ?? "") }),
  },

  /* the fund ledger — synthetic */
  {
    id: "colombia-fondo",
    title_es: "Libro mayor del Fondo Milagro (datos de demostración)",
    title_en: "Fondo Milagro ledger (demonstration data)",
    summary: `${CRISIS} Filtros: status=<in|out> (dirección del movimiento), type=<nacion|privado|internacional|multilateral|persona>, id=<entry id>, limit. Movimientos encadenados por hash: aportes recibidos y giros a obras. ${DEMO_WARNING} El Fondo Milagro fue ANUNCIADO el 2026-08-12 y no existe jurídicamente: no ha recibido un solo peso. Si preguntan cuánto dinero tiene el Fondo, la respuesta correcta es que aún no tiene cuentas y que estas cifras son una demostración de cómo se vería su contabilidad pública.`,
    kind: "finance",
    addressing: { mode: "index", indexPath: "colombia/fixtures/fondo-ledger.json", arrayKey: "entries" },
    match: (e, a) =>
      countryOk(a) &&
      (!a.id || fold(e.id) === fold(a.id)) &&
      (!a.status || fold(e.direction) === fold(a.status)) &&
      (!a.type || fold(e.counterparty_type) === fold(a.type)) &&
      (!a.slug || fold(e.project_id) === fold(a.slug)),
    project: (r) => {
      const e = rec(r);
      return demo({
        entry_id: e.id,
        fecha: e.ts,
        direccion: e.direction === "in" ? "aporte recibido" : "giro realizado",
        monto_cop: e.amount_cop,
        monto_usd: e.amount_usd,
        contraparte: e.counterparty,
        tipo_contraparte: e.counterparty_type,
        instrumento: e.instrument,
        project_id: e.project_id,
        descripcion: e.description,
        hash: e.hash,
      });
    },
  },

  /* reconstruction works — synthetic */
  {
    id: "colombia-obras",
    title_es: "Cartera de obras de reconstrucción (datos de demostración)",
    title_en: "Reconstruction works portfolio (demonstration data)",
    summary: `${CRISIS} Filtros: sector=<salud|educacion|vivienda|vias|puentes|acueductos|aeropuertos|comunitario>, state=<departamento>, slug=<municipio>, status=<identificado|estructuracion|contratacion|ejecucion|entregado>, id=<project_id>, limit. Obras con presupuesto, comprometido, girado, avance físico, contratista y banderas de riesgo. ${DEMO_WARNING} Los conteos de daño que la cartera intenta cubrir sí son oficiales y están en colombia-balance.`,
    kind: "signals",
    addressing: { mode: "index", indexPath: "colombia/fixtures/reconstruction-projects.json", arrayKey: "projects" },
    match: (e, a) => {
      if (!countryOk(a)) return false;
      if (a.id && fold(e.project_id) !== fold(a.id)) return false;
      if (a.slug && fold(e.municipality) !== fold(a.slug) && fold(e.project_id) !== fold(a.slug)) return false;
      if (a.sector && fold(e.sector) !== fold(a.sector)) return false;
      if (a.status && fold(e.status) !== fold(a.status)) return false;
      if (a.state && fold(e.dept_code) !== fold(a.state) && fold(deptName(e.dept_code)) !== fold(a.state)) return false;
      return true;
    },
    project: (r) => {
      const p = rec(r);
      return demo({
        project_id: p.project_id,
        nombre: p.name,
        sector: p.sector,
        departamento: deptName(p.dept_code),
        municipio: p.municipality,
        estado: p.status,
        presupuesto_cop: p.budget_cop,
        comprometido_cop: p.committed_cop,
        girado_cop: p.disbursed_cop,
        avance_fisico_pct: p.physical_progress_pct,
        contratista: p.contractor,
        banderas: arr(p.flags).map((f) => {
          const g = rec(f);
          return { codigo: g.code, severidad: g.severity, etiqueta: g.label_es };
        }),
      });
    },
    searchable: true,
    searchText: (p) => `Colombia reconstrucción obra ${String(p.name ?? "")} ${String(p.sector ?? "")} ${String(p.municipality ?? "")}`,
    searchTitle: (p) => `Obra · ${String(p.name ?? "")}`,
    searchRef: (p) => ({ dataset: "colombia-obras", id: String(p.project_id ?? "") }),
  },
];

/** DIVIPOLA department code to name, for the five affected departments. */
function deptName(code: unknown): string {
  const map: Record<string, string> = {
    "27": "Chocó",
    "66": "Risaralda",
    "63": "Quindío",
    "17": "Caldas",
    "76": "Valle del Cauca",
  };
  return map[String(code ?? "")] ?? String(code ?? "");
}
