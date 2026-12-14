/**
 * Frontier-technology adapters — the wiring point.
 *
 * Eight lanes (ai-compute, semiconductors, nuclear, biotech, quantum, space,
 * patents, research-energy) each export an `Adapter[]`. This module concatenates
 * them into `FRONTIER_ADAPTERS`, which `scripts/sources/adapters.ts` spreads into
 * `ALL_ADAPTERS` so `scripts/ingest-multisource.ts` picks them up.
 *
 * It also carries the wave's two load-bearing gates, applied at RUN time so they
 * cannot be forgotten by a future lane:
 *
 *   1. THE LICENCE GATE (spec §4, schema.ts `validateRegistry`). Every emitted
 *      indicator's `source_key` is resolved against `state/frontier-sources.json`.
 *      A record with `license.redistribute === false` may only ever become a
 *      citation reference — its values must never reach parameter-cache. If an
 *      adapter emits one, this module THROWS. It does not filter silently: a
 *      quiet drop is how a cite-only value gets baked the next time someone
 *      refactors the filter away.
 *
 *   2. THE PILLAR GATE. A `pillars` entry that is not a real parameter-cache
 *      slug matches no cell, so the indicator is written nowhere and the ingest
 *      still reports success. Five of the eight lanes shipped `"innovacion"`
 *      (the slug is `"innovacion-soberania-tecnologica"`); 28 indicators would
 *      have vanished into a healthy-looking run. Now it is an error.
 *
 * Cite-only frontier sources are NOT adapters anywhere in this tree. They live
 * as probe/reference exports in their lane modules (`PATENTS_CITE_ONLY_SOURCES`,
 * `SEMICONDUCTORS_CITE_ONLY`, `runSpaceCiteOnlyFacts`, the quantum `probe*`
 * functions) and are deliberately excluded from every `*_ADAPTERS` array.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Adapter, IndicatorData } from "../lib";

import { AI_COMPUTE_ADAPTERS, AI_COMPUTE_LABELS_PT } from "./ai-compute";
import { BIOTECH_ADAPTERS, BIOTECH_LABELS_PT } from "./biotech";
import { NUCLEAR_ADAPTERS, NUCLEAR_LABELS_PT } from "./nuclear";
import { PATENTS_ADAPTERS, PATENTS_LABELS_PT } from "./patents";
import { QUANTUM_ADAPTERS, QUANTUM_LABELS_PT } from "./quantum";
import { RESEARCH_ENERGY_ADAPTERS, RESEARCH_ENERGY_LABELS_PT } from "./research-energy";
import { SEMICONDUCTORS_ADAPTERS, SEMICONDUCTORS_LABELS_PT } from "./semiconductors";
import { SPACE_ADAPTERS, SPACE_LABELS_PT } from "./space";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");

// ─── Gate 1: the licence gate ────────────────────────────────────────────────

interface FrontierLicenceRecord {
  key: string;
  license: { kind: string; redistribute: boolean };
  engine: string;
  status: string;
}

/**
 * Five frontier records reuse a SourceKey that already existed in
 * `src/lib/source-registry.ts` rather than minting a duplicate for the same
 * publisher product (see state/FRONTIER_CITATION_PREFIXES.md, "Keys reused").
 * The licence that governs the values is the frontier record's, so the gate
 * has to resolve the alias before it can judge.
 */
const SOURCE_KEY_ALIASES: Record<string, string> = {
  GITHUB: "GITHUB_INNOVATION_GRAPH",
  USGS: "USGS_MCS_SEMI_MINERALS",
  TELEGEO: "TELEGEOGRAPHY_SCM",
  RIPESTAT: "RIPESTAT_COUNTRY_RESOURCES",
};

let LICENCE_INDEX: Map<string, FrontierLicenceRecord> | null = null;

function licenceIndex(): Map<string, FrontierLicenceRecord> {
  if (LICENCE_INDEX) return LICENCE_INDEX;
  const p = path.join(REPO_ROOT, "state", "frontier-sources.json");
  const records: FrontierLicenceRecord[] = JSON.parse(fs.readFileSync(p, "utf8"));
  LICENCE_INDEX = new Map(records.map((r) => [r.key, r]));
  return LICENCE_INDEX;
}

/** `true` when this source key may have its VALUES baked into parameter-cache. */
export function isBakeable(sourceKey: string): boolean {
  const key = SOURCE_KEY_ALIASES[sourceKey] ?? sourceKey;
  const rec = licenceIndex().get(key);
  // A key with no frontier record is a pre-existing platform source already
  // governed by its own registry entry (e.g. GITHUB). Only frontier records
  // carry the redistribute flag this gate reads.
  if (!rec) return true;
  return rec.license.redistribute !== false;
}

