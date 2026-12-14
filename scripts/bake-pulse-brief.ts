/**
 * Weekly regional brief per parameter — structured leader / laggard / mover /
 * position data per parameter (consumed by NovedadesBlock on the country view).
 *
 * Reads each parameter's LATAM cell (parameter-cache/<param>__LATAM.json) +
 * the per-country cells, identifies leaders/laggards and recent deltas, and
 * emits a dated, cited record. Output:
 *   public/data/pulse/brief/<param>.json
 *   public/data/pulse/brief/_index.json
 *
 * No LLM call — deterministic. Citations flow from the leader/laggard/mover
 * parameter-cache cells through to citations.json. (Prose `summary_*` fields
 * were removed: nothing rendered them and they read as boilerplate.)
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CACHE_DIR = path.join(ROOT, "public", "data", "parameter-cache");
const BRIEF_DIR = path.join(ROOT, "public", "data", "pulse", "brief");

const PARAMS = [
  { slug: "salud", label_es: "Salud", label_en: "Health", label_pt: "Saúde" },
  { slug: "educacion", label_es: "Educación", label_en: "Education", label_pt: "Educação" },
  { slug: "trabajo-economia", label_es: "Trabajo y Economía", label_en: "Work & Economy", label_pt: "Trabalho e Economia" },
  { slug: "seguridad", label_es: "Seguridad", label_en: "Security", label_pt: "Segurança" },
  { slug: "justicia-estado-derecho", label_es: "Justicia y Estado de Derecho", label_en: "Justice & Rule of Law", label_pt: "Justiça e Estado de Direito" },
  { slug: "medio-ambiente-clima", label_es: "Medio Ambiente y Clima", label_en: "Environment & Climate", label_pt: "Meio Ambiente e Clima" },
  { slug: "infraestructura", label_es: "Infraestructura", label_en: "Infrastructure", label_pt: "Infraestrutura" },
  { slug: "innovacion-soberania-tecnologica", label_es: "Innovación y Soberanía Tecnológica", label_en: "Innovation & Tech Sovereignty", label_pt: "Inovação e Soberania Tecnológica" },
  { slug: "cohesion-social-inclusion", label_es: "Cohesión Social e Inclusión", label_en: "Social Cohesion & Inclusion", label_pt: "Coesão Social e Inclusão" },
  { slug: "gobernanza-democratica", label_es: "Gobernanza Democrática", label_en: "Democratic Governance", label_pt: "Governança Democrática" },
];

const COUNTRY_NAME_ES: Record<string, string> = {
  ARG: "Argentina", BOL: "Bolivia", BRA: "Brasil", CHL: "Chile", COL: "Colombia",
  CRI: "Costa Rica", CUB: "Cuba", DOM: "República Dominicana", ECU: "Ecuador",
  SLV: "El Salvador", GTM: "Guatemala", GUY: "Guyana", HTI: "Haití", HND: "Honduras",
  JAM: "Jamaica", MEX: "México", NIC: "Nicaragua", PAN: "Panamá", PRY: "Paraguay",
  PER: "Perú", SUR: "Surinam", TTO: "Trinidad y Tobago", URY: "Uruguay", VEN: "Venezuela",
  BLZ: "Belice",
};

interface IndicatorCell {
  value: number | null;
  delta_pct: number | null;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  citation_id: string;
  label: string;
}

interface Envelope {
  parameter_slug: string;
  geography_iso: string;
  payload: {
    parameter_label: string;
    geography_label: string;
    indicators: IndicatorCell[];
    comparison?: { geography_id: string; value: number | null; citation_id: string; label: string }[];
  };
}

async function main() {
  await fs.mkdir(BRIEF_DIR, { recursive: true });
  const generated_at = new Date().toISOString();
  const isoDate = generated_at.slice(0, 10);
  const idx: { param: string; citations: number; generated_at: string }[] = [];

  for (const p of PARAMS) {
    const latamPath = path.join(CACHE_DIR, `${p.slug}__LATAM.json`);
    const latamEnv: Envelope = JSON.parse(await fs.readFile(latamPath, "utf8"));
    const primary = latamEnv.payload.indicators[0];

    // Collect per-country leader / laggard for the primary indicator.
    const perCountry: { iso: string; value: number; cite: string; delta: number | null }[] = [];
    for (const iso of Object.keys(COUNTRY_NAME_ES)) {
      try {
        const env: Envelope = JSON.parse(await fs.readFile(path.join(CACHE_DIR, `${p.slug}__${iso}.json`), "utf8"));
        const ind = env.payload.indicators[0];
        if (ind?.value != null) perCountry.push({ iso, value: ind.value, cite: ind.citation_id, delta: ind.delta_pct });
      } catch { /* skip */ }
    }
    const dir = primary?.good_direction ?? "up";
    const sortFn = (a: { value: number }, b: { value: number }) => dir === "down" ? a.value - b.value : b.value - a.value;
    perCountry.sort(sortFn);
    const leader = perCountry[0];
    const laggard = perCountry[perCountry.length - 1];

    // Movers — biggest absolute yoy delta this window.
    const movers = [...perCountry].filter((c) => c.delta != null).sort((a, b) => Math.abs(b.delta!) - Math.abs(a.delta!)).slice(0, 3);

    const unit = primary?.unit ?? "";

    const citations = Array.from(new Set([primary?.citation_id, leader?.cite, laggard?.cite, ...movers.map((m) => m.cite)].filter(Boolean) as string[]));

    const out = {
      parameter: p.slug,
      label_es: p.label_es,
      label_en: p.label_en,
      label_pt: p.label_pt,
      generated_at,
      iso_date: isoDate,
      regional_value: primary?.value ?? null,
      regional_unit: unit,
      regional_delta_pct: primary?.delta_pct ?? null,
      leader: leader ? { iso: leader.iso, name_es: COUNTRY_NAME_ES[leader.iso], value: leader.value, citation_id: leader.cite } : null,
      laggard: laggard ? { iso: laggard.iso, name_es: COUNTRY_NAME_ES[laggard.iso], value: laggard.value, citation_id: laggard.cite } : null,
      movers: movers.map((m) => ({ iso: m.iso, name_es: COUNTRY_NAME_ES[m.iso], delta_pct: m.delta, citation_id: m.cite })),
      positions: perCountry.map((c, i) => ({
        iso: c.iso,
        name_es: COUNTRY_NAME_ES[c.iso],
        rank: i + 1,
        total: perCountry.length,
        value: c.value,
        delta_pct: c.delta,
        citation_id: c.cite,
      })),
      good_direction: dir,
      citations,
    };
    await fs.writeFile(path.join(BRIEF_DIR, `${p.slug}.json`), JSON.stringify(out, null, 2));
    idx.push({ param: p.slug, citations: citations.length, generated_at });
  }

  await fs.writeFile(path.join(BRIEF_DIR, "_index.json"), JSON.stringify({ generated_at, parameters: PARAMS.length, briefs: idx }, null, 2));
  console.log(`[pulse:brief] wrote ${PARAMS.length} parameter briefs to public/data/pulse/brief/`);
  return { written: PARAMS.length };
}

if (import.meta.main) {
  main().catch((e) => { console.error("[pulse:brief] failed:", e); process.exit(1); });
}

export { main as bakePulseBrief };
