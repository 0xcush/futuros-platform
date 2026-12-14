/**
 * Build `public/data/personas/_graph.json` — nodes + influence edges
 * across the rolodex. Read all individual persona JSONs once; emit a
 * single graph file the influence-graph view can hydrate cheaply.
 *
 * Idempotent. Run as `bun run scripts/bake-personas-graph.ts`.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PERSONAS_DIR = path.join(ROOT, "public", "data", "personas");

interface Edge {
  source: string; // persona id
  target: string; // persona id (if known) or "ext:<slug-of-name>"
  relation: string;
  external: boolean;
}

interface Node {
  id: string;
  name: string;
  iso3?: string;
  multilateral?: boolean;
  layer?: 1 | 2 | 3;
  role?: string;
  agency?: string;
  external: boolean;
  in_degree: number;
  out_degree: number;
}

function slugify(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function bakePersonasGraph() {
  // Underscore-prefixed files are derived (_index, _graph, _aliases) — never
  // profiles. Filtering by an explicit deny-list let `_aliases.json` through as
  // a phantom node the first time one was added.
  const files = (await fs.readdir(PERSONAS_DIR))
    .filter((f) => f.endsWith(".json") && !f.startsWith("_"));

  const nodes = new Map<string, Node>();
  const edges: Edge[] = [];

  for (const f of files) {
    const profile = JSON.parse(await fs.readFile(path.join(PERSONAS_DIR, f), "utf8"));
    const id = profile.id as string;
    if (!nodes.has(id)) {
      nodes.set(id, {
        id,
        name: profile.name,
        iso3: profile.iso3,
        multilateral: profile.multilateral,
        layer: profile.layer,
        role: profile.role,
        agency: profile.agency,
        external: false,
        in_degree: 0,
        out_degree: 0,
      });
    } else {
      const n = nodes.get(id)!;
      Object.assign(n, {
        name: profile.name,
        iso3: profile.iso3,
        multilateral: profile.multilateral,
        layer: profile.layer,
        role: profile.role,
        agency: profile.agency,
        external: false,
      });
    }

    for (const edge of (profile.influence ?? []) as { to_slug?: string; to_name: string; to_role?: string; relation: string }[]) {
      const targetId = edge.to_slug ?? `ext:${slugify(edge.to_name)}`;
      if (!nodes.has(targetId)) {
        nodes.set(targetId, {
          id: targetId,
          name: edge.to_name,
          role: edge.to_role,
          external: !edge.to_slug,
          in_degree: 0,
          out_degree: 0,
        });
      }
      edges.push({
        source: id,
        target: targetId,
        relation: edge.relation,
        external: !edge.to_slug,
      });
    }
  }

  for (const e of edges) {
    const s = nodes.get(e.source);
    const t = nodes.get(e.target);
    if (s) s.out_degree++;
    if (t) t.in_degree++;
  }

  const out = {
    generated_at: new Date().toISOString(),
    node_count: nodes.size,
    edge_count: edges.length,
    nodes: Array.from(nodes.values()),
    edges,
  };

  await fs.writeFile(path.join(PERSONAS_DIR, "_graph.json"), JSON.stringify(out, null, 2));
  console.log(`[bake-personas-graph] wrote ${nodes.size} nodes, ${edges.length} edges`);
  return { nodes: nodes.size, edges: edges.length };
}

if (import.meta.main) {
  bakePersonasGraph().catch((e) => {
    console.error("[bake-personas-graph] failed:", e);
    process.exit(1);
  });
}
