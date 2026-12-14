/**
 * bake-climate-action.ts — Índice de Acción Climática (IAC).
 *
 * Embeds the "México por el Clima" (MPC) platform thesis — *visibility as the
 * engine of climate action* — into Futuros, scaled from Mexico-only to all 25
 * LATAM countries. MPC's Módulo Explorar ranks the ecosystem with an IAC that
 * "rewards verification + territorial coverage"; here the IAC is a TRANSPARENT,
 * FALSIFIABLE composite of climate CONDITIONS, computed only from indicators
 * ALREADY cited in the platform's parameter-cache (no new sources, no invented
 * numbers). Mirrors the ISC methodology exactly: each input min-max normalised
 * across the 25 LATAM peers (so the index is RELATIVE to the region), flipped
 * for "lower-is-better" indicators, then combined with PUBLISHED weights.
 *
 *   Transición energética  0.35  — electricidad renovable + eólica/solar + renovable en consumo final
 *   Huella de carbono      0.25  — CO₂ per cápita (menor es mejor)
 *   Capital natural        0.20  — bosques (%) + estrés hídrico (menor es mejor)
 *   Acceso y resiliencia   0.20  — acceso a electricidad
 *
 * The composite deliberately AVOIDS absolute totals (IRENA capacity MW,
 * ClimateWatch / Climate TRACE GHG totals) because they scale with country size
 * — they remain on the page as cited context, not as score inputs. Per country
 * it names the BINDING CONSTRAINT — the lowest-scoring sub-index — because the
 * actionable question isn't the score, it's the bottleneck. Every raw input
 * keeps its citation_id so each number traces back to a primary source.
 *
 * Output: public/data/climate-action/_index.json   (ISC index shape; isc→iac)
 * Usage:  bun run scripts/bake-climate-action.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PC_DIR = path.join(ROOT, "public", "data", "parameter-cache");
const OUT_DIR = path.join(ROOT, "public", "data", "climate-action");
const RISK_FILE = path.join(OUT_DIR, "risk-inputs.json"); // from scripts/ingest-climate-risk.ts
const PILOTS_DIR = path.join(ROOT, "public", "data", "pilots");
const FININST_INDEX = path.join(ROOT, "public", "data", "financing-instruments", "_index.json");
const PERSONAS_INDEX = path.join(ROOT, "public", "data", "personas", "_index.json");
const CLIMATE_PILLAR = "medio-ambiente-clima";

// MPC "Conexiones" — keyword heuristics that tag each climate pilot to the IAC
// sub-index(es) it most plausibly addresses, so a country's binding constraint
// surfaces the most relevant bankable pilots. Transparent, not authoritative.
const THEME_KEYWORDS: Record<string, RegExp> = {
  transicion: /renovab|solar|e[oó]lic|hidroel|geot[eé]rm|energ[ií]a|red el[eé]ctr|almacenamiento|bater[ií]a|electrific|hidr[oó]geno|mwh|gwh|fotovolt/i,
  huella: /emisi[oó]n|carbono|co2|co₂|captura|mitigaci[oó]n|metano|gei|descarboniz|net.?zero/i,
  capital_natural: /bosque|deforest|reforest|biodivers|manglar|suelo|conservaci[oó]n|restauraci[oó]n|ecosistema|oc[eé]ano|marin|selva|amazon|h[ií]drico|agua/i,
  adaptacion: /adaptaci[oó]n|resilien|sequ[ií]a|inundaci[oó]n|alerta temprana|riesgo|clima extremo|desastre|vulnerab/i,
  acceso: /acceso|rural|comunidad|electrificaci[oó]n rural|energ[ií]a limpia para|[uú]ltima milla/i,
};

// Infer an MPC actor class from a persona's role/agency. No ground-truth field
// exists, so this is a documented heuristic (labelled as inferred on the page).
const DFI_RE = /\b(bid|idb|caf|banco mundial|world bank|bndes|gcf|green climate|kfw|afd|norfund|fonplata|fmi|imf|cepal|eclac|pnud|undp|gef|fida|ifad|finnfund|proparco|dfc)\b/i;
function classifyActor(role: string, agency: string): "policy" | "regulator" | "funder" | "implementer" | "civic" | null {
  const r = (role || "").toLowerCase();
  if (r === "multilateral-lead" || DFI_RE.test(agency || "")) return "funder";
  if (r === "empresario" || r === "fundador" || r === "ceo") return "implementer";
  if (r === "regulador" || r === "juez" || r === "fiscal") return "regulator";
  if (["presidente", "vicepresidente", "ministro", "gobernador", "alcalde", "legislador", "consejero"].includes(r)) return "policy";
  if (["activista", "lider-indigena", "líder-indígena", "periodista", "academico", "académico", "investigador"].includes(r)) return "civic";
  return null;
}

const COUNTRY_ES: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belice", BOL: "Bolivia", BRA: "Brasil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "República Dominicana",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haití",
  JAM: "Jamaica", MEX: "México", NIC: "Nicaragua", PAN: "Panamá", PER: "Perú",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Surinam", TTO: "Trinidad y Tobago",
  URY: "Uruguay", VEN: "Venezuela",
};

// Each input pins the exact parameter-cache indicator id (robust match — no
// label fuzzing) and its good direction (flip when "down" is better).
interface InputSpec { key: string; label_es: string; ind_id: string; good: "up" | "down"; }
const INPUTS: InputSpec[] = [
  { key: "renew_elec",    label_es: "Electricidad renovable (%)",        ind_id: "owid_renewables_share_elec",       good: "up" },
  { key: "wind_solar",    label_es: "Eólica y solar (% generación)",     ind_id: "ember_wind_solar_pct_generation",  good: "up" },
  { key: "renew_final",   label_es: "Renovable en consumo final (%)",    ind_id: "eg_fec_rnew_zs",                   good: "up" },
  { key: "co2_pc",        label_es: "CO₂ per cápita (tCO₂)",             ind_id: "owid_co2_per_capita",              good: "down" },
  { key: "forest",        label_es: "Bosques (% del territorio)",        ind_id: "ag_lnd_frst_zs",                   good: "up" },
  { key: "water_stress",  label_es: "Estrés hídrico (%)",                ind_id: "er_h2o_fwtl_zs",                   good: "down" },
  { key: "elec_access",   label_es: "Acceso a electricidad (%)",         ind_id: "eg_elc_accs_zs",                   good: "up" },
];

// Scored adaptation/risk inputs (from public/data/climate-action/risk-inputs.json,
// produced by scripts/ingest-climate-risk.ts). No `ind_id` — these are injected
// from the risk file, not matched against parameter-cache. `good` flips "down".
interface RiskSpec { key: string; label_es: string; good: "up" | "down"; }
const RISK_SCORED: RiskSpec[] = [
  { key: "ndgain_readiness",     label_es: "Preparación para adaptarse (ND-GAIN)", good: "up" },
  { key: "ndgain_vulnerability", label_es: "Vulnerabilidad climática (ND-GAIN)",   good: "down" },
  { key: "cckp_tas_anomaly",     label_es: "Calentamiento proyectado ΔT (°C)",     good: "down" },
  { key: "cckp_hd35",            label_es: "Días de calor extremo >35 °C",         good: "down" },
];

// Component structure: each sub-index is a weighted blend of input keys.
const COMPONENTS: { key: string; label_es: string; weight: number; inputs: { key: string; w: number }[] }[] = [
  { key: "transicion",      label_es: "Transición energética", weight: 0.30, inputs: [{ key: "renew_elec", w: 0.4 }, { key: "wind_solar", w: 0.35 }, { key: "renew_final", w: 0.25 }] },
  { key: "huella",          label_es: "Huella de carbono",     weight: 0.20, inputs: [{ key: "co2_pc", w: 1.0 }] },
  { key: "capital_natural", label_es: "Capital natural",       weight: 0.15, inputs: [{ key: "forest", w: 0.5 }, { key: "water_stress", w: 0.5 }] },
  { key: "acceso",          label_es: "Acceso y resiliencia",  weight: 0.15, inputs: [{ key: "elec_access", w: 1.0 }] },
  { key: "adaptacion",      label_es: "Adaptación y riesgo",   weight: 0.20, inputs: [{ key: "ndgain_readiness", w: 0.35 }, { key: "ndgain_vulnerability", w: 0.30 }, { key: "cckp_tas_anomaly", w: 0.20 }, { key: "cckp_hd35", w: 0.15 }] },
];

const r1 = (n: number) => Math.round(n * 10) / 10;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

// Convergence math — identical to scripts/bake-subnational-convergence.ts so the
// climate trajectory reads consistently with /convergencia.
function mean(xs: number[]): number { return xs.reduce((a, b) => a + b, 0) / xs.length; }
function stdevPop(xs: number[]): number { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); }
function linReg(pts: { x: number; y: number }[]): { slope: number; intercept: number; r2: number; n: number } {
  const n = pts.length;
  if (n < 2) return { slope: 0, intercept: n ? pts[0].y : 0, r2: 0, n };
  const sx = pts.reduce((a, p) => a + p.x, 0), sy = pts.reduce((a, p) => a + p.y, 0);
  const sxy = pts.reduce((a, p) => a + p.x * p.y, 0), sxx = pts.reduce((a, p) => a + p.x * p.x, 0);
  const syy = pts.reduce((a, p) => a + p.y * p.y, 0);
  const dx = n * sxx - sx * sx;
  if (dx === 0) return { slope: 0, intercept: sy / n, r2: 0, n };
  const slope = (n * sxy - sx * sy) / dx;
  const intercept = (sy - slope * sx) / n;
  const dy = n * syy - sy * sy;
  const r2 = dy === 0 ? 0 : ((n * sxy - sx * sy) ** 2) / (dx * dy);
  return { slope, intercept, r2, n };
}

// MPC "Conexiones": per-country climate pilots + their financing instruments,
// and the inferred actor mix (funder/implementer/regulator/policy/civic) with a
// bottleneck read — turning the IAC diagnosis into action. All from real data:
// public/data/pilots, /financing-instruments, /personas.
async function buildActionMap(isos: string[]): Promise<Record<string, any>> {
  const instById: Record<string, any> = {};
  try {
    const ij = JSON.parse(await fs.readFile(FININST_INDEX, "utf8"));
    for (const it of (Array.isArray(ij) ? ij : ij.instruments ?? ij.entries ?? [])) instById[it.slug] = it;
  } catch { console.warn("[iac] no financing-instruments index"); }

  let climatePilots: any[] = [];
  try {
    const pj = JSON.parse(await fs.readFile(path.join(PILOTS_DIR, "_index.json"), "utf8"));
    const arr = Array.isArray(pj) ? pj : pj.pilots ?? pj.entries ?? [];
    climatePilots = arr.filter((p: any) => p.parameter_primary === CLIMATE_PILLAR || (p.parameter_tags ?? []).includes(CLIMATE_PILLAR));
  } catch { console.warn("[iac] no pilots index"); }

  // financing_instruments live only in each pilot's own file — load the climate ones.
  const pilotFI: Record<string, string[]> = {};
  for (const p of climatePilots) {
    try {
      const pf = JSON.parse(await fs.readFile(path.join(PILOTS_DIR, `${p.slug}.json`), "utf8"));
      pilotFI[p.slug] = Array.isArray(pf.financing_instruments) ? pf.financing_instruments : [];
    } catch { pilotFI[p.slug] = []; }
  }

  const actorByIso: Record<string, any> = {};
  try {
    const pj = JSON.parse(await fs.readFile(PERSONAS_INDEX, "utf8"));
    for (const e of (pj.entries ?? pj)) {
      if (!(e.parameter_affinity ?? []).includes(CLIMATE_PILLAR)) continue;
      const cls = classifyActor(e.role, e.agency);
      if (!cls) continue;
      (actorByIso[e.iso3] ??= { policy: 0, regulator: 0, funder: 0, implementer: 0, civic: 0, total: 0 });
      actorByIso[e.iso3][cls]++; actorByIso[e.iso3].total++;
    }
  } catch { console.warn("[iac] no personas index"); }

  const themeOf = (p: any) => {
    const hay = `${p.name_es ?? ""} ${p.pitch_es ?? ""} ${p.impact_unit ?? ""}`;
    return Object.keys(THEME_KEYWORDS).filter((k) => THEME_KEYWORDS[k].test(hay));
  };

  const map: Record<string, any> = {};
  for (const iso of isos) {
    const pilots = climatePilots
      .filter((p) => p.country_primary_iso3 === iso || (p.country_alternates_iso3 ?? []).includes(iso))
      .map((p) => ({
        slug: p.slug, name_es: p.name_es, is_primary: p.country_primary_iso3 === iso,
        capex_usd: Number(p.capex_base_usd) || null, impact_unit: p.impact_unit ?? "",
        themes: themeOf(p),
        instruments: (pilotFI[p.slug] ?? []).map((s) => instById[s]).filter(Boolean)
          .map((it) => ({ slug: it.slug, name_es: it.name_es, issuer: it.issuer, type: it.type, ticket_range_label: it.ticket_range_label, application_url: it.application_url })),
      }));
    const am = actorByIso[iso] ?? { policy: 0, regulator: 0, funder: 0, implementer: 0, civic: 0, total: 0 };
    const decideSide = am.policy + am.regulator, buildSide = am.funder + am.implementer;
    let bottleneck_es: string | null = null;
    if (am.total >= 3) {
      if (buildSide === 0) bottleneck_es = `${decideSide} actores en política/regulación, 0 en financiamiento o implementación — falta el lado que ejecuta.`;
      else if (am.implementer === 0) bottleneck_es = `${am.funder} financiador(es) clima, 0 implementadores identificados — cuello clásico de matchmaking.`;
      else if (am.funder === 0) bottleneck_es = `${am.implementer} implementador(es), 0 financiadores clima identificados — falta capital.`;
      else bottleneck_es = `${decideSide} en política/regulación vs ${buildSide} en financiamiento/implementación.`;
    }
    map[iso] = { pilots, actor_mix: am, bottleneck_es };
  }
  return map;
}

async function main() {
  let files: string[] = [];
  try { files = (await fs.readdir(PC_DIR)).filter((f) => f.startsWith("medio-ambiente-clima__") && f.endsWith(".json")); }
  catch { console.error("[iac] no parameter-cache"); process.exit(1); }

  // raw[iso][inputKey] = { value, unit, citation_id, source, source_url }
  const raw: Record<string, Record<string, { value: number; unit: string; citation_id: string; source: string; source_url: string }>> = {};
  // seriesByIso[iso][inputKey] = Map<year, value> — for the historical trajectory.
  const seriesByIso: Record<string, Record<string, Map<number, number>>> = {};
  for (const f of files) {
    let d: any;
    try { d = JSON.parse(await fs.readFile(path.join(PC_DIR, f), "utf8")); } catch { continue; }
    const p = d.payload ?? {};
    const iso = p.geography_id || d.geography_iso;
    if (!iso || typeof iso !== "string" || iso.length !== 3 || !(iso in COUNTRY_ES)) continue; // skips LATAM
    const byId = new Map<string, any>();
    for (const ind of p.indicators ?? []) byId.set(ind.id, ind);
    for (const spec of INPUTS) {
      const ind = byId.get(spec.ind_id);
      if (!ind) continue;
      const v = Number(ind.value);
      if (!Number.isFinite(v)) continue;
      (raw[iso] ??= {});
      raw[iso][spec.key] = {
        value: v,
        unit: String(ind.unit || ""),
        citation_id: String(ind.citation_id || ""),
        source: String(ind.source || ""),
        source_url: String(ind.source_url || ""),
      };
      const sm = new Map<number, number>();
      for (const pt of ind.series ?? []) {
        const yr = Number(pt.year), pv = Number(pt.value);
        if (Number.isFinite(yr) && Number.isFinite(pv)) sm.set(yr, pv);
      }
      if (sm.size) { (seriesByIso[iso] ??= {})[spec.key] = sm; }
    }
  }

  // Inject the scored adaptation/risk inputs from risk-inputs.json into raw, and
  // keep the full per-country risk profile (scored + context) for the page.
  let riskDoc: any;
  try { riskDoc = JSON.parse(await fs.readFile(RISK_FILE, "utf8")); }
  catch { console.error("[iac] missing risk-inputs.json — run `bun run scripts/ingest-climate-risk.ts` first"); process.exit(1); }
  const riskRecords: Record<string, any[]> = riskDoc.records ?? {};
  const scoredRiskKeys = new Set(RISK_SCORED.map((s) => s.key));
  for (const iso of Object.keys(COUNTRY_ES)) {
    for (const ri of riskRecords[iso] ?? []) {
      if (!scoredRiskKeys.has(ri.key)) continue;
      (raw[iso] ??= {});
      raw[iso][ri.key] = { value: Number(ri.value), unit: ri.unit, citation_id: ri.citation_id, source: ri.source, source_url: ri.source_url };
    }
  }

  const isos = Object.keys(COUNTRY_ES).filter((iso) => raw[iso]);

  // MPC "Conexiones": per-country climate pilots + instruments + actor mix.
  const actionMap = await buildActionMap(isos);

  // min-max normalise each input across countries; flip "down" inputs so that
  // 100 always means "best climate outcome" regardless of the raw direction.
  const ALL_SPECS: { key: string; label_es: string; good: "up" | "down" }[] = [...INPUTS, ...RISK_SCORED];
  const ranges: Record<string, { min: number; max: number }> = {};
  for (const spec of ALL_SPECS) {
    const vals = isos.map((iso) => raw[iso][spec.key]).filter(Boolean).map((r) => r.value);
    if (vals.length) ranges[spec.key] = { min: Math.min(...vals), max: Math.max(...vals) };
  }
  const specByKey = Object.fromEntries(ALL_SPECS.map((s) => [s.key, s])) as Record<string, { key: string; label_es: string; good: "up" | "down" }>;
  const norm100 = (key: string, v: number) => {
    const r = ranges[key]; if (!r || r.max === r.min) return 50;
    const n = ((v - r.min) / (r.max - r.min)) * 100;
    return specByKey[key].good === "down" ? 100 - n : n;
  };

  const rows: any[] = [];
  for (const iso of isos) {
    const inputsOut: any[] = [];
    const compScores: Record<string, number> = {};
    let iac = 0, wsum = 0;
    let usable = true;
    for (const comp of COMPONENTS) {
      let cs = 0, cw = 0;
      for (const ci of comp.inputs) {
        const rec = raw[iso][ci.key];
        if (!rec) continue;
        const n = norm100(ci.key, rec.value);
        cs += n * ci.w; cw += ci.w;
        inputsOut.push({
          key: ci.key, label_es: specByKey[ci.key].label_es, value: rec.value, unit: rec.unit,
          direction: specByKey[ci.key].good, normalized: r1(n), citation_id: rec.citation_id,
          source: rec.source, component: comp.key,
        });
      }
      if (cw === 0) { usable = false; continue; }
      const score = cs / cw; // re-weight if some inputs missing (honest, no imputation)
      compScores[comp.key] = r1(score);
      iac += score * comp.weight; wsum += comp.weight;
    }
    if (!usable || wsum < 0.5) continue; // need most components present
    const iacFinal = r1(iac / wsum);
    // binding constraint = lowest-scoring sub-index
    const binding = COMPONENTS.map((c) => ({ key: c.key, label_es: c.label_es, score: compScores[c.key] }))
      .filter((c) => c.score != null).sort((a, b) => a.score - b.score)[0];
    rows.push({
      geography_iso: iso, country_name: COUNTRY_ES[iso],
      iac: iacFinal,
      components: COMPONENTS.map((c) => ({ key: c.key, label_es: c.label_es, weight: c.weight, score: compScores[c.key] ?? null })),
      binding_constraint: binding ? { key: binding.key, label_es: binding.label_es, score: binding.score } : null,
      inputs: inputsOut,
      // Full climate-risk profile (scored + context: ΔT, hd35, txx, baseline T,
      // ND-GAIN vulnerability/readiness/index) for the per-country risk panel.
      risk_profile: riskRecords[iso] ?? [],
      // MPC Conexiones: bankable climate pilots + financing instruments + the
      // inferred actor mix for this country (the diagnosis → action bridge).
      action: actionMap[iso] ?? null,
    });
  }
  rows.sort((a, b) => b.iac - a.iac);
  rows.forEach((r, i) => (r.rank = i + 1));

  // Distinct contributing datasets — one row per (input × source) — for the
  // "capas de datos" panel: real source names with their primary-source URL.
  const seen = new Set<string>();
  const sources: { key: string; label_es: string; source: string; source_url: string }[] = [];
  for (const spec of INPUTS) {
    for (const iso of isos) {
      const rec = raw[iso][spec.key];
      if (!rec || !rec.source) continue;
      const k = `${spec.key}|${rec.source}`;
      if (seen.has(k)) continue;
      seen.add(k);
      sources.push({ key: spec.key, label_es: spec.label_es, source: rec.source, source_url: rec.source_url });
    }
  }
  // Adaptation/risk datasets (CCKP + ND-GAIN) — scored and context alike.
  for (const iso of isos) {
    for (const ri of riskRecords[iso] ?? []) {
      const k = `${ri.key}|${ri.source}`;
      if (seen.has(k)) continue;
      seen.add(k);
      sources.push({ key: ri.key, label_es: ri.label_es, source: ri.source, source_url: ri.source_url });
    }
  }

  // ── Historical trajectory + convergence (mitigation backbone) ──────────────
  // Adaptation/risk (CCKP projections, ND-GAIN latest) has no comparable yearly
  // series, so the trajectory is computed on the 4 series-bearing mitigation
  // sub-indices, re-normalised RELATIVE to the region within each year. This
  // answers: are the 25 converging on climate action, and who is catching up?
  const MIT = COMPONENTS.filter((c) => c.key !== "adaptacion");
  const mitWsum = MIT.reduce((a, c) => a + c.weight, 0);
  const mitInputKeys = [...new Set(MIT.flatMap((c) => c.inputs.map((i) => i.key)))];
  const MIN_COUNTRIES = 20;

  const yearSet = new Set<number>();
  for (const iso of isos) for (const k of mitInputKeys) {
    const sm = seriesByIso[iso]?.[k]; if (sm) for (const y of sm.keys()) yearSet.add(y);
  }
  const mitIacForYear = (year: number): Record<string, number> => {
    const yRanges: Record<string, { min: number; max: number }> = {};
    for (const k of mitInputKeys) {
      const vals = isos.map((iso) => seriesByIso[iso]?.[k]?.get(year)).filter((v): v is number => Number.isFinite(v as number));
      if (vals.length >= MIN_COUNTRIES) yRanges[k] = { min: Math.min(...vals), max: Math.max(...vals) };
    }
    const out: Record<string, number> = {};
    for (const iso of isos) {
      let iac = 0, wsum = 0;
      for (const comp of MIT) {
        let cs = 0, cw = 0;
        for (const ci of comp.inputs) {
          const v = seriesByIso[iso]?.[ci.key]?.get(year);
          const r = yRanges[ci.key];
          if (!Number.isFinite(v as number) || !r) continue;
          let n = r.max === r.min ? 50 : (((v as number) - r.min) / (r.max - r.min)) * 100;
          if (specByKey[ci.key].good === "down") n = 100 - n;
          cs += n * ci.w; cw += ci.w;
        }
        if (cw === 0) continue;
        iac += (cs / cw) * comp.weight; wsum += comp.weight;
      }
      if (wsum >= mitWsum * 0.6) out[iso] = iac / wsum; // need most components present
    }
    return out;
  };
  const perYear = new Map<number, Record<string, number>>();
  for (const y of [...yearSet].sort((a, b) => a - b)) {
    const m = mitIacForYear(y);
    if (Object.keys(m).length >= MIN_COUNTRIES) perYear.set(y, m);
  }
  const tYears = [...perYear.keys()].sort((a, b) => a - b);
  let trajectory: any = null;
  if (tYears.length >= 5) {
    const baseYear = tYears[0], endYear = tYears[tYears.length - 1];
    const sigmaSeries = tYears.map((y) => {
      const vals = Object.values(perYear.get(y)!); const mu = mean(vals);
      return { year: y, cv: mu > 0 ? r3(stdevPop(vals) / mu) : 0 };
    });
    const cvFirst = sigmaSeries[0].cv, cvLast = sigmaSeries[sigmaSeries.length - 1].cv;
    const sigmaVerdict = cvLast < cvFirst * 0.97 ? "convergencia" : cvLast > cvFirst * 1.03 ? "divergencia" : "estable";
    const betaPts: { x: number; y: number }[] = [];
    const movers: any[] = [];
    const seriesOut: Record<string, { year: number; value: number }[]> = {};
    for (const iso of isos) {
      const ys = tYears.filter((y) => iso in perYear.get(y)!);
      if (ys.length) seriesOut[iso] = ys.map((y) => ({ year: y, value: r1(perYear.get(y)![iso]) }));
      if (ys.length < 2) continue;
      const yb = ys[0], ye = ys[ys.length - 1];
      const vb = perYear.get(yb)![iso], ve = perYear.get(ye)![iso];
      const span = ye - yb;
      if (span <= 0 || vb <= 0) continue;
      betaPts.push({ x: Math.log(vb), y: (Math.log(ve / vb) / span) * 100 });
      movers.push({ geography_iso: iso, country_name: COUNTRY_ES[iso], from: r1(vb), to: r1(ve), delta: r1(ve - vb), base_year: yb, end_year: ye });
    }
    const beta = linReg(betaPts);
    const betaVerdict = betaPts.length < 4 ? "muestra-insuficiente" : beta.slope < -0.05 ? "convergencia" : beta.slope > 0.05 ? "divergencia" : "sin-señal";
    movers.sort((a, b) => b.delta - a.delta);
    const regionalMean = tYears.map((y) => ({ year: y, value: r1(mean(Object.values(perYear.get(y)!))) }));
    trajectory = {
      base_year: baseYear, end_year: endYear, years: tYears,
      label_es: "IAC de mitigación (serie histórica, relativo por año)",
      note_es: "Trayectoria de la espina dorsal de mitigación del IAC (transición energética, huella de carbono, capital natural, acceso), normalizada min-max entre los 25 países dentro de cada año. La adaptación y el riesgo (proyecciones CCKP, ND-GAIN) no tienen serie histórica comparable y se excluyen de esta serie.",
      regional_mean: regionalMean,
      series: seriesOut,
      sigma: { cv_first: cvFirst, cv_last: cvLast, cv_change_pct: cvFirst ? r1(((cvLast - cvFirst) / cvFirst) * 100) : null, verdict: sigmaVerdict, series: sigmaSeries },
      beta: { slope: r3(beta.slope), r2: r3(beta.r2), n: beta.n, verdict: betaVerdict },
      movers,
    };
  }

  // Distinct financing instruments actually referenced by the region's climate
  // pilots — the "capital disponible" landscape.
  const instSeen = new Set<string>();
  const climateInstruments: any[] = [];
  for (const iso of isos) for (const p of (actionMap[iso]?.pilots ?? [])) for (const it of p.instruments) {
    if (instSeen.has(it.slug)) continue; instSeen.add(it.slug); climateInstruments.push(it);
  }
  const totPilots = new Set<string>();
  for (const iso of isos) for (const p of (actionMap[iso]?.pilots ?? [])) totPilots.add(p.slug);

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(path.join(OUT_DIR, "_index.json"), JSON.stringify({
    generated_at: new Date().toISOString(),
    title_es: "Índice de Acción Climática (IAC)",
    description_es: "Qué tan favorables son las CONDICIONES climáticas de cada país — transición energética, huella de carbono, capital natural, acceso y, ahora, adaptación y riesgo — tomando la tesis de 'México por el Clima' (la visibilidad como motor de la acción climática) y escalándola de un solo país a los 25 de la región. Índice RELATIVO entre pares: cada insumo se normaliza min-max entre los 25 países y se combina con pesos publicados. No es un pronóstico; es un diagnóstico de condiciones, falsable y trazable a fuentes primarias. El subíndice de adaptación y riesgo combina proyecciones climáticas del World Bank CCKP (CMIP6: calentamiento ΔT y días de calor extremo) con el Índice ND-GAIN (vulnerabilidad y preparación). Evita totales absolutos (capacidad MW, GEI totales) porque escalan con el tamaño del país; estos quedan como contexto citado, no como insumo del puntaje.",
    methodology_es: "IAC = Σ peso_subíndice × puntaje_subíndice. Cada subíndice = mezcla ponderada de insumos normalizados (0–100, min-max entre los 25 países). Los insumos donde 'menos es mejor' (CO₂ per cápita, estrés hídrico, vulnerabilidad, calentamiento proyectado, días de calor extremo) se invierten (100 − valor normalizado) para que 100 siempre signifique el mejor resultado climático. Si a un país le falta un insumo, el subíndice se recalcula con los disponibles (sin imputar). La 'restricción vinculante' es el subíndice con menor puntaje — el cuello de botella accionable. Pesos: transición energética 30%, huella de carbono 20%, capital natural 15%, acceso y resiliencia 15%, adaptación y riesgo 20%. El subíndice de adaptación y riesgo mezcla preparación ND-GAIN (35%), vulnerabilidad ND-GAIN (30%, invertida), calentamiento proyectado CCKP ΔT 2040–59 SSP2-4.5 (20%, invertido) y días de calor extremo >35 °C (15%, invertido) — combina exposición física al peligro con capacidad de adaptación.",
    weights: COMPONENTS.map((c) => ({ key: c.key, label_es: c.label_es, weight: c.weight })),
    n_countries: rows.length,
    sources,
    trajectory,
    climate_instruments: climateInstruments,
    records: rows,
  }, null, 2) + "\n");

  console.log(`[iac] ${rows.length} countries scored · ${sources.length} distinct datasets`);
  console.log(`[iac] conexiones: ${totPilots.size} climate pilots · ${climateInstruments.length} financing instruments referenced`);
  if (trajectory) {
    console.log(`[iac] trajectory ${trajectory.base_year}–${trajectory.end_year} · σ ${trajectory.sigma.verdict} (${trajectory.sigma.cv_change_pct}% CV) · β ${trajectory.beta.verdict} (slope ${trajectory.beta.slope}, r² ${trajectory.beta.r2}, n=${trajectory.beta.n})`);
    console.log(`[iac] fastest movers: ${trajectory.movers.slice(0, 3).map((m: any) => `${m.country_name} +${m.delta}`).join(" · ")}`);
  }
  console.log("[iac] ranking (top + bottom):");
  for (const r of [...rows.slice(0, 6), ...rows.slice(-4)]) {
    console.log(`  #${String(r.rank).padStart(2)} ${r.country_name.padEnd(20)} IAC ${r.iac}  · cuello: ${r.binding_constraint?.label_es} (${r.binding_constraint?.score})`);
  }
}

main().catch((e) => { console.error("[iac] fatal:", e); process.exit(1); });
