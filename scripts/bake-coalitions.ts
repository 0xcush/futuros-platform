#!/usr/bin/env bun
/**
 * bake-coalitions.ts — surface the upstream coalition-ranking intelligence.
 *
 * The Futuros agent system (parent repo) continuously scores which heads-of-state
 * coalitions are viable to anchor the regional initiative — readiness, pairwise
 * compatibility, a joint score, an execution sequence, IFI endorsements, and
 * blockers. That ranking lands in outputs/coalitions/latest.json but has never
 * been surfaced. This bake projects it into a static, persona-linked
 * dataset the /coaliciones route renders. It is ADDITIVE — it never touches the
 * persona/shadow files, so the existing persona contract cannot break.
 *
 * Honesty: a coalition member or endorser whose id does not resolve to a real
 * persona is DROPPED (logged), never invented. Source + computed_at are
 * carried through so the surface is traceable to the agent run that produced it.
 *
 * Source path (parent repo) is configurable:
 *   FUTUROS_COALITIONS=/abs/path/latest.json bun run bake:coalitions
 * Default: ../outputs/coalitions/latest.json (the parent repo beside this repo).
 *
 * Usage: bun run bake:coalitions
 */

import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const PERSONAS_DIR = join(ROOT, "public", "data", "personas");
const OUT = join(ROOT, "public", "data", "coalitions.json");
const SRC = process.env.FUTUROS_COALITIONS ?? join(ROOT, "..", "outputs", "coalitions", "latest.json");

interface RawResult {
  members: string[];
  member_names: string[];
  member_readiness: Record<string, number>;
  individual_score: number;
  compatibility_score: number;
  joint_score: number;
  eligible: boolean;
  blockers: string[];
  sequencing: string[];
  endorsements: Record<string, number>;
}

interface PersonaLite { id: string; name: string; iso3?: string; role?: string; agency?: string; title?: string }

function loadPersona(id: string): PersonaLite | null {
  const p = join(PERSONAS_DIR, `${id}.json`);
  if (!existsSync(p)) return null;
  try {
    const j = JSON.parse(readFileSync(p, "utf8"));
    return { id, name: j.name ?? id, iso3: j.iso3, role: j.role, agency: j.agency, title: j.title };
  } catch {
    return null;
  }
}

function main() {
  if (!existsSync(SRC)) {
    console.warn(`[bake:coalitions] source not found: ${SRC} — skipping (set FUTUROS_COALITIONS).`);
    return;
  }
  const raw = JSON.parse(readFileSync(SRC, "utf8")) as { computed_at: string; top_n?: number; results: RawResult[] };

  // Cache every persona lookup once.
  const personaCache = new Map<string, PersonaLite | null>();
  const persona = (id: string) => {
    if (!personaCache.has(id)) personaCache.set(id, loadPersona(id));
    return personaCache.get(id)!;
  };

  let droppedMembers = 0, droppedEndorsers = 0, droppedCoalitions = 0;

  const results = raw.results
    .map((r, rank) => {
      const members = r.members
        .map((id) => {
          const p = persona(id);
          if (!p) { droppedMembers++; return null; }
          return { id, name: p.name, iso3: p.iso3 ?? null, role: p.role ?? null, readiness: r.member_readiness?.[id] ?? null };
        })
        .filter(Boolean) as Array<{ id: string; name: string; iso3: string | null; role: string | null; readiness: number | null }>;

      // A coalition that loses a member to a missing persona is no longer the
      // ranked group — drop it rather than present a partial coalition.
      if (members.length !== r.members.length) { droppedCoalitions++; return null; }

      const endorsements = Object.entries(r.endorsements ?? {})
        .map(([id, weight]) => {
          const p = persona(id);
          if (!p) { droppedEndorsers++; return null; }
          return { id, name: p.name, org: p.agency ?? p.title ?? null, weight };
        })
        .filter(Boolean)
        .sort((a, b) => (b!.weight as number) - (a!.weight as number));

      const sequencing = r.sequencing.filter((id) => members.some((m) => m.id === id));

      return {
        rank: rank + 1,
        members,
        sequencing,
        endorsements,
        individual_score: r.individual_score,
        compatibility_score: r.compatibility_score,
        joint_score: r.joint_score,
        eligible: r.eligible,
        blockers: r.blockers ?? [],
      };
    })
    .filter(Boolean);

  const out = {
    generated_at: new Date().toISOString(),
    computed_at: raw.computed_at,
    source: "Futuros — sistema de agentes (rankings de coaliciones)",
    methodology:
      "Puntuación de coaliciones de jefes de Estado para anclar la iniciativa regional. joint_score combina la preparación individual de cada miembro (individual_score) con la compatibilidad de la alianza (compatibility_score). sequencing propone el orden de aproximación; endorsements son respaldos de IFIs ponderados (0–1); blockers marcan condiciones que invalidan la elegibilidad. Calculado por el sistema de agentes Futuros sobre los perfiles de actores; cada miembro y avalista enlaza a su ficha verificable.",
    count: results.length,
    results,
  };

  writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
  console.log(
    `[bake:coalitions] wrote ${results.length} coalitions → public/data/coalitions.json ` +
    `(computed ${raw.computed_at.slice(0, 10)}; dropped ${droppedCoalitions} coalitions / ` +
    `${droppedMembers} members / ${droppedEndorsers} endorsers with no persona).`,
  );
}

main();
