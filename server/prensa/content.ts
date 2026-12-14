// Brief text for /prensa/$slug, served only by the cookie-gated
// GET /api/prensa/content?slug=…. Imported statically so the Vercel function
// bundle carries the JSON and nothing under src/ or public/ (both public) ever
// holds it. To add a slug: add content/<slug>.json, register it below, set
// PRENSA_PASSWORD_<SLUG_UPPER> on Vercel (docs/plataforma/prensa.md).

import { PRENSA_SLUG_RE, type PrensaBrief } from "../../src/lib/prensa-content.js";
import ejemplo from "./content/ejemplo.json" with { type: "json" };

const BRIEFS: Record<string, PrensaBrief> = {
  ejemplo: ejemplo as PrensaBrief,
};

export const PRENSA_SLUGS: readonly string[] = Object.keys(BRIEFS);

/** The brief for a known slug, or null (unknown or malformed). */
export function loadBrief(slug: string | null | undefined): PrensaBrief | null {
  if (typeof slug !== "string" || !PRENSA_SLUG_RE.test(slug)) return null;
  return Object.prototype.hasOwnProperty.call(BRIEFS, slug) ? BRIEFS[slug]! : null;
}
