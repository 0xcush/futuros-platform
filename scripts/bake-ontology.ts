/**
 * bake-ontology.ts — derive the typed entity graph (SOW Phase 0.3, closes G10).
 *
 * Futuros' strategic wedge over the walled terminals is the typed graph nobody
 * else has for LatAm: Country / Region / Pillar / Indicator / Source / Pilot /
 * Persona / Law as first-class objects joined by TYPED links. This script makes
 * the latent graph explicit — entirely by reading edges that ALREADY exist in
 * baked data. No synthesis: every edge is a field lookup, not an inference.
 *
 *   country  -[in_region]->   region
 *   indicator-[sourced_from]->source     (via inferSourceKey on citation_prefix)
 *   indicator-[measures]->    pillar      (registry pillars[])
 *   pilot    -[addresses]->    pillar      (parameter_primary + parameter_tags)
 *   pilot    -[deployed_in]-> country     (country_primary + alternates)
 *   persona  -[operates_in]-> country     (_index iso3)
 *   persona  -[influences]->  persona     (_graph edges, roster-internal)
 *   law      -[enacted_in]->  country     (regulation files)
 *   law      -[regulates]->   pillar      (regulation files)
 *
 * Output: public/data/ontology/graph.json   (instance graph, compact triples)
 *         public/data/ontology/manifest.json (type-level ontology + counts)
 * Run:    bun run scripts/bake-ontology.ts
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COUNTRIES } from "../src/data/geographies";
import { PARAMETERS } from "../src/data/parameters";
import { inferSourceKey, lookupSourceMeta, type SourceKey } from "../src/lib/source-registry";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, "public", "data");
const OUT_DIR = path.join(DATA, "ontology");

type EntityType = "country" | "region" | "pillar" | "indicator" | "source" | "pilot" | "persona" | "law";
type Rel = "in_region" | "sourced_from" | "measures" | "addresses" | "deployed_in" | "operates_in" | "influences" | "enacted_in" | "regulates";

interface Node { t: EntityType; l: string; iso?: string; slug?: string; sub?: string }
type Triple = [string, Rel, string];

const nodes = new Map<string, Node>();
const edges: Triple[] = [];
const seenEdge = new Set<string>();

const addNode = (id: string, n: Node) => { if (!nodes.has(id)) nodes.set(id, n); };
const addEdge = (from: string, rel: Rel, to: string) => {
  if (!nodes.has(from) || !nodes.has(to)) return; // only edges between real nodes
  const k = `${from}|${rel}|${to}`;
  if (seenEdge.has(k)) return;
  seenEdge.add(k);
  edges.push([from, rel, to]);
};

const C = (iso: string) => `c:${iso}`;
const R = (slug: string) => `r:${slug}`;
const P = (slug: string) => `p:${slug}`;
const I = (id: string) => `i:${id}`;
const S = (key: string) => `s:${key}`;
const PL = (slug: string) => `pl:${slug}`;
const PE = (id: string) => `pe:${id}`;
const L = (id: string) => `l:${id}`;

async function readJson<T>(p: string): Promise<T> { return JSON.parse(await fs.readFile(p, "utf8")) as T; }

async function main() {
  // ── Countries + regions ──
  const validIso = new Set<string>();
  for (const c of COUNTRIES) {
    validIso.add(c.iso3);
    addNode(R(c.region), { t: "region", l: c.region, slug: c.region });
    addNode(C(c.iso3), { t: "country", l: c.name, iso: c.iso3 });
  }
  for (const c of COUNTRIES) addEdge(C(c.iso3), "in_region", R(c.region));

  // ── Pillars ──
  const validPillar = new Set<string>();
  for (const p of PARAMETERS) { validPillar.add(p.slug); addNode(P(p.slug), { t: "pillar", l: p.name, slug: p.slug }); }

  // ── Indicators → source, pillar ──
  const reg = await readJson<{ metrics: { id: string; label: string; unit: string; pillars: string[]; citation_prefix: string }[] }>(
    path.join(DATA, "metrics", "registry.json"),
  );
  const usedSources = new Set<SourceKey>();
  for (const m of reg.metrics) {
    addNode(I(m.id), { t: "indicator", l: m.label, sub: m.unit });
    const key = inferSourceKey(m.citation_prefix);
    if (key && key !== "UNKNOWN") {
      const meta = lookupSourceMeta(key);
      if (meta) { addNode(S(key), { t: "source", l: meta.full, sub: meta.acronym }); usedSources.add(key); addEdge(I(m.id), "sourced_from", S(key)); }
    }
    for (const pil of m.pillars ?? []) if (validPillar.has(pil)) addEdge(I(m.id), "measures", P(pil));
  }

  // ── Pilots → pillar, country ──
  let pilotCount = 0;
  const pilotsDir = path.join(DATA, "pilots");
  for (const f of (await fs.readdir(pilotsDir)).filter((x) => x.endsWith(".json") && !x.startsWith("_"))) {
    const pl = await readJson<any>(path.join(pilotsDir, f));
    if (!pl?.slug) continue;
    pilotCount++;
    addNode(PL(pl.slug), { t: "pilot", l: pl.name_es ?? pl.name_en ?? pl.slug });
    const pillars = new Set<string>([pl.parameter_primary, ...(pl.parameter_tags ?? [])].filter(Boolean));
    for (const pil of pillars) if (validPillar.has(pil)) addEdge(PL(pl.slug), "addresses", P(pil));
    const countries = new Set<string>([pl.country_primary_iso3, ...(pl.country_alternates_iso3 ?? [])].filter(Boolean));
    for (const iso of countries) if (validIso.has(iso)) addEdge(PL(pl.slug), "deployed_in", C(iso));
  }

  // ── Personas → country, persona ──
  const pIndexFile = await readJson<{ entries: { id: string; name: string; iso3?: string; role?: string }[] }>(path.join(DATA, "personas", "_index.json"));
  const personaIds = new Set<string>();
  for (const pe of pIndexFile.entries ?? []) {
    if (!pe.id) continue;
    personaIds.add(pe.id);
    addNode(PE(pe.id), { t: "persona", l: pe.name, sub: pe.role, iso: pe.iso3 });
    if (pe.iso3 && validIso.has(pe.iso3)) addEdge(PE(pe.id), "operates_in", C(pe.iso3));
  }
  try {
    const g = await readJson<{ edges: { source: string; target: string; external?: boolean }[] }>(path.join(DATA, "personas", "_graph.json"));
    for (const e of g.edges ?? []) {
      if (e.external) continue; // skip edges to off-roster (ext:) entities
      if (personaIds.has(e.source) && personaIds.has(e.target)) addEdge(PE(e.source), "influences", PE(e.target));
    }
  } catch { /* graph optional */ }

  // ── Laws → country, pillar ──
  let lawCount = 0;
  const regDir = path.join(DATA, "regulation");
  for (const f of (await fs.readdir(regDir)).filter((x) => x.endsWith(".json") && !x.startsWith("_"))) {
    const file = await readJson<any>(path.join(regDir, f));
    const iso = file.iso3, pil = file.pillar;
    for (const inst of file.instruments ?? []) {
      if (!inst?.id) continue;
      lawCount++;
      addNode(L(inst.id), { t: "law", l: inst.title ?? inst.id, sub: inst.status });
      if (iso && validIso.has(iso)) addEdge(L(inst.id), "enacted_in", C(iso));
      if (pil && validPillar.has(pil)) addEdge(L(inst.id), "regulates", P(pil));
    }
  }

  // ── Counts per type & per relation ──
  const typeCount: Record<string, number> = {};
  for (const n of nodes.values()) typeCount[n.t] = (typeCount[n.t] ?? 0) + 1;
  const relCount: Record<string, number> = {};
  for (const [, r] of edges) relCount[r] = (relCount[r] ?? 0) + 1;

  const generated_at = process.env.FUTUROS_NOW ?? new Date().toISOString();

  const manifest = {
    generated_at,
    note: "Typed entity ontology derived from baked data. Every edge is a field lookup, never an inference. Persona→persona is roster-internal (off-roster ext: edges excluded).",
    entity_types: ([
      ["country", "País", "Country", "País"],
      ["region", "Región", "Region", "Região"],
      ["pillar", "Pilar", "Pillar", "Pilar"],
      ["indicator", "Indicador", "Indicator", "Indicador"],
      ["source", "Fuente", "Source", "Fonte"],
      ["pilot", "Piloto", "Pilot", "Piloto"],
      ["persona", "Actor", "Actor", "Ator"],
      ["law", "Instrumento legal", "Legal instrument", "Instrumento legal"],
    ] as const).map(([t, es, en, pt]) => ({ type: t, label: { es, en, pt }, count: typeCount[t] ?? 0 })),
    edge_types: ([
      ["in_region", "country", "region", "está en la región"],
      ["sourced_from", "indicator", "source", "se obtiene de"],
      ["measures", "indicator", "pillar", "mide"],
      ["addresses", "pilot", "pillar", "aborda"],
      ["deployed_in", "pilot", "country", "se despliega en"],
      ["operates_in", "persona", "country", "opera en"],
      ["influences", "persona", "persona", "influye en"],
      ["enacted_in", "law", "country", "promulgado en"],
      ["regulates", "law", "pillar", "regula"],
    ] as const).map(([rel, from, to, es]) => ({ rel, from, to, label_es: es, count: relCount[rel] ?? 0 })),
  };

  const graph = {
    generated_at,
    node_count: nodes.size,
    edge_count: edges.length,
    nodes: Object.fromEntries(nodes),
    edges,
  };

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(path.join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));
  await fs.writeFile(path.join(OUT_DIR, "graph.json"), JSON.stringify(graph));

  console.log(`ontology: ${nodes.size} nodes, ${edges.length} edges`);
  console.log("  types:", typeCount);
  console.log("  rels :", relCount);
  console.log(`  pilots=${pilotCount} laws=${lawCount} sources=${usedSources.size}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
