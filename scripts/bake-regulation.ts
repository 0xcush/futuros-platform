/**
 * bake-regulation.ts — Regulatory Observatory consolidation.
 *
 * Consolidates the REAL, already-on-platform legal data into the unified
 * regulation model (src/types/regulation.ts):
 *   - public/data/ai-governance/*.json  (per-country AI/digital regulation)
 *   - public/data/legislation/bills.json (tracked bills, all 10 pillars)
 *   - public/data/constitutional/*.json  (constitutional processes)
 *   - public/data/regulation-raw/*.json  (optional live-ingested CC-BY records)
 *
 * Output:
 *   - public/data/regulation/<pillar>__<ISO3>.json  (one RegulationCell per
 *     NON-EMPTY pillar×country — embedded on the parameter page)
 *   - public/data/regulation/_index.json            (the matrix: ALL 250
 *     pillar×country rows incl. status:"none" for honest coverage + registry)
 *
 * Honesty contract (CLAUDE.md): every instrument carries a real source `url` or
 * is flagged `synthetic:true`; coverage gaps render as framework_status:"none",
 * never fabricated.
 *
 * Usage: bun run scripts/bake-regulation.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  REGULATION_SOURCES,
  regulationSourceEntries,
} from "./sources/registry/regulation-sources";
import { validateRegistry } from "./sources/registry/schema";
import { PARAMETERS } from "../src/data/parameters";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, "public", "data");
const AI_GOV_DIR = path.join(DATA, "ai-governance");
const BILLS_FILE = path.join(DATA, "legislation", "bills.json");
const CONST_DIR = path.join(DATA, "constitutional");
const RAW_DIR = path.join(DATA, "regulation-raw");
const OUT_DIR = path.join(DATA, "regulation");

// ─── domain constants ────────────────────────────────────────────────────────
const COUNTRY_ES: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belice", BOL: "Bolivia", BRA: "Brasil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "República Dominicana",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haití",
  JAM: "Jamaica", MEX: "México", NIC: "Nicaragua", PAN: "Panamá", PER: "Perú",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Surinam", TTO: "Trinidad y Tobago",
  URY: "Uruguay", VEN: "Venezuela",
};
const ISO3 = Object.keys(COUNTRY_ES);

// Eje slugs + labels come from src/data/parameters.ts, the single label
// authority (audit T-1). This file used to keep its own copy, which is how the
// retired label "Economía" for `trabajo-economia` survived here after the app
// moved to "Trabajo y Economía": a re-bake would have written the retired label
// back into 250 cell files and the observatory index. Deriving them means a
// re-bake can no longer reintroduce a label the app has retired, and the order
// stays the canonical PARAMETER_SLUGS order.
const PILLAR_LABEL: Record<string, string> = Object.fromEntries(
  PARAMETERS.map((p) => [p.slug, p.name]),
);
const PILLARS: string[] = PARAMETERS.map((p) => p.slug);

const REG_STATUS_RANK: Record<string, number> = {
  "in-effect": 5, partial: 4, proposed: 3, draft: 2, repealed: 1, none: 0,
};
const STATUS_LABEL_ES: Record<string, string> = {
  "in-effect": "vigente", partial: "parcial", proposed: "propuesto",
  draft: "borrador", repealed: "derogado/archivado", none: "sin marco",
};

// ─── light local types (the real types live in src/types/regulation.ts) ──────
type Instr = {
  id: string; title: string; type: string; status: string; level: string;
  reference?: string; authority?: string; enacted?: string | null;
  summary?: string; source_key: string; source_name: string; url?: string;
  linked_bill_ref?: string; linked_personas?: string[]; tags?: string[];
  synthetic?: boolean;
};
type Authority = { name: string; role: string; url?: string; exists?: boolean; summary?: string };

// cells[pillar][iso3] = { instruments, authorities }
const cells: Record<string, Record<string, { instruments: Instr[]; authorities: Authority[] }>> = {};
for (const p of PILLARS) {
  cells[p] = {};
  for (const iso of ISO3) cells[p][iso] = { instruments: [], authorities: [] };
}

function pushInstrument(pillar: string, iso: string, instr: Instr) {
  if (!cells[pillar] || !cells[pillar][iso]) return; // ignore unknown pillar/iso
  cells[pillar][iso].instruments.push(instr);
}
function pushAuthority(pillar: string, iso: string, auth: Authority) {
  if (!cells[pillar] || !cells[pillar][iso]) return;
  const list = cells[pillar][iso].authorities;
  if (!list.some((a) => a.name === auth.name)) list.push(auth);
}

function yearOf(s?: string | null): number | null {
  if (!s) return null;
  const m = String(s).match(/\b(19|20)\d{2}\b/);
  return m ? Number(m[0]) : null;
}
function slugify(s: string): string {
  return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
}

// ─── 1. AI-governance → instruments ──────────────────────────────────────────
async function ingestAiGov() {
  let files: string[] = [];
  try { files = (await fs.readdir(AI_GOV_DIR)).filter((f) => f.endsWith(".json") && f !== "_index.json"); }
  catch { return; }
  for (const f of files) {
    let d: any;
    try { d = JSON.parse(await fs.readFile(path.join(AI_GOV_DIR, f), "utf8")); } catch { continue; }
    const iso = d.iso3;
    if (!iso || !(iso in COUNTRY_ES)) continue;
    const personas: string[] = Array.isArray(d.linked_personas) ? d.linked_personas : [];

    const add = (
      pillar: string, type: string, b: any, titleKey: string[], dateKey: string[],
    ) => {
      if (!b || b.status === "none" || b.status == null) return;
      const title = titleKey.map((k) => b[k]).find((v) => v) as string | undefined;
      if (!title) return;
      const enacted = dateKey.map((k) => b[k]).find((v) => v) as string | undefined;
      pushInstrument(pillar, iso, {
        id: `${iso}-${pillar}-${slugify(title)}`,
        title,
        type,
        status: b.status,
        level: "national",
        reference: b.bill_ref || undefined,
        authority: b.authority || undefined,
        enacted: enacted || null,
        summary: b.summary || undefined,
        source_key: "AI_GOV",
        source_name: "Futuros AI-governance map",
        url: b.url || undefined,
        linked_bill_ref: b.bill_ref || undefined,
        linked_personas: personas.length ? personas : undefined,
        tags: ["ia", "digital"],
        // AI-gov is consolidated public record; flag as synthetic only if it
        // carries no source url (honesty contract).
        synthetic: b.url ? undefined : true,
      });
    };

    add("justicia-estado-derecho", "law", d.data_protection, ["law_name", "name"], ["enacted", "published"]);
    add("innovacion-soberania-tecnologica", "strategy", d.national_ai_strategy, ["name", "law_name"], ["published", "enacted"]);
    const aiLawType = d.ai_law && (d.ai_law.status === "proposed" || d.ai_law.status === "draft") ? "bill" : "law";
    add("innovacion-soberania-tecnologica", aiLawType, d.ai_law, ["name", "law_name"], ["enacted", "published"]);
    add("innovacion-soberania-tecnologica", "regulation", d.sandbox, ["program", "name"], ["enacted", "published"]);

    // authority → RegAuthority on the innovacion cell
    if (d.authority && (d.authority.exists || d.authority.name)) {
      pushAuthority("innovacion-soberania-tecnologica", iso, {
        name: d.authority.name || "Autoridad por designar",
        role: "regulator",
        url: d.authority.url || undefined,
        exists: !!d.authority.exists,
        summary: d.authority.summary || undefined,
      });
    }
  }
}

// ─── 2. bills.json → instruments (one per declared parameter) ─────────────────
function mapBillStatus(s: string): string {
  const x = (s || "").toLowerCase();
  if (/archiv|arquivad|rechaz|retirad|vetad/.test(x)) return "repealed";
  if (/en vigor|em vigor|vigente|promulgad|sancionad/.test(x)) return "in-effect";
  if (/aprobad|aprovad/.test(x)) {
    // Approval in one chamber / committee only ⇒ still a proposal, not yet law.
    if (/(c[áa]mara|senado|comisi[óo]n|comiss[ãa]o|plen[áa]ri|an[áa]lise|una)/.test(x) && !/transici/.test(x)) {
      return "proposed";
    }
    return "in-effect";
  }
  return "proposed";
}
async function ingestBills() {
  let arr: any[];
  try { arr = JSON.parse(await fs.readFile(BILLS_FILE, "utf8")); } catch { return; }
  if (!Array.isArray(arr)) return;
  for (const bill of arr) {
    const iso = bill.country;
    if (!iso || !(iso in COUNTRY_ES)) continue;
    const params: string[] = Array.isArray(bill.parameters) ? bill.parameters : [];
    if (!params.length) continue;
    const status = mapBillStatus(bill.status);
    const lp = bill.linked_personas || {};
    const personas = [
      ...(Array.isArray(lp.sponsors) ? lp.sponsors : []),
      ...(Array.isArray(lp.opposition) ? lp.opposition : []),
      ...(Array.isArray(bill.linked_personas) ? bill.linked_personas : []),
    ];
    const summary = bill.excerpt || bill.analysis?.what_it_says || undefined;
    const url = bill.official_url || bill.track_url || undefined;
    for (const pillar of params) {
      pushInstrument(pillar, iso, {
        id: `${bill.id}__${pillar}`,
        title: bill.title,
        type: "bill",
        status,
        level: "national",
        reference: bill.bill_id || undefined,
        authority: bill.sponsor || undefined,
        enacted: bill.date_introduced || null,
        summary,
        source_key: "BILLS",
        source_name: "Futuros bill tracker",
        url,
        linked_bill_ref: bill.id,
        linked_personas: personas.length ? Array.from(new Set(personas)) : undefined,
        tags: bill.flag ? [bill.flag] : undefined,
        // bills carry an official/track url; demo placeholders flag synthetic.
        synthetic: bill.synthetic_for_demo === true || !url ? true : undefined,
      });
    }
  }
}

// ─── 3. constitutional/*.json → instruments ──────────────────────────────────
function mapConstStatus(s: string): string {
  switch (s) {
    case "ratified": return "in-effect";
    case "in-progress": return "proposed";
    case "proposed": return "proposed";
    case "stalled": return "draft";
    case "rejected": return "repealed";
    default: return "proposed";
  }
}
async function ingestConstitutional() {
  let files: string[] = [];
  try { files = (await fs.readdir(CONST_DIR)).filter((f) => f.endsWith(".json") && f !== "_index.json"); }
  catch { return; }
  for (const f of files) {
    let d: any;
    try { d = JSON.parse(await fs.readFile(path.join(CONST_DIR, f), "utf8")); } catch { continue; }
    const processes: any[] = Array.isArray(d.processes) ? d.processes : [];
    for (const proc of processes) {
      const iso = proc.iso3 || d.iso3;
      if (!iso || !(iso in COUNTRY_ES)) continue;
      const pillars: string[] = Array.isArray(proc.parameters) && proc.parameters.length
        ? proc.parameters
        : ["gobernanza-democratica", "justicia-estado-derecho"];
      const url = Array.isArray(proc.sources) && proc.sources[0]?.url ? proc.sources[0].url : undefined;
      const status = mapConstStatus(proc.status);
      for (const pillar of pillars) {
        pushInstrument(pillar, iso, {
          id: `${proc.id}__${pillar}`,
          title: proc.title,
          type: "constitution",
          status,
          level: "national",
          reference: proc.kind || undefined,
          enacted: proc.start_date || null,
          summary: proc.summary || undefined,
          source_key: "CONST",
          source_name: "Futuros constitutional tracker",
          url,
          linked_personas: Array.isArray(proc.linked_personas) && proc.linked_personas.length
            ? proc.linked_personas : undefined,
          tags: ["constitucional"],
          synthetic: proc.draft === true || !url ? true : undefined,
        });
      }
    }
  }
}

// ─── 4. regulation-raw/*.json → instruments (optional live ingestion) ─────────
async function ingestRaw() {
  let files: string[] = [];
  try { files = (await fs.readdir(RAW_DIR)).filter((f) => f.endsWith(".json")); }
  catch { return 0; }
  let n = 0;
  for (const f of files) {
    let d: any;
    try { d = JSON.parse(await fs.readFile(path.join(RAW_DIR, f), "utf8")); } catch { continue; }
    // accept {iso3, pillar, instruments:[]} OR a flat array of instruments with
    // iso3+pillar fields embedded.
    const records: any[] = Array.isArray(d) ? d
      : Array.isArray(d.instruments) ? d.instruments.map((i: any) => ({ ...i, iso3: i.iso3 || d.iso3, pillar: i.pillar || d.pillar }))
      : [];
    for (const r of records) {
      const iso = r.iso3;
      const pillar = r.pillar;
      if (!iso || !pillar || !(iso in COUNTRY_ES) || !PILLARS.includes(pillar)) continue;
      if (!r.url && r.synthetic !== true) continue; // honesty: no url ⇒ must be flagged synthetic
      pushInstrument(pillar, iso, {
        id: r.id || `${iso}-${pillar}-${slugify(r.title || "")}`,
        title: r.title,
        type: r.type || "law",
        status: r.status || "in-effect",
        level: r.level || "national",
        reference: r.reference,
        authority: r.authority,
        enacted: r.enacted ?? null,
        summary: r.summary,
        source_key: r.source_key || "RAW",
        source_name: r.source_name || "External legal DB",
        url: r.url,
        linked_personas: r.linked_personas,
        tags: r.tags,
        synthetic: r.synthetic === true ? true : undefined,
      });
      n++;
    }
  }
  return n;
}

// ─── roll-up + write ─────────────────────────────────────────────────────────
function dedupe(instruments: Instr[]): Instr[] {
  // Key by linked_bill_ref when present (collapses the same bill surfaced by
  // both AI_GOV and BILLS), else by id. On collision prefer the richer record
  // (BILLS source, then longer summary).
  const byKey = new Map<string, Instr>();
  for (const i of instruments) {
    const key = i.linked_bill_ref ? `bill:${i.linked_bill_ref}` : `id:${i.id}`;
    const prev = byKey.get(key);
    if (!prev) { byKey.set(key, i); continue; }
    const score = (x: Instr) => (x.source_key === "BILLS" ? 1000 : 0) + (x.summary?.length || 0);
    byKey.set(key, score(i) > score(prev) ? i : prev);
  }
  return Array.from(byKey.values());
}

async function main() {
  // registry self-check (license gate must hold)
  const issues = validateRegistry(REGULATION_SOURCES);
  const errs = issues.filter((i) => i.severity === "error");
  if (errs.length) {
    console.error("[regulation] registry invalid:", errs);
    process.exit(1);
  }
  for (const w of issues.filter((i) => i.severity === "warn")) {
    console.warn(`[regulation] registry warn [${w.key}] ${w.message}`);
  }

  await ingestAiGov();
  await ingestBills();
  await ingestConstitutional();
  const rawN = await ingestRaw();

  await fs.mkdir(OUT_DIR, { recursive: true });
  const generated_at = new Date().toISOString();

  const matrix: any[] = [];
  const byCountry: Record<string, { covered: number; count: number }> = {};
  const byPillar: Record<string, { covered: number; count: number }> = {};
  const allBaked: { iso: string; pillar: string; year: number | null; type: string; status: string }[] = [];
  // per-cell verified (non-synthetic) rollup for the ICR
  const cellVerified: Record<
    string,
    Record<string, { n: number; binding_in_force: boolean; recent: boolean; latest_verified_year: number | null }>
  > = {};
  const ingestedSourceKeys = new Set<string>();
  let totalInstruments = 0;
  let cellFiles = 0;

  for (const iso of ISO3) byCountry[iso] = { covered: 0, count: 0 };
  for (const p of PILLARS) byPillar[p] = { covered: 0, count: 0 };

  for (const pillar of PILLARS) {
    for (const iso of ISO3) {
      const raw = cells[pillar][iso];
      const instruments = dedupe(raw.instruments).sort(
        (a, b) => (REG_STATUS_RANK[b.status] ?? 0) - (REG_STATUS_RANK[a.status] ?? 0)
          || (yearOf(b.enacted) ?? 0) - (yearOf(a.enacted) ?? 0),
      );
      const count = instruments.length;
      const status = count
        ? instruments.reduce((best, i) => (REG_STATUS_RANK[i.status] ?? 0) > (REG_STATUS_RANK[best] ?? 0) ? i.status : best, "none")
        : "none";
      const years = instruments.map((i) => yearOf(i.enacted)).filter((y): y is number => y != null);
      const latest_year = years.length ? Math.max(...years) : null;

      // matrix row (ALL 250 — honest coverage incl. none)
      matrix.push({ iso3: iso, pillar, framework_status: status, instrument_count: count, latest_year });

      if (count === 0) continue;
      byCountry[iso].count += count; byCountry[iso].covered += 1;
      byPillar[pillar].count += count; byPillar[pillar].covered += 1;
      totalInstruments += count;
      for (const i of instruments) {
        allBaked.push({ iso, pillar, year: yearOf(i.enacted), type: i.type, status: i.status });
        ingestedSourceKeys.add(i.source_key);
      }
      // verified-only rollup (ICR excludes synthetic/unverified records)
      const CURRENT = new Date().getFullYear();
      const verified = instruments.filter((i) => i.synthetic !== true);
      (cellVerified[iso] ??= {})[pillar] = {
        n: verified.length,
        binding_in_force: verified.some((i) =>
          (i.status === "in-effect" || i.status === "partial") && i.type !== "strategy" && i.type !== "bill"),
        recent: verified.some((i) => { const y = yearOf(i.enacted); return y != null && y >= CURRENT - 6; }),
        latest_verified_year: verified
          .map((i) => yearOf(i.enacted))
          .filter((y): y is number => y != null)
          .reduce<number | null>((max, y) => (max == null || y > max ? y : max), null),
      };

      // dedupe sources
      const sourceMap = new Map<string, { key: string; name: string; url?: string }>();
      for (const i of instruments) {
        if (!sourceMap.has(i.source_key)) {
          const reg = REGULATION_SOURCES.find((r) => r.key === i.source_key);
          sourceMap.set(i.source_key, {
            key: i.source_key, name: i.source_name,
            url: reg && reg.endpoint.startsWith("http") ? reg.endpoint : undefined,
          });
        }
      }

      const topTitle = instruments[0]?.title;
      const summary =
        `${count} instrumento${count === 1 ? "" : "s"} en ${PILLAR_LABEL[pillar]} para ${COUNTRY_ES[iso]}; ` +
        `marco ${STATUS_LABEL_ES[status]}` +
        (latest_year ? ` (más reciente ${latest_year})` : "") +
        (topTitle ? `. Principal: ${topTitle}.` : ".");

      const cell = {
        iso3: iso,
        country: COUNTRY_ES[iso],
        pillar,
        pillar_label: PILLAR_LABEL[pillar],
        generated_at,
        framework_status: status,
        instrument_count: count,
        latest_year,
        summary,
        instruments,
        authorities: raw.authorities,
        sources: Array.from(sourceMap.values()),
      };
      await fs.writeFile(
        path.join(OUT_DIR, `${pillar}__${iso}.json`),
        JSON.stringify(cell, null, 2) + "\n",
      );
      cellFiles++;
    }
  }

  const index = {
    generated_at,
    title_es: "Observatorio Regulatorio",
    description_es:
      "Estado de la regulación por país y pilar — catálogo de instrumentos (leyes, decretos, estrategias, proyectos de ley, procesos constitucionales) consolidado de registros públicos y bases legales acreditadas. Cobertura honesta: las celdas sin instrumento registrado se muestran como 'sin marco', nunca inventadas.",
    pillars: PILLARS.map((p) => ({ slug: p, label: PILLAR_LABEL[p] })),
    countries: ISO3.map((iso) => ({ iso3: iso, name: COUNTRY_ES[iso] })),
    instrument_count: totalInstruments,
    source_count: REGULATION_SOURCES.length,
    cells: matrix,
    by_country: ISO3.map((iso) => ({
      iso3: iso, country: COUNTRY_ES[iso],
      covered_pillars: byCountry[iso].covered, instrument_count: byCountry[iso].count,
    })).sort((a, b) => b.instrument_count - a.instrument_count),
    by_pillar: PILLARS.map((p) => ({
      pillar: p, label: PILLAR_LABEL[p],
      covered_countries: byPillar[p].covered, instrument_count: byPillar[p].count,
    })).sort((a, b) => b.instrument_count - a.instrument_count),
    sources: regulationSourceEntries(),
  };
  await fs.writeFile(path.join(OUT_DIR, "_index.json"), JSON.stringify(index, null, 2) + "\n");

  // ── analytics: Índice de Cobertura Regulatoria (ICR) + temporal layer ──────
  // ICR is an absolute, falsifiable coverage score — NOT a raw-volume count (so a
  // climate-law-heavy country can't top it on bulk alone). It rewards breadth
  // across the 10 pillars, in-force strength, and recent legislative activity.
  const CURRENT_YEAR = new Date().getFullYear();

  const W = { amplitud: 0.45, vigencia: 0.30, actualidad: 0.25 };
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const icr = ISO3.map((iso) => {
    const verifiedRows = PILLARS.map((p) => cellVerified[iso]?.[p] ?? { n: 0, binding_in_force: false, recent: false, latest_verified_year: null });
    const covered = verifiedRows.filter((r) => r.n > 0).length;
    const inforce = verifiedRows.filter((r) => r.binding_in_force).length;
    const recent = verifiedRows.filter((r) => r.recent).length;
    const years = verifiedRows.map((r) => r.latest_verified_year).filter((y): y is number => y != null);
    const amplitud = (covered / PILLARS.length) * 100;
    const vigencia = (inforce / PILLARS.length) * 100;
    const actualidad = (recent / PILLARS.length) * 100;
    const score = r1(W.amplitud * amplitud + W.vigencia * vigencia + W.actualidad * actualidad);
    return {
      iso3: iso, country: COUNTRY_ES[iso], icr: score,
      amplitud: r1(amplitud), vigencia: r1(vigencia), actualidad: r1(actualidad),
      covered_pillars: covered, inforce_pillars: inforce, recent_pillars: recent,
      total_instruments: byCountry[iso].count,
      latest_year: years.length ? Math.max(...years) : null,
      gaps: PILLARS.filter((p) => (cellVerified[iso]?.[p]?.n ?? 0) === 0),
    };
  }).sort((a, b) => b.icr - a.icr || b.covered_pillars - a.covered_pillars);
  icr.forEach((r, i) => ((r as any).rank = i + 1));

  const yearHist: Record<number, number> = {};
  const typeHist: Record<string, number> = {};
  for (const b of allBaked) {
    if (b.year && b.year >= 1990 && b.year <= CURRENT_YEAR) yearHist[b.year] = (yearHist[b.year] || 0) + 1;
    typeHist[b.type] = (typeHist[b.type] || 0) + 1;
  }
  const analytics = {
    generated_at,
    title_es: "Índice de Cobertura Regulatoria (ICR)",
    description_es:
      "Qué tan completo es el marco regulatorio de cada país a lo largo de las 10 dimensiones. Puntaje absoluto y falsable (no premia el volumen bruto): combina amplitud (pilares con marco), vigencia (marcos en vigor) y actualidad (actividad legislativa reciente). Cada insumo es trazable a la matriz del observatorio.",
    methodology_es:
      "ICR = 0.45·amplitud + 0.30·vigencia + 0.25·actualidad (0–100). Amplitud = pilares con ≥1 instrumento verificado (synthetic≠true) / 10. Vigencia = pilares con marco vigente o parcial verificado / 10. Actualidad = pilares con instrumento verificado de los últimos 6 años / 10. 'Brechas' = pilares sin instrumento verificado registrado.",
    weights: [
      { key: "amplitud", label_es: "Amplitud (pilares con marco)", weight: W.amplitud },
      { key: "vigencia", label_es: "Vigencia (marcos en vigor)", weight: W.vigencia },
      { key: "actualidad", label_es: "Actualidad (actividad reciente)", weight: W.actualidad },
    ],
    icr,
    by_year: Object.keys(yearHist).map(Number).sort((a, b) => a - b).map((y) => ({ year: y, count: yearHist[y] })),
    by_type: Object.entries(typeHist).map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count),
  };
  await fs.writeFile(path.join(OUT_DIR, "_analytics.json"), JSON.stringify(analytics, null, 2) + "\n");

  // ── report ──
  console.log(`[regulation] ${totalInstruments} instruments → ${cellFiles} cell files (of ${PILLARS.length * ISO3.length} cells)`);
  console.log(`[regulation] raw/live records folded in: ${rawN}`);
  console.log("[regulation] coverage by pillar:");
  for (const bp of index.by_pillar) {
    console.log(`  ${bp.label.padEnd(34)} ${String(bp.instrument_count).padStart(3)} instr · ${bp.covered_countries}/${ISO3.length} países`);
  }
  console.log("[regulation] top countries:");
  for (const bc of index.by_country.slice(0, 8)) {
    console.log(`  ${bc.country.padEnd(20)} ${String(bc.instrument_count).padStart(3)} instr · ${bc.covered_pillars}/${PILLARS.length} pilares`);
  }
  console.log("[regulation] ICR ranking (top + bottom):");
  for (const r of [...icr.slice(0, 5), ...icr.slice(-3)]) {
    console.log(`  #${String((r as any).rank).padStart(2)} ${r.country.padEnd(18)} ICR ${String(r.icr).padStart(5)} · ${r.covered_pillars}/10 pilares · brechas: ${r.gaps.length}`);
  }
}

main().catch((e) => { console.error("[regulation] fatal:", e); process.exit(1); });
