/**
 * The module map of the Colombia crisis suite, as the pitch page presents it.
 *
 * Kept as data rather than JSX so the map has exactly one definition: the pitch
 * renders it, `modules.test.ts` asserts every announced commitment has a surface
 * behind it, and a future nav or docs page can read the same list. Copy lives in
 * i18n under the keys named here, never inline.
 */

/** Which of the four strategic pillars a surface primarily serves. */
export type Pillar = "data-trust" | "sovereign-model" | "governance" | "frontier";

export interface SuiteModule {
  /** Stable id; the i18n keys are `colombia-h.mod.<id>.{name,pitch}`. */
  id: string;
  route: string;
  pillar: Pillar;
  /**
   * Where the module's headline stat comes from. `figure` reads the latest
   * situation report (real, cited); `count` counts rows in a fixture (demo);
   * `real_count` counts rows in a real-data cited file.
   */
  stat:
    | { kind: "figure"; key: string }
    | { kind: "count"; source: "households" | "cases" | "shelters" | "shipments" | "ledger" | "projects" | "promises" }
    | { kind: "real_count"; source: "channels" | "tech_promises" | "services" };
}

/**
 * Eleven surfaces, in the order a minister would walk them: situation first,
 * then money, then people, then logistics and works, then the service map,
 * the daily rhythm and the accountability clock.
 */
export const SUITE_MODULES: SuiteModule[] = [
  { id: "sala", route: "/colombia", pillar: "frontier", stat: { kind: "figure", key: "people_affected" } },
  { id: "fondo", route: "/colombia/fondo-milagro", pillar: "governance", stat: { kind: "count", source: "ledger" } },
  { id: "verificar", route: "/colombia/verificar", pillar: "data-trust", stat: { kind: "real_count", source: "channels" } },
  { id: "registro", route: "/colombia/registro", pillar: "data-trust", stat: { kind: "count", source: "households" } },
  { id: "desaparecidos", route: "/colombia/desaparecidos", pillar: "data-trust", stat: { kind: "figure", key: "missing" } },
  { id: "albergues", route: "/colombia/albergues", pillar: "frontier", stat: { kind: "count", source: "shelters" } },
  { id: "logistica", route: "/colombia/logistica", pillar: "frontier", stat: { kind: "count", source: "shipments" } },
  { id: "reconstruccion", route: "/colombia/reconstruccion", pillar: "governance", stat: { kind: "count", source: "projects" } },
  { id: "servicios", route: "/colombia/servicios", pillar: "frontier", stat: { kind: "real_count", source: "services" } },
  { id: "briefing", route: "/colombia/briefing", pillar: "sovereign-model", stat: { kind: "count", source: "promises" } },
  { id: "reloj", route: "/colombia/reloj", pillar: "governance", stat: { kind: "real_count", source: "tech_promises" } },
];

/** The four pillars, in the canonical order of state/FOUR_PILLARS.md. */
export const PILLARS: Pillar[] = ["data-trust", "sovereign-model", "governance", "frontier"];

/** The pitch's sections, in order. Presenter mode advances through these. */
export const PITCH_SECTIONS = [
  "problema",
  "modulos",
  "referentes",
  "pilares",
  "despliegue",
  "peticion",
] as const;
export type PitchSection = (typeof PITCH_SECTIONS)[number];

/** Seconds each section holds before presenter mode advances. */
export const PRESENTER_INTERVAL_S = 14;
