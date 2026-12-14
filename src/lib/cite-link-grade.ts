/**
 * Link grade: how specific a link a citation can honestly offer.
 *
 * The two-click contract promises the reader lands on the publisher's record
 * for this figure, not a landing page. Three grades:
 *
 *   "record" : the citation record carries its own URL (the pipeline's
 *              dead-link gate covers these). Present it as the record link.
 *   "deep"   : no record URL, but the source's `url_template` derives a
 *              per-id deep link (country + indicator) from the id alone.
 *   "portal" : the best we can reconstruct is a landing page (`url_root`, or
 *              a template that ignores the id). Never present this as the
 *              record link: route the click to the provenance drawer, which
 *              shows the portal link labeled as generic.
 *
 * Kept out of source-registry.ts deliberately: that file is a merge hotspot
 * (every data PR appends to it); this is a UI-resolution primitive.
 */

import { sourceFor } from "./source-registry";

export type CitationLinkGrade = "record" | "deep" | "portal";

export function linkGradeFor(citationId: string, recordUrl?: string | null): CitationLinkGrade {
  const url = recordUrl?.trim();
  if (url && url !== "#") return "record";
  const tmpl = sourceFor(citationId).url_template;
  // `Function.length` = declared parameters. A template that declares none
  // (`() => "https://natlex.ilo.org"`) cannot vary with the id: it is a
  // landing page in disguise, exactly what the registry's constant-URL law
  // databases are. Only an id-parameterized template earns "deep".
  // Contract with the registry: url_template parameters must not carry
  // defaults. `(id = "") => …` has Function.length 0 and would grade portal.
  if (tmpl && tmpl.length > 0) return "deep";
  return "portal";
}