// ─── Gate 2: the pillar gate ─────────────────────────────────────────────────

/** The ten real parameter-cache slugs. A pillar outside this set writes nowhere. */
export const PARAMETER_SLUGS = new Set([
  "cohesion-social-inclusion",
  "educacion",
  "gobernanza-democratica",
  "infraestructura",
  "innovacion-soberania-tecnologica",
  "justicia-estado-derecho",
  "medio-ambiente-clima",
  "salud",
  "seguridad",
  "trabajo-economia",
]);

// ─── Wrapping ────────────────────────────────────────────────────────────────

/**
 * Every frontier adapter's name is namespaced so a targeted re-ingest is one
 * unambiguous term: `bun run scripts/ingest-multisource.ts --only=frontier`.
 * `--only` matches on a NAME SUBSTRING, so without a shared token the safe
 * incremental run would need a comma list of 39 adapter names and a typo would
 * silently ingest a subset. No adapter outside this directory carries the token.
 */
const NS = "frontier · ";

function gated(adapter: Adapter): Adapter {
  return {
    name: adapter.name.startsWith(NS) ? adapter.name : NS + adapter.name,
    run: async (): Promise<IndicatorData[]> => {
      const data = await adapter.run();
      // A country whose series is empty was never in a payload; an adapter that
      // hands back an empty map has produced nothing and should say so rather
      // than count as a green run.
      if (!data.length) {
        console.warn(`  [frontier] ${adapter.name}: 0 indicators — nothing published`);
      }
      for (const d of data) {
        const { id, source_key, pillars, citation_prefix } = d.spec;

        if (!isBakeable(source_key)) {
          throw new Error(
            `LICENCE GATE: adapter "${adapter.name}" emitted indicator "${id}" from ` +
              `cite-only source ${source_key} (redistribute:false). Cite-only sources may ` +
              `only ever be a citation reference — move this to the lane's cite-only export.`,
          );
        }

        const bad = (pillars ?? []).filter((p) => !PARAMETER_SLUGS.has(p));
        if (bad.length) {
          throw new Error(
            `PILLAR GATE: adapter "${adapter.name}" indicator "${id}" declares pillar(s) ` +
              `${bad.map((b) => `"${b}"`).join(", ")} that are not parameter-cache slugs — ` +
              `the indicator would be written to zero cells and the run would still look green.`,
          );
        }

        if (!citation_prefix || !/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(citation_prefix)) {
          throw new Error(
            `CITATION GATE: adapter "${adapter.name}" indicator "${id}" has an unusable ` +
              `citation_prefix ${JSON.stringify(citation_prefix)}.`,
          );
        }
      }
      return data;
    },
  };
}

/** Every frontier adapter, licence- and pillar-gated. Spread into ALL_ADAPTERS. */
export const FRONTIER_ADAPTERS: Adapter[] = [
  ...AI_COMPUTE_ADAPTERS,
  ...SEMICONDUCTORS_ADAPTERS,
  ...NUCLEAR_ADAPTERS,
  ...BIOTECH_ADAPTERS,
  ...QUANTUM_ADAPTERS,
  ...SPACE_ADAPTERS,
  ...PATENTS_ADAPTERS,
  ...RESEARCH_ENERGY_ADAPTERS,
].map(gated);

/**
 * Portuguese labels for every frontier indicator, keyed by indicator id.
 * `IndicatorSpec` carries only `label_es` + `label_en`; the platform's PT layer
 * reads `scripts/metrics-i18n.json`, which is merged from this map.
 */
export const FRONTIER_LABELS_PT: Record<string, string> = {
  ...AI_COMPUTE_LABELS_PT,
  ...SEMICONDUCTORS_LABELS_PT,
  ...NUCLEAR_LABELS_PT,
  ...BIOTECH_LABELS_PT,
  ...QUANTUM_LABELS_PT,
  ...SPACE_LABELS_PT,
  ...PATENTS_LABELS_PT,
  ...RESEARCH_ENERGY_LABELS_PT,
};

export {
  AI_COMPUTE_ADAPTERS,
  SEMICONDUCTORS_ADAPTERS,
  NUCLEAR_ADAPTERS,
  BIOTECH_ADAPTERS,
  QUANTUM_ADAPTERS,
  SPACE_ADAPTERS,
  PATENTS_ADAPTERS,
  RESEARCH_ENERGY_ADAPTERS,
};
