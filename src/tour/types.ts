// Shared tour types. No logic, no imports from the app — so both the step table
// and the action layer can depend on this without a cycle.

export type TourStepId =
  | "welcome"
  | "pillars"
  | "map"
  | "country"
  | "chat"
  | "sovereign"
  | "pilots"
  | "finish";

export type ChapterId = "tesis" | "atlas" | "ia" | "pilotos";

/** The verbs a step can ask the app to perform on entry. Implemented in actions.ts. */
export type TourActionId =
  | "resetRegion"
  | "selectDemoCountry"
  | "openDemoParameter"
  | "openChatAndAsk"
  | "gotoDemoPilot";

export interface TourStep {
  id: TourStepId;
  chapter: ChapterId;
  /** "overlay" = full-screen flipbook; "anchored" = small card + spotlight. */
  layout: "overlay" | "anchored";
  /** Route the platform must be on for this step. */
  route?: string;
  /** data-tour selector for the anchored element. */
  target?: string;
  /**
   * The screen-edge column this beat reserves for its card.
   *
   * Replaces `pin` and `position`, which only ever moved the CARD: a
   * corner-pinned 440px card sat on top of a chat panel that is `fixed` and
   * inset from both sides at every desktop breakpoint, because two authorities
   * placed two boxes and never spoke. `dock` names a column that is guaranteed
   * empty — see `vacate` for who empties it — and `placeCard` in `placement.ts`
   * is the single resolver.
   */
  dock?: "left" | "right";
  /**
   * The surface that gives the column up, when this beat's anchor would
   * otherwise sit in it. Absent means the anchor's own geometry leaves the
   * column clear, or the card is pushed clear of the anchor vertically (see
   * `placeCard`).
   *
   * A `vacate` beat's anchor has to be ON SCREEN for the contract to mean
   * anything: the orchestrator publishes nothing, and falls back to the overlay
   * card, when a beat that stages no surface of its own is entered with its
   * anchor missing.
   */
  vacate?: "panel" | "panes";
  /** How many `bullet.N` copy keys this step renders. */
  bullets: number;
  /** Verb to run when this step becomes active. */
  action?: TourActionId;
  /** false = this beat is skipped on phones. */
  mobile: boolean;
}

export interface Chapter {
  id: ChapterId;
  steps: TourStepId[];
}
