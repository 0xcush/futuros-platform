/**
 * Loader tipado del pack de preguntas del piloto de Costa Rica (Nosara).
 *
 * El pack se genera desde el corte de datos real
 * (`scripts/cr-pilot/build-question-pack.ts`), así que este módulo NO decide
 * qué se puede responder: solo lee el estado ya calculado y lo expone tipado
 * para que una superficie de chat o de pack lo pinte.
 *
 * La razón de mantener el cálculo fuera de la UI es que el estado tiene que
 * poder caer solo: si una fuente deja de responder y se regenera el corte, la
 * pregunta pasa a `cant-answer` sin que nadie toque un componente.
 */

/** Calculado en el build del pack, nunca escrito a mano. */
export type QuestionStatus = "live" | "partial" | "cant-answer";

export type PackAudience = "municipalidad" | "asada" | "cooperativa" | "regulador";

export interface PackCellRef {
  cell_id: string;
  present: boolean;
  coverage: string;
  value: number | string | null;
  unit: string | null;
  citation_id: string | null;
  source_url: string | null;
  layer_id: string | null;
}

export interface PackQuestion {
  id: string;
  question_es: string;
  audience: PackAudience[];
  requires: string[];
  why_es: string;
  answer_shape_es: string;
  status: QuestionStatus;
  cells: PackCellRef[];
  /** Solo poblado en `cant-answer`: capas o celdas que faltan. */
  blocked_by: string[];
}

export interface CrPilotPack {
  pack_id: string;
  pilot_id: string;
  generated_at: string;
  generator: string;
  slice_probed_at: string;
  note_es: string;
  counts: { total: number; live: number; partial: number; cant_answer: number };
  questions: PackQuestion[];
}

const PACK_URL = "/data/cr-pilot/nosara/question-pack.json";

let cached: Promise<CrPilotPack | null> | null = null;

/**
 * Descarta cualquier pregunta a la que le falte lo mínimo para renderizarse.
 * Un pack corrupto debe degradar a menos preguntas, nunca a una pregunta que
 * afirme un estado que no puede sostener.
 */
function sanitize(raw: unknown): CrPilotPack | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Partial<CrPilotPack>;
  if (!Array.isArray(p.questions) || !p.pack_id) return null;
  const valid: QuestionStatus[] = ["live", "partial", "cant-answer"];
  const questions = p.questions.filter(
    (q): q is PackQuestion =>
      Boolean(q) &&
      typeof q.id === "string" &&
      typeof q.question_es === "string" &&
      valid.includes(q.status) &&
      Array.isArray(q.cells),
  );
  if (questions.length === 0) return null;
  return { ...(p as CrPilotPack), questions };
}

/** Una sola descarga compartida por todas las superficies que lo pidan. */
export function loadCrPilotPack(): Promise<CrPilotPack | null> {
  if (cached) return cached;
  cached = fetch(PACK_URL)
    .then((r) => (r.ok ? r.json() : null))
    .then((raw) => (raw ? sanitize(raw) : null))
    .catch(() => null);
  return cached;
}

/** Preguntas que el corte actual sí sostiene — con o sin salvedad. */
export function answerable(pack: CrPilotPack): PackQuestion[] {
  return pack.questions.filter((q) => q.status !== "cant-answer");
}

/**
 * Las que no se pueden responder. Es la lista que vale llevar a una reunión:
 * cada una es un pedido concreto de acceso a datos.
 */
export function blocked(pack: CrPilotPack): PackQuestion[] {
  return pack.questions.filter((q) => q.status === "cant-answer");
}

export function byAudience(pack: CrPilotPack, audience: PackAudience): PackQuestion[] {
  return pack.questions.filter((q) => q.audience.includes(audience));
}

/** Citas únicas que sostienen una pregunta, para pintar los chips de fuente. */
export function citationsFor(q: PackQuestion): Array<{ citation_id: string; source_url: string }> {
  const seen = new Set<string>();
  const out: Array<{ citation_id: string; source_url: string }> = [];
  for (const c of q.cells) {
    if (!c.citation_id || !c.source_url || seen.has(c.citation_id)) continue;
    seen.add(c.citation_id);
    out.push({ citation_id: c.citation_id, source_url: c.source_url });
  }
  return out;
}

/** Solo para tests: reinicia la descarga cacheada. */
export function __resetPackCache(): void {
  cached = null;
}
