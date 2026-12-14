/**
 * Referentes globales — the evidence base behind the suite.
 *
 * `public/data/colombia/real/global-initiatives.json` carries the initiatives
 * themselves (what each one proved, which modules it validates, its sources);
 * this file carries only the two editorial maps that have no place in a data
 * file: which insight each existing feature implements, and which gaps the
 * dossier exposed that the suite does NOT have yet.
 *
 * The split matters. A referente is a fact about somebody else's reconstruction
 * and lives in the cited data. A "we already built this" claim is a claim
 * about *our* code, so it lives next to the code and its copy lives in i18n.
 */

/**
 * The suite's module slugs — the routes a referente may claim to validate.
 * One entry per id in `SUITE_MODULES`; `modules.test.ts` checks the data against
 * that list, and `scripts/colombia/check-real-data.ts` derives its own set from
 * it, so this union is the only copy and it must not fall behind.
 */
export type ModuleSlug =
  | "sala"
  | "fondo"
  | "registro"
  | "desaparecidos"
  | "albergues"
  | "logistica"
  | "reconstruccion"
  | "servicios"
  | "verificar"
  | "reloj"
  | "briefing";

/** One initiative as baked into the real data. Spanish-only by design: the
 *  cited files of this data set carry `*_es` fields and are not translated. */
export interface GlobalInitiative {
  id: string;
  name: string;
  country_es: string;
  years: string;
  what_it_proved_es: string;
  applies_to: ModuleSlug[];
  outcome_note_es: string;
  citations: string[];
}

export interface GlobalInitiativesFile {
  synthetic: false;
  generated_at: string;
  source_note: string;
  count: number;
  citations: string[];
  ingest: { status: string; retrieved_at: string; note: string };
  initiatives: GlobalInitiative[];
}

/**
 * Insight → the feature that already implements it. Copy in i18n under
 * `colombia-h.ref.lesson.<id>.{insight,feature}`; `referentes` are ids from the
 * baked file, so a renamed initiative surfaces as a missing name rather than a
 * silently wrong attribution.
 */
export interface AppliedLesson {
  id: string;
  referentes: string[];
  modules: ModuleSlug[];
}

export const APPLIED_LESSONS: AppliedLesson[] = [
  {
    id: "expediente-unico",
    referentes: ["ucrania-dream-erecovery", "bid-mapainversiones"],
    modules: ["reconstruccion"],
  },
  {
    id: "embudo",
    referentes: ["puerto-rico-cor3"],
    modules: ["fondo", "reloj"],
  },
  {
    id: "libro-en-la-entrada",
    referentes: ["haiti-2010-trazabilidad"],
    modules: ["fondo"],
  },
  {
    id: "banderas-rojas",
    referentes: ["ocp-banderas-rojas", "cost-transparencia-infraestructura"],
    modules: ["reconstruccion"],
  },
  {
    id: "censo-puerta-unica",
    referentes: ["cdmx-2017-reconstruccion", "nepal-nra-tramos"],
    modules: ["registro"],
  },
  {
    id: "privacidad-por-diseno",
    referentes: ["person-finder-ushahidi"],
    modules: ["desaparecidos"],
  },
  {
    id: "canal-verificado",
    referentes: ["haiti-2010-trazabilidad"],
    modules: ["verificar"],
  },
  {
    id: "indicadores-fijos",
    referentes: ["indonesia-japon-tableros", "chile-27f-fondo-reconstruccion"],
    modules: ["reloj", "servicios"],
  },
];

/**
 * Gaps the dossier exposed that this suite does NOT have. Deliberately capped
 * at four and deliberately not built: a pitch that lists everything it lacks as
 * "coming soon" is a roadmap, and a roadmap is not a commitment. Copy lives in
 * i18n under `colombia-h.ref.next.<id>.{title,detail}`.
 */
export interface NextCapability {
  id: string;
  /** Initiative id in the baked file that demonstrates the capability. */
  referente: string;
}

export const NEXT_CAPABILITIES: NextCapability[] = [
  { id: "pagos-restringidos", referente: "ucrania-dream-erecovery" },
  { id: "aseguramiento-independiente", referente: "cost-transparencia-infraestructura" },
  { id: "banderas-secop-automaticas", referente: "ocp-banderas-rojas" },
  { id: "censo-versionado-apelable", referente: "cdmx-2017-reconstruccion" },
];
