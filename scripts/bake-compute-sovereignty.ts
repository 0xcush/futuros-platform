/**
 * bake-compute-sovereignty.ts — Índice de Soberanía de Cómputo (ISC).
 *
 * The CLAUDE.md mandate is explicit: "Don't promise compute sovereignty without
 * a specific renewable + financing path." AI/frontier compute is, physically, a
 * question of clean power + connectivity + capital. This builds a TRANSPARENT,
 * FALSIFIABLE index of how ready each of the 25 countries is to HOST sovereign
 * compute, from indicators ALREADY cited in the platform's parameter-cache (no
 * new sources, no invented numbers). Mirrors the platform's composite-score
 * methodology: each input min-max normalised across the 25 LATAM peers (so the
 * index is RELATIVE to the region), combined with PUBLISHED weights.
 *
 *   Energía limpia   0.40  — renewable electricity share + electricity access
 *   Conectividad     0.30  — internet users + fixed broadband
 *   Financiamiento   0.20  — GDP per capita (log) + rule of law
 *   Escala eléctrica 0.10  — total generation (log)
 *
 * Per country it also names the BINDING CONSTRAINT — the lowest-scoring
 * component — because the actionable question isn't the score, it's the
 * bottleneck. Every raw input keeps its citation_id so each number traces back.
 *
 * Output: public/data/compute-sovereignty/_index.json
 * Usage:  bun run scripts/bake-compute-sovereignty.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PC_DIR = path.join(ROOT, "public", "data", "parameter-cache");
const OUT_DIR = path.join(ROOT, "public", "data", "compute-sovereignty");

const COUNTRY_ES: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belice", BOL: "Bolivia", BRA: "Brasil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "República Dominicana",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haití",
  JAM: "Jamaica", MEX: "México", NIC: "Nicaragua", PAN: "Panamá", PER: "Perú",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Surinam", TTO: "Trinidad y Tobago",
  URY: "Uruguay", VEN: "Venezuela",
};

function norm(s: string): string {
  return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
}
function sourcePrefix(cid: string): string { return (cid || "").split("-")[0].toLowerCase(); }

// Each input: the normalised label to match, a preferred source (when several
// sources report it, pin one for consistency), whether to log-scale, and a key.
interface InputSpec { key: string; label_es: string; nlabel: string; src?: string; log?: boolean; }
const INPUTS: InputSpec[] = [
  { key: "renew_elec", label_es: "Electricidad renovable (%)", nlabel: "electricidad de fuentes renovables", src: "owid" },
  { key: "elec_access", label_es: "Acceso a electricidad (%)", nlabel: "acceso a electricidad", src: "wb" },
  { key: "internet", label_es: "Usuarios de internet (%)", nlabel: "usuarios de internet", src: "wb" },
  { key: "broadband", label_es: "Banda ancha fija (/100)", nlabel: "banda ancha fija por 100", src: "wb" },
  { key: "gdp_pc", label_es: "PIB per cápita (USD)", nlabel: "pib per capita", src: "wb", log: true },
  { key: "rule_law", label_es: "Estado de derecho (z)", nlabel: "estado de derecho", src: "wb" },
  { key: "generation", label_es: "Generación eléctrica total (TWh)", nlabel: "generacion electrica total", src: "owid", log: true },
];

// Component structure: each component is a weighted blend of input keys.
const COMPONENTS: { key: string; label_es: string; weight: number; inputs: { key: string; w: number }[] }[] = [
  { key: "energia_limpia", label_es: "Energía limpia", weight: 0.40, inputs: [{ key: "renew_elec", w: 0.6 }, { key: "elec_access", w: 0.4 }] },
  { key: "conectividad", label_es: "Conectividad", weight: 0.30, inputs: [{ key: "internet", w: 0.6 }, { key: "broadband", w: 0.4 }] },
  { key: "financiamiento", label_es: "Financiamiento y clima de inversión", weight: 0.20, inputs: [{ key: "gdp_pc", w: 0.6 }, { key: "rule_law", w: 0.4 }] },
  { key: "escala", label_es: "Escala eléctrica", weight: 0.10, inputs: [{ key: "generation", w: 1.0 }] },
];

const r1 = (n: number) => Math.round(n * 10) / 10;

async function main() {
  let files: string[] = [];
  try { files = (await fs.readdir(PC_DIR)).filter((f) => f.endsWith(".json")); }
  catch { console.error("no parameter-cache"); process.exit(1); }

  // raw[iso][inputKey] = { value, citation_id }
  const raw: Record<string, Record<string, { value: number; citation_id: string }>> = {};
  for (const f of files) {
    let d: any;
    try { d = JSON.parse(await fs.readFile(path.join(PC_DIR, f), "utf8")); } catch { continue; }
    const p = d.payload ?? {};
    const iso = p.geography_id || d.geography_iso;
    if (!iso || typeof iso !== "string" || iso.length !== 3 || !(iso in COUNTRY_ES)) continue;
    for (const ind of p.indicators ?? []) {
      const nl = norm(ind.label);
      const sp = sourcePrefix(ind.citation_id);
      const v = Number(ind.value);
      if (!Number.isFinite(v)) continue;
      for (const spec of INPUTS) {
        if (nl !== spec.nlabel) continue;
        if (spec.src && sp !== spec.src) continue;
        (raw[iso] ??= {});
        // first match wins per (iso,input) — preferred source pinned above
        if (!raw[iso][spec.key]) raw[iso][spec.key] = { value: v, citation_id: String(ind.citation_id || "") };
      }
    }
  }

  const isos = Object.keys(COUNTRY_ES).filter((iso) => raw[iso]);

  // min-max normalise each input across countries (log-scale first where set)
  const xform = (spec: InputSpec, v: number) => (spec.log ? Math.log(Math.max(v, 1e-6)) : v);
  const ranges: Record<string, { min: number; max: number }> = {};
  for (const spec of INPUTS) {
    const vals = isos.map((iso) => raw[iso][spec.key]).filter(Boolean).map((r) => xform(spec, r.value));
    if (vals.length) ranges[spec.key] = { min: Math.min(...vals), max: Math.max(...vals) };
  }
  const norm100 = (spec: InputSpec, v: number) => {
    const r = ranges[spec.key]; if (!r || r.max === r.min) return 50;
    return ((xform(spec, v) - r.min) / (r.max - r.min)) * 100;
  };
  const specByKey = Object.fromEntries(INPUTS.map((s) => [s.key, s]));

  const rows: any[] = [];
  for (const iso of isos) {
    const inputsOut: any[] = [];
    const compScores: Record<string, number> = {};
    let isc = 0, wsum = 0;
    let usable = true;
    for (const comp of COMPONENTS) {
      let cs = 0, cw = 0;
      for (const ci of comp.inputs) {
        const rec = raw[iso][ci.key];
        if (!rec) continue;
        const n = norm100(specByKey[ci.key], rec.value);
        cs += n * ci.w; cw += ci.w;
        inputsOut.push({ key: ci.key, label_es: specByKey[ci.key].label_es, value: rec.value, normalized: r1(n), citation_id: rec.citation_id, component: comp.key });
      }
      if (cw === 0) { usable = false; continue; }
      const score = cs / cw; // re-weight if some inputs missing (honest, no imputation)
      compScores[comp.key] = r1(score);
      isc += score * comp.weight; wsum += comp.weight;
    }
    if (!usable || wsum < 0.5) continue; // need most components present
    const iscFinal = r1(isc / wsum);
    // binding constraint = lowest-scoring component
    const binding = COMPONENTS.map((c) => ({ key: c.key, label_es: c.label_es, score: compScores[c.key] }))
      .filter((c) => c.score != null).sort((a, b) => a.score - b.score)[0];
    rows.push({
      geography_iso: iso, country_name: COUNTRY_ES[iso],
      isc: iscFinal,
      components: COMPONENTS.map((c) => ({ key: c.key, label_es: c.label_es, weight: c.weight, score: compScores[c.key] ?? null })),
      binding_constraint: binding ? { key: binding.key, label_es: binding.label_es, score: binding.score } : null,
      inputs: inputsOut,
    });
  }
  rows.sort((a, b) => b.isc - a.isc);
  rows.forEach((r, i) => (r.rank = i + 1));

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(path.join(OUT_DIR, "_index.json"), JSON.stringify({
    generated_at: new Date().toISOString(),
    title_es: "Índice de Soberanía de Cómputo (ISC)",
    description_es: "Qué tan preparado está cada país para ALOJAR cómputo soberano (IA/frontera), medido por sus condiciones físicas y financieras. Índice RELATIVO entre los 25 países: cada insumo se normaliza min-max entre pares regionales y se combina con pesos publicados. No es un pronóstico; es un diagnóstico de condiciones, falsable y trazable a fuentes primarias.",
    methodology_es: "ISC = Σ peso_componente × puntaje_componente. Cada componente = mezcla ponderada de insumos normalizados (0–100, min-max entre los 25 países; PIB y generación en escala log). Si a un país le falta un insumo, el componente se recalcula con los disponibles (sin imputar). La 'restricción vinculante' es el componente con menor puntaje — el cuello de botella accionable. Pesos: energía limpia 40%, conectividad 30%, financiamiento 20%, escala 10%.",
    weights: COMPONENTS.map((c) => ({ key: c.key, label_es: c.label_es, weight: c.weight })),
    n_countries: rows.length,
    records: rows,
  }, null, 2) + "\n");

  console.log(`[isc] ${rows.length} countries scored`);
  console.log("[isc] ranking (top + bottom):");
  for (const r of [...rows.slice(0, 6), ...rows.slice(-4)]) {
    console.log(`  #${String(r.rank).padStart(2)} ${r.country_name.padEnd(18)} ISC ${r.isc}  · cuello: ${r.binding_constraint?.label_es} (${r.binding_constraint?.score})`);
  }
}

main().catch((e) => { console.error("[isc] fatal:", e); process.exit(1); });
