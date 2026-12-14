// Citation resolution for the pilot lane.
//
// Lives in its own module because BOTH tools.ts (get_pilot, and every other tool
// that resolves a global id) and tools-action.ts (recommend_action) need it, and
// tools.ts already imports tools-action.ts at runtime for ACTION_TOOLS — so a
// back-import would be a genuine cycle. One definition, two callers, no cycle.

import type { DataSource } from "./data.js";
import type { ChatCitation } from "./types.js";

/** Global citation registry, loaded lazily for ids that don't travel inside
 *  a payload (pulse positions, contradiction claims). Case-insensitive: the
 *  model sometimes upcases an ISO tail (`wb-…-ARG-2024`); the client's chip
 *  registry lowercases too, so an exact-case miss here would omit the record
 *  and leave CiteRef dangling after letter F removed syntheticCitation. */
export async function resolveGlobal(data: DataSource, ids: string[]): Promise<ChatCitation[]> {
  const wanted = [...new Set(ids.filter(Boolean))];
  if (!wanted.length) return [];
  const all = await data.readJson<ChatCitation[]>("citations.json");
  if (!all) return [];
  const byId = new Map(all.map((c) => [c.id.toLowerCase(), c]));
  const out: ChatCitation[] = [];
  const seen = new Set<string>();
  for (const id of wanted) {
    const hit = byId.get(id.toLowerCase());
    if (!hit) continue;
    const key = hit.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(hit);
  }
  return out;
}

/* ── pilot citations ──────────────────────────────────────────────────────── */

/** `field_status` values that mean the figures were observed in the field rather
 *  than designed. 7 of 67 pilots; the other 60 get a design-estimate citation. */
const FIELD_VALIDATED = new Set(["piloting", "scaled", "scaling"]);

/** Host of a URL, for a minted citation's `source`. Never throws on junk. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.slice(0, 60);
  }
}

export interface PilotCitationSet {
  citations: ChatCitation[];
  citation_ids: string[];
}

/**
 * REAL citations for one pilot detail record.
 *
 * A pilot's on-disk `citations` is an array of bare id STRINGS. Three call sites
 * used to cast that straight to `ChatCitation[]`, and `flushCitations` then
 * dropped every one of them on `c.id` — a string has no `.id`. Silently: no
 * error, no log, no chip. That is why the portfolio's flagship bankability
 * question shipped ~40 inline footnotes and ZERO citation objects in all three
 * tiers, and why the client's `syntheticCitation` fallback then reconstructed
 * credible-looking links to institution homepages for ids nothing had returned.
 *
 * Resolution order, first hit wins per id — the same inline → global → fallback
 * precedence `collectCitations` already uses for the generic dataset path:
 *
 *  1. the global registry (`citations.json`). Recovers 202 of the 274 distinct
 *     ids the portfolio references, i.e. 40 of 67 pilots resolve completely,
 *     with no new data authoring at all;
 *  2. the pilot's ARCHETYPE sheet, whose `citations[]` are already object-shaped
 *     with real source/title/url/year. 31 archetype files hold 233 such records
 *     that no chat tool has ever read;
 *  3. `source_urls` (present on 67/67, 366 URLs) minted as explicitly-labelled
 *     BASIS citations. These are institution and landing pages, so the title
 *     says "fuente base del piloto" and must never read as the source of a
 *     specific number;
 *  4. exactly ONE design-estimate citation per non-field-validated pilot — the
 *     honest anchor for capex/opex/impact, which are `[ASSUMPTION]` figures no
 *     external source backs.
 *
 * An id that resolves to NOTHING is DROPPED, deliberately. Passing it through as
 * a reconstructed record is precisely what the client fallback does and what
 * turns `caf-infra-2024` into a confident link to caf.com. Dropped here, plus the
 * handler's marker reconciliation, means a footnote citing one cannot survive
 * into the shipped answer.
 */
export async function resolvePilotCitations(
  data: DataSource,
  pilot: Record<string, unknown>,
): Promise<PilotCitationSet> {
  const slug = typeof pilot.slug === "string" ? pilot.slug : "";
  const ids = Array.isArray(pilot.citations)
    ? (pilot.citations as unknown[]).filter((c): c is string => typeof c === "string" && !!c.trim())
    : [];

  const out: ChatCitation[] = [];
  const seen = new Set<string>();
  const push = (c: ChatCitation | undefined) => {
    if (!c || !c.id || seen.has(c.id)) return;
    seen.add(c.id);
    out.push(c);
  };

  // 1 — global registry.
  for (const c of await resolveGlobal(data, ids)) push(c);

  // 2 — the archetype sheet, for ids the registry does not carry.
  const unresolved = ids.filter((id) => !seen.has(id));
  if (unresolved.length && typeof pilot.archetype === "string" && /^[a-z0-9-]{2,60}$/.test(pilot.archetype)) {
    const arch = await data.readJson<{ citations?: ChatCitation[] }>(`pilot-archetypes/${pilot.archetype}.json`);
    const byId = new Map((arch?.citations ?? []).filter((c) => c && c.id).map((c) => [c.id, c]));
    for (const id of unresolved) push(byId.get(id));
  }

  // 3 — source_urls as labelled basis citations.
  const srcUrls = Array.isArray(pilot.source_urls)
    ? (pilot.source_urls as unknown[]).filter((u): u is string => typeof u === "string" && /^https?:\/\//.test(u))
    : [];
  const name = typeof pilot.name_es === "string" ? pilot.name_es : slug;
  const lastUpdate =
    pilot.dates && typeof pilot.dates === "object"
      ? String((pilot.dates as Record<string, unknown>).last_update ?? "")
      : "";
  srcUrls.forEach((url, i) => {
    push({
      id: `pilot-${slug}-src-${i}`,
      source: hostOf(url),
      title: `Fuente base del piloto: ${name}`,
      url,
      ...(lastUpdate ? { retrieved_at: lastUpdate } : {}),
    });
  });

  // 4 — the one design-estimate citation. Not emitted for a field-validated
  // pilot: there the figures are observations, and labelling them a design
  // estimate would be its own inaccuracy.
  const fieldStatus = typeof pilot.field_status === "string" ? pilot.field_status : "";
  if (slug && !FIELD_VALIDATED.has(fieldStatus)) {
    const year = Number(lastUpdate.slice(0, 4));
    push({
      id: `pilot-${slug}-design`,
      source: "Futuros · estimación de diseño",
      title: `Estimación de diseño (base [ASSUMPTION]) · ${name}`,
      url: `/pilotos/${slug}`,
      ...(Number.isFinite(year) && year > 2000 ? { year } : {}),
    });
  }

  return { citations: out, citation_ids: out.map((c) => c.id) };
}

