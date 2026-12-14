/**
 * Guards for the frontier gap-sources module:
 *  1. no SourceMeta key collides with SOURCE_REGISTRY or non-frontier GAP registries;
 *  2. every citation id matched by a GAP_FRONTIER_PREFIX_RULES prefix is a
 *     frontier citation (baked into frontier-indicators or minted by a frontier
 *     adapter citation_prefix) — so gbif-/anvisa- style over-capture cannot
 *     silently re-attribute non-frontier rows.
 */
import { test, expect } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SOURCE_REGISTRY } from "../source-registry";
import { GAP_SOURCE_REGISTRY, GAP_PREFIX_RULES } from "../gap-sources";
import {
  GAP_FRONTIER_SOURCE_REGISTRY,
  GAP_FRONTIER_PREFIX_RULES,
} from "./index";
import { GAP_E_SOURCE_REGISTRY } from "../gap-sources-e";
import { GAP_F_SOURCE_REGISTRY } from "../gap-sources-f";
import { GAP_G_SOURCE_REGISTRY } from "../gap-sources-g";
import { GAP_H_SOURCE_REGISTRY } from "../gap-sources-h";

const ROOT = join(import.meta.dir, "../../..");

function frontierCitationIds(): Set<string> {
  const ids = new Set<string>();
  const dir = join(ROOT, "public/data/frontier-indicators");
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".json") || f.startsWith("_")) continue;
    const doc = JSON.parse(readFileSync(join(dir, f), "utf8")) as {
      indicators?: Array<{ citation_id?: string }>;
    };
    for (const row of doc.indicators ?? []) {
      if (row.citation_id) ids.add(row.citation_id);
    }
  }
  // Adapter-minted prefixes (even when a country has no-source / no row yet).
  const frontierDir = join(ROOT, "scripts/sources/frontier");
  const prefixRe = /citation_prefix:\s*"([a-z0-9-]+)"/g;
  for (const f of readdirSync(frontierDir)) {
    if (!f.endsWith(".ts")) continue;
    const text = readFileSync(join(frontierDir, f), "utf8");
    let m: RegExpExecArray | null;
    while ((m = prefixRe.exec(text))) ids.add(`${m[1]}__prefix__`);
  }
  return ids;
}

function isFrontierCitation(id: string, frontier: Set<string>): boolean {
  if (frontier.has(id)) return true;
  for (const token of frontier) {
    if (!token.endsWith("__prefix__")) continue;
    const prefix = token.slice(0, -"__prefix__".length);
    if (id.startsWith(prefix + "-")) return true;
  }
  return false;
}

test("no frontier SourceMeta key collides with SOURCE_REGISTRY or non-frontier GAP registries", () => {
  const frontierKeys = new Set(Object.keys(GAP_FRONTIER_SOURCE_REGISTRY));
  // The first batch lives inline in gap-sources.ts; recover it as GAP keys minus the later registries
  // and minus frontier.
  const laterWaves = new Set([
    ...Object.keys(GAP_E_SOURCE_REGISTRY),
    ...Object.keys(GAP_F_SOURCE_REGISTRY),
    ...Object.keys(GAP_G_SOURCE_REGISTRY),
    ...Object.keys(GAP_H_SOURCE_REGISTRY),
    ...Object.keys(GAP_FRONTIER_SOURCE_REGISTRY),
  ]);
  const waveDKeys = Object.keys(GAP_SOURCE_REGISTRY).filter((k) => !laterWaves.has(k));
  const prior = new Set<string>([
    ...Object.keys(SOURCE_REGISTRY),
    ...waveDKeys,
    ...Object.keys(GAP_E_SOURCE_REGISTRY),
    ...Object.keys(GAP_F_SOURCE_REGISTRY),
    ...Object.keys(GAP_G_SOURCE_REGISTRY),
    ...Object.keys(GAP_H_SOURCE_REGISTRY),
  ]);
  const collisions = [...frontierKeys].filter((k) => prior.has(k)).sort();
  expect(collisions).toEqual([]);
  expect(frontierKeys.has("RICYT")).toBe(false);
  expect(GAP_F_SOURCE_REGISTRY.RICYT).toBeDefined();
  expect(GAP_FRONTIER_SOURCE_REGISTRY.RICYT).toBeUndefined();
});

test("GAP_FRONTIER_PREFIX_RULES only capture frontier citation ids", () => {
  const frontier = frontierCitationIds();
  const citations = JSON.parse(
    readFileSync(join(ROOT, "public/data/citations.json"), "utf8"),
  ) as Array<{ id?: string }>;
  const rules = [...GAP_FRONTIER_PREFIX_RULES].sort((a, b) => b[0].length - a[0].length);
  const offenders: string[] = [];
  for (const c of citations) {
    const id = c.id;
    if (!id) continue;
    const hit = rules.find(([p]) => id.startsWith(p));
    if (!hit) continue;
    if (!isFrontierCitation(id, frontier)) offenders.push(`${id} → ${hit[1]} via ${hit[0]}`);
  }
  expect(offenders).toEqual([]);
});

test("frontier prefixes do not steal main's gbif-pub / anvisa-reliance ids", () => {
  const rules = GAP_FRONTIER_PREFIX_RULES;
  expect(rules.some(([p]) => p === "gbif-")).toBe(false);
  expect(rules.some(([p]) => p === "anvisa-")).toBe(false);
  expect(rules.some(([p]) => p === "ricyt-")).toBe(false);
  const gbifPub = "gbif-pub-bra-2024";
  const anvisaRel = "anvisa-reliance-bra-2024";
  const hit = (id: string) => rules.find(([p]) => id.startsWith(p));
  expect(hit(gbifPub)).toBeUndefined();
  expect(hit(anvisaRel)).toBeUndefined();
  const global = GAP_PREFIX_RULES.find(([p]) => gbifPub.startsWith(p));
  if (global) expect(global[1]).not.toBe("GBIF_OCCURRENCE");
});
