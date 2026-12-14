// Types for the password-gated press briefs at /prensa/$slug. TYPES ONLY:
// every /assets/*.js chunk is public, so no brief text ever lives under src/
// or public/. The server serves it from server/prensa/content/<slug>.json
// behind the per-slug unlock cookie (GET /api/prensa/content?slug=…).
//
// Inline text may carry two markers, rendered by components/prensa/Inline:
// **bold** and *italic*. Nothing else is interpreted (no HTML, no links).

export type PrensaBlock =
  | { type: "paragraph"; text: string }
  | { type: "bullets"; items: string[] }
  | { type: "numbered"; items: string[] }
  | { type: "sub"; n: string; heading: string; items: string[] }
  | { type: "callout"; text: string };

export interface PrensaSection {
  id: string;
  heading: string;
  blocks: PrensaBlock[];
}

export interface PrensaPartner {
  name: string;
  role: string;
  bio: string;
}

export interface PrensaBrief {
  slug: string;
  version: 1;
  lang: "es";
  /** The outlet the brief was prepared for. */
  outlet: string;
  /** Gate line ("Preparado para …"); also served pre-unlock by the access status. */
  preparedFor: string;
  /** The quiet confidentiality band at the top of the page. */
  band: string;
  title: string;
  /** The brief's own distribution line. */
  restriction: string;
  dateline: string[];
  summary: { id: string; heading: string; body: string };
  sections: PrensaSection[];
  team: {
    id: string;
    heading: string;
    partnersHeading: string;
    partners: PrensaPartner[];
    /** Organizations only: advisors are never named. */
    advisorsHeading: string;
    advisors: string[];
  };
  questions: {
    id: string;
    heading: string;
    groups: Array<{ title: string; items: Array<{ n: number; text: string }> }>;
  };
  contact: { id: string; heading: string; name: string; email: string; site: string; sourcesNote: string };
  /** The full confidentiality notice for the footer. */
  notice: string;
}

/** GET /api/prensa/access?slug=… */
export interface PrensaAccessStatus {
  unlocked: boolean;
  /** False when the gate is misconfigured (missing env on Vercel). */
  available: boolean;
  expiresAt: string | null;
  /** Gate line for this slug ("Preparado para …"). */
  preparedFor: string;
}

export const PRENSA_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
