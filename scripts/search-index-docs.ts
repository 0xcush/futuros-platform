// search-index-docs.ts — enumerate every document the semantic search index is
// supposed to contain, without embedding any of them.
//
// This lives apart from build-search-index.ts for one reason: the bake runs its
// work at module top level, so anything importing that file would START a bake.
// The staleness checker needs the same answer to "what SHOULD be in the index?"
// without spending a single Voyage token, and a checker that re-implemented the
// walk would drift from the bake it guards — crying wolf in one direction and,
// worse, certifying a genuinely stale index in the other. One enumeration, two
// callers.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DATASETS } from "../server/chat/datasets.js";

const ROOT = new URL("..", import.meta.url).pathname;
const DATA = join(ROOT, "public", "data");

export interface Doc {
  id: string; // stable identity for resume/checkpoint
  dataset_id: string;
  ref: Record<string, string>;
  title: string;
  snippet: string;
  country?: string;
  parameter?: string;
  text: string;
}

const readJson = (rel: string): unknown => {
  try {
    return JSON.parse(readFileSync(join(DATA, rel), "utf8"));
  } catch {
    return null;
  }
};
const asArray = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
const clip = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);

function isoOf(e: Record<string, unknown>): string | undefined {
  const geo = (e.geography ?? {}) as Record<string, unknown>;
  const v = e.iso3 ?? e.country ?? e.geography_id ?? e.country_primary_iso3 ?? geo.iso3;
  return v ? String(v).toUpperCase() : undefined;
}
function paramOf(e: Record<string, unknown>): string | undefined {
  const v = e.parameter ?? e.parameter_primary;
  return v ? String(v) : undefined;
}

/** Every document the index should hold, in bake order. Pure apart from disk reads. */
export function collectDocs(): Doc[] {
  const docs: Doc[] = [];

  // (a) registry index-mode searchable datasets — fully generic, so a dataset
  // registered in datasets.ts becomes indexable with no edit here.
  for (const spec of DATASETS) {
    if (!spec.searchable || !spec.searchText || spec.addressing.mode !== "index") continue;
    const a = spec.addressing;
    const file = readJson(a.indexPath);
    if (!file) continue;
    const arr = a.arrayKey ? asArray((file as Record<string, unknown>)[a.arrayKey]) : asArray(file);
    for (const e of arr) {
      const text = clip(spec.searchText(e), 1200);
      if (!text) continue;
      const idPart = e.id ?? e.slug ?? e.iso3 ?? JSON.stringify(spec.searchRef ? spec.searchRef(e) : {});
      docs.push({
        id: `${spec.id}:${String(idPart)}`,
        dataset_id: spec.id,
        ref: spec.searchRef ? spec.searchRef(e) : {},
        title: clip(spec.searchTitle ? spec.searchTitle(e) : spec.id, 140),
        snippet: clip(spec.searchText(e), 160),
        country: isoOf(e),
        parameter: paramOf(e),
        text,
      });
    }
  }

  // (b) parameter-cache narratives — the richest free text in the corpus
  for (const f of readdirSync(join(DATA, "parameter-cache")).filter((x) => x.endsWith(".json"))) {
    const env = readJson(`parameter-cache/${f}`) as { status?: string; payload?: Record<string, unknown> } | null;
    const p = env?.payload;
    if (!env || env.status !== "ready" || !p) continue;
    const overview = String(p.overview_md_es ?? p.overview_md ?? "");
    if (!overview) continue;
    const slug = f.replace(/__.*$/, "");
    const iso = f.replace(/^.*__/, "").replace(/\.json$/, "");
    const label = `${p.geography_label ?? iso} · ${p.parameter_label ?? slug}`;
    docs.push({
      id: `parameter-data:${slug}__${iso}`,
      dataset_id: "parameter-data",
      ref: { dataset: "parameter-data", parameter: slug, country: iso },
      title: clip(label, 140),
      snippet: clip(overview, 160),
      country: iso.toUpperCase(),
      parameter: slug,
      text: clip(`${label}\n${overview}`, 900),
    });
  }

  // (c) signals — structured cited facts (cell-mode searchable)
  for (const f of readdirSync(join(DATA, "signals")).filter((x) => x.endsWith(".json") && x !== "_index.json")) {
    for (const s of asArray(readJson(`signals/${f}`))) {
      const claim = String(s.claim_es ?? s.claim_en ?? "");
      if (!claim) continue;
      docs.push({
        id: `signals:${String(s.id ?? `${s.parameter}-${s.geography_id}-${docs.length}`)}`,
        dataset_id: "signals",
        ref: { dataset: "signals", parameter: String(s.parameter ?? ""), country: String(s.geography_id ?? "") },
        title: clip(claim, 140),
        snippet: clip(claim, 160),
        country: s.geography_id ? String(s.geography_id).toUpperCase() : undefined,
        parameter: s.parameter ? String(s.parameter) : undefined,
        text: clip(`${claim} ${s.figure ?? ""}`, 600),
      });
    }
  }

  return docs;
}
