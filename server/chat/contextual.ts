// contextual.ts — deterministic Contextual Retrieval for a STRUCTURED corpus.
//
// Anthropic's Contextual Retrieval prepends an LLM-generated blurb situating each
// chunk before embedding, to fix the "this chunk doesn't say which country/topic
// it's about" recall failure. For a structured corpus we don't need an LLM: the
// situating context (dataset family · country · pillar) is already in the
// record's metadata. Prepending those human-readable labels to the embedded text
// is deterministic, free, and MORE reliable than an LLM guess — a signal record
// whose text is just "homicidios cayeron 12%" now embeds with "Señales · México ·
// Seguridad" so a query about Mexican security retrieves it. Pure + unit-tested;
// used by scripts/build-search-index.ts at embed time (the snippet/title shown to
// the user are unchanged — only the embedded text gains context).

export interface ContextMaps {
  /** dataset_id → human family label (e.g. "Personas (decisores)") */
  family: Record<string, string>;
  /** ISO3 → country name (e.g. BRA → "Brasil") */
  country: Record<string, string>;
  /** parameter slug → label (e.g. seguridad → "Seguridad") */
  parameter: Record<string, string>;
}

export interface ContextDoc {
  dataset_id?: string;
  country?: string;
  parameter?: string;
}

/** The "Familia · País · Pilar" context line for a record, from its metadata.
 *  Empty when nothing resolves. Unknown ids fall back to the raw value rather
 *  than vanish (a country we can't name is still better context than none). */
export function contextPrefix(doc: ContextDoc, maps: ContextMaps): string {
  const parts = [
    doc.dataset_id ? maps.family[doc.dataset_id] : undefined,
    doc.country ? maps.country[doc.country.toUpperCase()] ?? doc.country : undefined,
    doc.parameter ? maps.parameter[doc.parameter] ?? doc.parameter : undefined,
  ].filter((x): x is string => !!x && x.length > 0);
  // de-dupe (family label sometimes already names the pillar) while keeping order
  return [...new Set(parts)].join(" · ");
}

/** Prepend the context line to the text that will be embedded. Short prefix vs a
 *  ~900–1200 char body → negligible dilution, real disambiguation. */
export function contextualize(text: string, doc: ContextDoc, maps: ContextMaps): string {
  const p = contextPrefix(doc, maps);
  return p ? `${p}\n${text}` : text;
}

/* ── Shared metadata extraction ───────────────────────────────────────────
 * Used by BOTH the bake-time semantic index (build-search-index.ts) and the
 * runtime lexical/BM25 arm (tools-generic.keywordSearch) so a record's
 * "País · Pilar" context is derived identically on both retrieval paths. */

/** ISO3 for a raw record, probing the field names datasets actually use. */
export function entryIso(e: Record<string, unknown>): string | undefined {
  const geo = (e.geography ?? {}) as Record<string, unknown>;
  const v = e.iso3 ?? e.country ?? e.geography_id ?? e.country_primary_iso3 ?? geo.iso3;
  return v ? String(v).toUpperCase() : undefined;
}

/** Parameter/pillar slug for a raw record. */
export function entryParam(e: Record<string, unknown>): string | undefined {
  // `pillar` is the regulation corpus's spelling of the same slug. Without it a
  // legal instrument's contextual prefix would carry no pillar, and a query
  // naming the topic could not recall a law whose title omits it.
  const v = e.parameter ?? e.parameter_primary ?? e.pillar;
  return v ? String(v) : undefined;
}

/** Build the context maps from the catalog rows + a dataset-family label map. */
export function buildContextMaps(
  geoRows: Array<Record<string, unknown>>,
  paramRows: Array<Record<string, unknown>>,
  families: Record<string, string>,
): ContextMaps {
  return {
    family: families,
    country: Object.fromEntries(
      geoRows.filter((g) => g.iso_code).map((g) => [String(g.iso_code).toUpperCase(), String(g.name_es ?? g.name_en ?? g.iso_code)]),
    ),
    parameter: Object.fromEntries(paramRows.filter((p) => p.slug).map((p) => [String(p.slug), String(p.name_es ?? p.slug)])),
  };
}
