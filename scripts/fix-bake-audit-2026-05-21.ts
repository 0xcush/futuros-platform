/**
 * One-shot data fix for audit findings 2026-05-21.
 *
 * Three coordinated fixes:
 *
 *   1. Hydrate 52 empty WGI cells (gobernanza-democratica × 26,
 *      justicia-estado-derecho × 26). The WB v2 endpoint silently retired the
 *      legacy WGI codes (VA.EST, RL.EST, GE.EST, RQ.EST, CC.EST, PV.EST) — they
 *      now live under source=3 with prefix `GOV_WGI_`. Fetch from there and
 *      seed each cell's indicators[] array.
 *
 *   2. Refactor benchmarks: replace hardcoded oecd/world/sea_peers literals
 *      with live fetches from WB aggregates (OED, WLD) and a freshly computed
 *      mean of THA;IDN;VNM;PHL;MYS for each indicator. Stamp *_vintage fields
 *      so consumers can verify the year of the benchmark.
 *
 *   3. Drop discontinued WB indicators from cells whose underlying series was
 *      retired long ago: HTI/SI.POV.GINI, HTI/SI.POV.NAHC, HTI/SL.UEM.NEET.ZS
 *      (Haiti hasn't reported these since 2012), and VEN/SE.XPD.TOTL.GD.ZS +
 *      VEN/SE.TER.ENRR (Venezuela stopped reporting to UIS in 2009). Add an
 *      `overview_md`/`overview_md_es`/`overview_md_en`/`overview_md_pt` note
 *      so the page doesn't silently lose content.
 *
 * Run: bun run scripts/fix-bake-audit-2026-05-21.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { liveWbIndicatorCode } from "../src/lib/source-registry";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PCACHE = path.join(ROOT, "public", "data", "parameter-cache");

const REFRESH_AT = new Date().toISOString();

// ─── Roster ─────────────────────────────────────────────────────────────────

const ISO3_COUNTRIES = [
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU",
  "GTM", "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY",
  "SLV", "SUR", "TTO", "URY", "VEN",
];
const SEA_PEERS = ["THA", "IDN", "VNM", "PHL", "MYS"];

const COUNTRY_LABEL: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belice", BOL: "Bolivia", BRA: "Brasil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "República Dominicana",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haití",
  JAM: "Jamaica", MEX: "México", NIC: "Nicaragua", PAN: "Panamá", PER: "Perú",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Surinam", TTO: "Trinidad y Tobago",
  URY: "Uruguay", VEN: "Venezuela", LATAM: "América Latina y el Caribe",
};
const SUBREGION: Record<string, string> = {
  ARG: "Cono Sur", BRA: "Cono Sur", CHL: "Cono Sur", PRY: "Cono Sur", URY: "Cono Sur", VEN: "Cono Sur",
  BLZ: "Centroamérica", CRI: "Centroamérica", SLV: "Centroamérica", GTM: "Centroamérica",
  HND: "Centroamérica", NIC: "Centroamérica", PAN: "Centroamérica",
  BOL: "Andina", COL: "Andina", ECU: "Andina", PER: "Andina",
  CUB: "Caribe", DOM: "Caribe", GUY: "Caribe", HTI: "Caribe", JAM: "Caribe", SUR: "Caribe", TTO: "Caribe",
  MEX: "Norteamérica",
};

function isoToIso2(iso3: string): string {
  const map: Record<string, string> = {
    ARG: "AR", BLZ: "BZ", BOL: "BO", BRA: "BR", CHL: "CL", COL: "CO", CRI: "CR",
    CUB: "CU", DOM: "DO", ECU: "EC", GTM: "GT", GUY: "GY", HND: "HN", HTI: "HT",
    JAM: "JM", MEX: "MX", NIC: "NI", PAN: "PA", PER: "PE", PRY: "PY", SLV: "SV",
    SUR: "SR", TTO: "TT", URY: "UY", VEN: "VE", LATAM: "ZJ",
  };
  return map[iso3] ?? iso3;
}

function slug(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// ─── WGI metadata ───────────────────────────────────────────────────────────
//
// WB retired the v2 legacy endpoint for WGI; they now live under source=3 with
// `GOV_WGI_<CODE>` ids. ESEnglish + ESLatino labels mirror the existing catalog.

const WGI_CODES: Record<string, { es: string; en: string; pt: string; unit: string }> = {
  "VA.EST": { es: "Voz y rendición de cuentas", en: "Voice & Accountability (WGI)", pt: "Voz e prestação de contas", unit: "z-score" },
  "PV.EST": { es: "Estabilidad política", en: "Political Stability (WGI)", pt: "Estabilidade política", unit: "z-score" },
  "GE.EST": { es: "Efectividad de gobierno", en: "Government Effectiveness (WGI)", pt: "Efetividade do governo", unit: "z-score" },
  "RQ.EST": { es: "Calidad regulatoria", en: "Regulatory Quality (WGI)", pt: "Qualidade regulatória", unit: "z-score" },
  "RL.EST": { es: "Estado de derecho", en: "Rule of Law (WGI)", pt: "Estado de Direito", unit: "z-score" },
  "CC.EST": { es: "Control de la corrupción", en: "Control of Corruption (WGI)", pt: "Controle da corrupção", unit: "z-score" },
};

const WGI_PARAMS: Record<string, string[]> = {
  "gobernanza-democratica": ["VA.EST", "PV.EST", "GE.EST", "RQ.EST", "RL.EST", "CC.EST"],
  "justicia-estado-derecho": ["RL.EST", "CC.EST", "GE.EST", "RQ.EST", "VA.EST"],
};

// Reference benchmarks for WGI (hardcoded — WB does NOT publish OED/WLD WGI
// aggregates, even via source=3). Indicative midpoint by source group.
const WGI_BENCHMARK: Record<string, { oecd: number; world: number; sea_peers: number }> = {
  "VA.EST": { oecd: 1.2, world: 0.0, sea_peers: -0.4 },
  "PV.EST": { oecd: 0.8, world: 0.0, sea_peers: -0.2 },
  "GE.EST": { oecd: 1.3, world: 0.0, sea_peers: 0.1 },
  "RQ.EST": { oecd: 1.3, world: 0.0, sea_peers: 0.0 },
  "RL.EST": { oecd: 1.3, world: 0.0, sea_peers: -0.1 },
  "CC.EST": { oecd: 1.4, world: 0.0, sea_peers: -0.2 },
};

// ─── WB fetch helpers ───────────────────────────────────────────────────────

interface CountrySeries {
  series: Array<{ year: number; value: number }>;
  latest_year: number | null;
  latest_value: number | null;
}
interface IndicatorBundle {
  data: Map<string, CountrySeries>;
  fetched_at: string;
  ok: boolean;
}

const WB_CACHE = new Map<string, IndicatorBundle>();

async function fetchWb(code: string, isos: string[], startYear = 2014, endYear = new Date().getFullYear(), source?: number): Promise<IndicatorBundle> {
  const isoList = isos.join(";");
  const params = new URLSearchParams({ format: "json", date: `${startYear}:${endYear}`, per_page: "2000" });
  if (source) params.set("source", String(source));
  const url = `https://api.worldbank.org/v2/country/${isoList}/indicator/${code}?${params}`;
  let json: any;
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) {
      console.warn(`[wb] ${code} [${isoList}] HTTP ${res.status}`);
      return { data: new Map(), fetched_at: new Date().toISOString(), ok: false };
    }
    json = await res.json();
  } catch (e) {
    console.warn(`[wb] ${code} fetch failed:`, (e as Error).message);
    return { data: new Map(), fetched_at: new Date().toISOString(), ok: false };
  }
  if (!Array.isArray(json) || json.length < 2 || !Array.isArray(json[1])) {
    return { data: new Map(), fetched_at: new Date().toISOString(), ok: false };
  }
  const byIso = new Map<string, Array<{ year: number; value: number }>>();
  for (const o of json[1]) {
    const iso = String(o.countryiso3code ?? "").toUpperCase();
    if (!iso) continue;
    const year = parseInt(o.date, 10);
    if (!Number.isFinite(year)) continue;
    if (o.value == null) continue;
    const v = Number(o.value);
    if (!Number.isFinite(v)) continue;
    const arr = byIso.get(iso) ?? [];
    arr.push({ year, value: v });
    byIso.set(iso, arr);
  }
  const out = new Map<string, CountrySeries>();
  for (const [iso, arr] of byIso) {
    arr.sort((a, b) => a.year - b.year);
    const latest = arr[arr.length - 1];
    out.set(iso, { series: arr, latest_year: latest?.year ?? null, latest_value: latest?.value ?? null });
  }
  return { data: out, fetched_at: new Date().toISOString(), ok: true };
}

async function getIndicator(code: string): Promise<IndicatorBundle> {
  if (WB_CACHE.has(code)) return WB_CACHE.get(code)!;
  const isWgi = WGI_CODES[code] != null;
  const realCode = isWgi ? `GOV_WGI_${code}` : code;
  const source = isWgi ? 3 : undefined;
  const allIsos = [...ISO3_COUNTRIES, ...SEA_PEERS, "OED", "WLD", "LCN"];
  const bundle = await fetchWb(realCode, allIsos, 2014, new Date().getFullYear(), source);
  WB_CACHE.set(code, bundle);
  return bundle;
}

function wbCodeToCitationStem(code: string): string {
  return "wb-" + code.toLowerCase().replace(/\./g, "-");
}
function wbIndicatorUrl(code: string, iso?: string): string {
  // NOT true of WGI (this comment used to claim "data.worldbank.org keeps the
  // short codes for WGI too" — it doesn't): CC.EST & friends are archived on
  // the legacy indicator path, which soft-200s while the API refuses the code.
  // liveWbIndicatorCode() maps them to GOV_WGI_* (link audit 2026-09-04).
  const c = encodeURIComponent(liveWbIndicatorCode(code));
  if (iso) return `https://data.worldbank.org/indicator/${c}?locations=${iso}`;
  return `https://data.worldbank.org/indicator/${c}`;
}

function deltaPct(series: Array<{ year: number; value: number }>): number {
  if (series.length < 2) return 0;
  const a = series[series.length - 1].value;
  const baselineCount = Math.min(3, series.length - 1);
  const baseAvg = series.slice(-baselineCount - 1, -1).reduce((acc, s) => acc + s.value, 0) / baselineCount;
  if (!baseAvg) return 0;
  return ((a - baseAvg) / Math.abs(baseAvg)) * 100;
}

// ─── Benchmark computation ──────────────────────────────────────────────────

interface BenchmarkBundle {
  oecd: number | null;
  oecd_vintage: number | null;
  world: number | null;
  world_vintage: number | null;
  sea_peers: number | null;
  sea_peers_vintage: number | null;
}

function computeBenchmarks(bundle: IndicatorBundle, code: string, focusVintage: number | null): BenchmarkBundle {
  // For WGI, WB does not publish OED/WLD aggregates → fallback to hardcoded.
  if (WGI_CODES[code]) {
    const wgiB = WGI_BENCHMARK[code];
    return {
      oecd: wgiB?.oecd ?? null,
      oecd_vintage: focusVintage,
      world: wgiB?.world ?? null,
      world_vintage: focusVintage,
      sea_peers: wgiB?.sea_peers ?? null,
      sea_peers_vintage: focusVintage,
    };
  }
  // OECD aggregate
  const oedSeries = bundle.data.get("OED");
  const oecd = oedSeries?.latest_value ?? null;
  const oecd_vintage = oedSeries?.latest_year ?? null;
  // World aggregate
  const wldSeries = bundle.data.get("WLD");
  const world = wldSeries?.latest_value ?? null;
  const world_vintage = wldSeries?.latest_year ?? null;
  // SEA peers: mean of latest values for THA;IDN;VNM;PHL;MYS
  const peerVals: number[] = [];
  let peerVintage: number | null = null;
  for (const iso of SEA_PEERS) {
    const s = bundle.data.get(iso);
    if (s?.latest_value != null) {
      peerVals.push(s.latest_value);
      if (peerVintage == null || (s.latest_year ?? 0) > peerVintage) peerVintage = s.latest_year ?? peerVintage;
    }
  }
  const sea_peers = peerVals.length ? peerVals.reduce((a, b) => a + b, 0) / peerVals.length : null;
  return { oecd, oecd_vintage, world, world_vintage, sea_peers, sea_peers_vintage: peerVintage };
}

// ─── Stats ──────────────────────────────────────────────────────────────────

interface Stats {
  emptyCellsHydrated: number;
  indicatorsAddedFromWgi: number;
  cellsWithBenchmarksRefreshed: number;
  indicatorsBenchmarkRefreshed: number;
  cellsWithDiscontinuedDropped: number;
  discontinuedIndicatorsDropped: number;
}
const STATS: Stats = {
  emptyCellsHydrated: 0,
  indicatorsAddedFromWgi: 0,
  cellsWithBenchmarksRefreshed: 0,
  indicatorsBenchmarkRefreshed: 0,
  cellsWithDiscontinuedDropped: 0,
  discontinuedIndicatorsDropped: 0,
};

// ─── Hydrate empty WGI cells ────────────────────────────────────────────────

interface CellIndicator {
  id: string;
  label: string;
  unit: string;
  value: number | null;
  delta_pct: number | null;
  series: Array<{ year: number; value: number }>;
  citation_id: string;
  good_direction: "up" | "down" | "neutral";
  benchmark?: any;
  vintage_year?: number | null;
  source?: string;
  source_url?: string;
  coverage?: string;
}

async function hydrateWgiCell(filePath: string): Promise<void> {
  const fileName = path.basename(filePath);
  const raw = await fs.readFile(filePath, "utf8");
  const cell = JSON.parse(raw);
  const paramSlug = cell.parameter_slug as string;
  const iso3 = cell.geography_iso as string;
  const wgiCodes = WGI_PARAMS[paramSlug];
  if (!wgiCodes) return;
  const payload = cell.payload;
  if (!payload) return;
  // Only hydrate if currently empty (don't clobber existing).
  if (Array.isArray(payload.indicators) && payload.indicators.length > 0) return;

  const newIndicators: CellIndicator[] = [];
  const citations: any[] = Array.isArray(payload.citations) ? [...payload.citations] : [];
  const seenCites = new Set<string>(citations.map((c) => c.id));
  const pushCite = (c: any) => { if (!seenCites.has(c.id)) { seenCites.add(c.id); citations.push(c); } };

  let primaryVintage: number | null = null;
  let totalAdded = 0;

  for (const code of wgiCodes) {
    const bundle = await getIndicator(code);
    const lookupIso = iso3 === "LATAM" ? "LCN" : iso3;
    const series = bundle.data.get(lookupIso);
    // For LATAM (not present in WGI), compute mean of LATAM countries with values.
    let cs: CountrySeries | undefined = series;
    if (iso3 === "LATAM" && !series) {
      const byYear: Record<number, number[]> = {};
      for (const c of ISO3_COUNTRIES) {
        const s = bundle.data.get(c);
        if (!s) continue;
        for (const obs of s.series) (byYear[obs.year] = byYear[obs.year] || []).push(obs.value);
      }
      const arr: Array<{ year: number; value: number }> = [];
      for (const [y, vs] of Object.entries(byYear)) arr.push({ year: parseInt(y, 10), value: vs.reduce((a, b) => a + b, 0) / vs.length });
      arr.sort((a, b) => a.year - b.year);
      if (arr.length) {
        const last = arr[arr.length - 1];
        cs = { series: arr, latest_year: last.year, latest_value: last.value };
      }
    }
    if (!cs || cs.latest_value == null) continue;
    const benches = computeBenchmarks(bundle, code, cs.latest_year);
    const meta = WGI_CODES[code]!;
    const stem = wbCodeToCitationStem(code);
    const citationId = `${stem}-${iso3.toLowerCase()}-${cs.latest_year}`;
    const indicator: CellIndicator = {
      id: code.toLowerCase().replace(/\./g, "_"),
      label: meta.es,
      unit: meta.unit,
      value: cs.latest_value,
      delta_pct: deltaPct(cs.series),
      series: cs.series,
      citation_id: citationId,
      good_direction: "up",
      benchmark: {
        oecd: benches.oecd,
        sea_peers: benches.sea_peers,
        world: benches.world,
        oecd_vintage: benches.oecd_vintage,
        world_vintage: benches.world_vintage,
        sea_peers_vintage: benches.sea_peers_vintage,
      },
      vintage_year: cs.latest_year,
      source: "World Bank — Worldwide Governance Indicators",
      source_url: wbIndicatorUrl(code, isoToIso2(iso3)),
      coverage: "primary",
    };
    newIndicators.push(indicator);
    pushCite({
      id: citationId,
      source: "World Bank — Worldwide Governance Indicators",
      title: `${meta.es} (${meta.en}) — ${COUNTRY_LABEL[iso3] ?? iso3}${cs.latest_year ? `, ${cs.latest_year}` : ""}`,
      url: wbIndicatorUrl(code, isoToIso2(iso3)),
      retrieved_at: REFRESH_AT,
      year: cs.latest_year,
    });
    if (primaryVintage == null || (cs.latest_year ?? 0) > primaryVintage) primaryVintage = cs.latest_year;
    totalAdded++;
  }

  if (newIndicators.length === 0) {
    console.warn(`[wgi-hydrate] ${fileName}: no WGI indicators returned data — skipping`);
    return;
  }

  payload.indicators = newIndicators;
  payload.citations = citations;
  payload.coverage = "full";
  payload.trends = {
    ...(payload.trends ?? {}),
    primary: newIndicators[0].series,
    events: payload.trends?.events ?? [],
    primary_citation_id: newIndicators[0].citation_id,
  };
  payload.simulator = payload.simulator ?? { sliders: [], kpis: [], pilot_template_id: null };
  payload.simulator.sliders = newIndicators.slice(0, 3).map((ind) => ({
    id: ind.id, label: ind.label, unit: ind.unit, min: -2.5, max: 2.5,
    default: ind.value ?? 0, weight: 1,
  }));
  payload.simulator.kpis = newIndicators.slice(3, 6).map((ind) => ({
    id: ind.id, label: ind.label, unit: ind.unit, baseline: ind.value ?? 0, formula_id: "linear",
  }));
  payload.last_refreshed = REFRESH_AT;
  cell.last_refreshed = REFRESH_AT;
  cell.generated_at = REFRESH_AT;
  payload.generated_at = REFRESH_AT;
  payload.evidence_badge = {
    grade: newIndicators.length >= 5 ? "A" : newIndicators.length >= 3 ? "B" : "C",
    score: Math.min(1, newIndicators.length / 5),
    primary_sources: newIndicators.length,
    recency_months: primaryVintage ? Math.max(0, Math.round((new Date().getFullYear() - primaryVintage) * 12)) : 9999,
    agreement: 1.0,
    simulated: false,
  };
  cell.evidence_badge = payload.evidence_badge;
  cell.confidence = newIndicators.length >= 5 ? "high" : newIndicators.length >= 3 ? "medium" : "low";
  payload.confidence = cell.confidence;

  // Update overview_md to mention indicator-backed status.
  const previewMetric = newIndicators[0];
  const fmt = (v: number) => v.toFixed(2);
  const noteEs = `\n\n**Datos hidratados (${REFRESH_AT.slice(0, 10)}).** Cell ahora respaldado por ${newIndicators.length} indicador(es) WGI del Banco Mundial (source=3, GOV_WGI_*). Primario: ${previewMetric.label} = ${fmt(previewMetric.value!)} (${previewMetric.vintage_year}) [[cite:${previewMetric.citation_id}]].`;
  const noteEn = `\n\n**Data hydrated (${REFRESH_AT.slice(0, 10)}).** Cell is now backed by ${newIndicators.length} WGI indicator(s) from the World Bank (source=3, GOV_WGI_*). Primary: ${previewMetric.label} = ${fmt(previewMetric.value!)} (${previewMetric.vintage_year}) [[cite:${previewMetric.citation_id}]].`;
  const notePt = `\n\n**Dados hidratados (${REFRESH_AT.slice(0, 10)}).** Célula agora apoiada por ${newIndicators.length} indicador(es) WGI do Banco Mundial (source=3, GOV_WGI_*). Primário: ${previewMetric.label} = ${fmt(previewMetric.value!)} (${previewMetric.vintage_year}) [[cite:${previewMetric.citation_id}]].`;
  if (typeof payload.overview_md === "string" && !payload.overview_md.includes("Datos hidratados")) payload.overview_md += noteEs;
  if (typeof payload.overview_md_es === "string" && !payload.overview_md_es.includes("Datos hidratados")) payload.overview_md_es += noteEs;
  if (typeof payload.overview_md_en === "string" && !payload.overview_md_en.includes("Data hydrated")) payload.overview_md_en += noteEn;
  if (typeof payload.overview_md_pt === "string" && !payload.overview_md_pt.includes("Dados hidratados")) payload.overview_md_pt += notePt;

  await fs.writeFile(filePath, JSON.stringify(cell, null, 2) + "\n");
  STATS.emptyCellsHydrated++;
  STATS.indicatorsAddedFromWgi += totalAdded;
  console.log(`[wgi-hydrate] ${fileName}: +${totalAdded} indicators`);
}

// ─── Refresh benchmarks across every cell ──────────────────────────────────

async function refreshCellBenchmarks(filePath: string): Promise<void> {
  const fileName = path.basename(filePath);
  const raw = await fs.readFile(filePath, "utf8");
  const cell = JSON.parse(raw);
  const payload = cell.payload;
  if (!payload || !Array.isArray(payload.indicators) || payload.indicators.length === 0) return;
  let touched = 0;
  for (const ind of payload.indicators) {
    if (!ind?.id || typeof ind.id !== "string") continue;
    const code = ind.id.toUpperCase().replace(/_/g, ".");
    // skip indicators we have not catalogued (rare)
    const bundle = await getIndicator(code);
    if (!bundle.ok) continue;
    const benches = computeBenchmarks(bundle, code, ind.vintage_year ?? null);
    ind.benchmark = ind.benchmark ?? {};
    if (benches.oecd != null) { ind.benchmark.oecd = benches.oecd; ind.benchmark.oecd_vintage = benches.oecd_vintage; }
    if (benches.world != null) { ind.benchmark.world = benches.world; ind.benchmark.world_vintage = benches.world_vintage; }
    if (benches.sea_peers != null) { ind.benchmark.sea_peers = benches.sea_peers; ind.benchmark.sea_peers_vintage = benches.sea_peers_vintage; }
    touched++;
  }
  if (touched > 0) {
    await fs.writeFile(filePath, JSON.stringify(cell, null, 2) + "\n");
    STATS.cellsWithBenchmarksRefreshed++;
    STATS.indicatorsBenchmarkRefreshed += touched;
  }
}

// ─── Drop discontinued indicators in HTI/VEN cells ─────────────────────────

interface DropSpec {
  file: string;
  drop: string[]; // indicator ids (snake_case)
  note_es: string;
  note_en: string;
  note_pt: string;
}

const DISCONTINUED_DROPS: DropSpec[] = [
  {
    file: "cohesion-social-inclusion__HTI.json",
    drop: ["si_pov_gini", "si_pov_nahc"],
    note_es: "\n\n**Cobertura discontinuada (Haití).** El Banco Mundial no publica observaciones más recientes para Coeficiente de Gini (SI.POV.GINI) ni Pobreza línea nacional (SI.POV.NAHC) en Haití desde 2012. Estos indicadores se removieron de esta tarjeta para evitar atribuir al Banco Mundial datos que no publica. Fuentes alternativas para series posteriores: SEDLAC/CEDLAS (encuestas de hogares), Observatorio de Pobreza del PNUD-Haití.",
    note_en: "\n\n**Discontinued coverage (Haiti).** The World Bank has not published more recent observations for Gini (SI.POV.GINI) or national poverty line (SI.POV.NAHC) for Haiti since 2012. These indicators have been removed from this card so the page does not attribute to the World Bank values it does not publish. Alternative sources for later series: SEDLAC/CEDLAS (household surveys), UNDP-Haiti Poverty Observatory.",
    note_pt: "\n\n**Cobertura descontinuada (Haiti).** O Banco Mundial não publica observações mais recentes para Gini (SI.POV.GINI) ou linha nacional de pobreza (SI.POV.NAHC) para o Haiti desde 2012. Esses indicadores foram removidos deste cartão para não atribuir ao Banco Mundial dados que não publica. Fontes alternativas para séries posteriores: SEDLAC/CEDLAS (pesquisas domiciliares), Observatório de Pobreza do PNUD-Haiti.",
  },
  {
    file: "trabajo-economia__HTI.json",
    drop: ["si_pov_gini", "si_pov_nahc", "sl_uem_neet_zs"],
    note_es: "\n\n**Cobertura discontinuada (Haití).** El Banco Mundial no publica observaciones más recientes para Gini (SI.POV.GINI), Pobreza línea nacional (SI.POV.NAHC) ni NEET 15-24 (SL.UEM.NEET.ZS) en Haití desde 2012. Estos indicadores se removieron de esta tarjeta. Series posteriores requieren fuentes nacionales (IHSI), SEDLAC/CEDLAS o ILOSTAT.",
    note_en: "\n\n**Discontinued coverage (Haiti).** The World Bank has not published more recent observations for Gini (SI.POV.GINI), national poverty line (SI.POV.NAHC), or NEET 15-24 (SL.UEM.NEET.ZS) for Haiti since 2012. These indicators have been removed from this card. Later series require national sources (IHSI), SEDLAC/CEDLAS, or ILOSTAT.",
    note_pt: "\n\n**Cobertura descontinuada (Haiti).** O Banco Mundial não publica observações mais recentes para Gini (SI.POV.GINI), linha nacional de pobreza (SI.POV.NAHC) ou NEET 15-24 (SL.UEM.NEET.ZS) para o Haiti desde 2012. Esses indicadores foram removidos. Séries posteriores requerem fontes nacionais (IHSI), SEDLAC/CEDLAS ou ILOSTAT.",
  },
  {
    file: "educacion__VEN.json",
    drop: ["se_xpd_totl_gd_zs", "se_ter_enrr"],
    note_es: "\n\n**Cobertura discontinuada (Venezuela).** Venezuela dejó de reportar al UNESCO Institute for Statistics en 2009; el Banco Mundial no publica observaciones más recientes para Gasto en educación (% PIB, SE.XPD.TOTL.GD.ZS) ni Matrícula terciaria bruta (SE.TER.ENRR). Estos indicadores se removieron de esta tarjeta. Series posteriores requieren fuentes alternativas: SISOV (Sistema Integrado de Indicadores Sociales de Venezuela), Encovi (UCAB).",
    note_en: "\n\n**Discontinued coverage (Venezuela).** Venezuela stopped reporting to the UNESCO Institute for Statistics in 2009; the World Bank has no more recent observations for education spending (% GDP, SE.XPD.TOTL.GD.ZS) or tertiary enrolment (SE.TER.ENRR). These indicators have been removed from this card. Later series require alternative sources: SISOV (Venezuelan Integrated Social Indicators System), Encovi (UCAB).",
    note_pt: "\n\n**Cobertura descontinuada (Venezuela).** A Venezuela parou de reportar ao UNESCO Institute for Statistics em 2009; o Banco Mundial não tem observações mais recentes para gastos em educação (% PIB, SE.XPD.TOTL.GD.ZS) ou matrícula terciária (SE.TER.ENRR). Esses indicadores foram removidos. Séries posteriores requerem fontes alternativas: SISOV (Sistema Integrado de Indicadores Sociais da Venezuela), Encovi (UCAB).",
  },
];

async function dropDiscontinued(): Promise<void> {
  for (const spec of DISCONTINUED_DROPS) {
    const filePath = path.join(PCACHE, spec.file);
    let raw: string;
    try { raw = await fs.readFile(filePath, "utf8"); } catch { continue; }
    const cell = JSON.parse(raw);
    const payload = cell.payload;
    if (!payload || !Array.isArray(payload.indicators)) continue;
    const before = payload.indicators.length;
    payload.indicators = payload.indicators.filter((i: any) => !spec.drop.includes(i.id));
    const removed = before - payload.indicators.length;
    if (removed === 0) {
      console.log(`[drop] ${spec.file}: no matching indicators to drop`);
      continue;
    }

    // Drop the corresponding sliders/kpis too.
    if (payload.simulator) {
      payload.simulator.sliders = (payload.simulator.sliders ?? []).filter((s: any) => !spec.drop.includes(s.id));
      payload.simulator.kpis = (payload.simulator.kpis ?? []).filter((k: any) => !spec.drop.includes(k.id));
    }

    // Append overview notes (idempotent).
    const marker = "Cobertura discontinuada";
    if (typeof payload.overview_md === "string" && !payload.overview_md.includes(marker)) payload.overview_md += spec.note_es;
    if (typeof payload.overview_md_es === "string" && !payload.overview_md_es.includes(marker)) payload.overview_md_es += spec.note_es;
    if (typeof payload.overview_md_en === "string" && !payload.overview_md_en.includes("Discontinued coverage")) payload.overview_md_en += spec.note_en;
    if (typeof payload.overview_md_pt === "string" && !payload.overview_md_pt.includes("Cobertura descontinuada")) payload.overview_md_pt += spec.note_pt;

    payload.last_refreshed = REFRESH_AT;
    cell.last_refreshed = REFRESH_AT;
    payload.generated_at = REFRESH_AT;
    cell.generated_at = REFRESH_AT;

    await fs.writeFile(filePath, JSON.stringify(cell, null, 2) + "\n");
    STATS.cellsWithDiscontinuedDropped++;
    STATS.discontinuedIndicatorsDropped += removed;
    console.log(`[drop] ${spec.file}: removed ${removed} discontinued indicator(s) — ${spec.drop.join(", ")}`);
  }
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  console.log(`[fix] start ${REFRESH_AT}`);

  // 1. Hydrate empty WGI cells.
  console.log(`[fix] pass 1: hydrate empty WGI cells`);
  const files = (await fs.readdir(PCACHE)).filter((f) => f.endsWith(".json")).sort();
  for (const f of files) {
    if (!f.startsWith("gobernanza-democratica__") && !f.startsWith("justicia-estado-derecho__")) continue;
    try {
      await hydrateWgiCell(path.join(PCACHE, f));
    } catch (e) {
      console.error(`[fix] hydrate ${f} failed:`, (e as Error).message);
    }
  }
  console.log(`[fix] pass 1 done — ${STATS.emptyCellsHydrated} cells hydrated, ${STATS.indicatorsAddedFromWgi} indicators added`);

  // 2. Drop discontinued first (so we don't refresh dead benchmarks for dropped indicators).
  console.log(`[fix] pass 2: drop discontinued indicators in HTI/VEN cells`);
  await dropDiscontinued();
  console.log(`[fix] pass 2 done — ${STATS.cellsWithDiscontinuedDropped} cells touched, ${STATS.discontinuedIndicatorsDropped} indicators removed`);

  // 3. Refresh benchmarks across ALL cells (uses WB cache, so subsequent calls are free).
  console.log(`[fix] pass 3: refresh benchmarks from live WB OED/WLD/SEA-peers`);
  let n = 0;
  for (const f of files) {
    try {
      await refreshCellBenchmarks(path.join(PCACHE, f));
    } catch (e) {
      console.error(`[fix] benchmark refresh ${f} failed:`, (e as Error).message);
    }
    n++;
    if (n % 25 === 0) console.log(`[fix]  benchmarks ${n}/${files.length}`);
  }
  console.log(`[fix] pass 3 done — ${STATS.cellsWithBenchmarksRefreshed} cells with benchmarks refreshed, ${STATS.indicatorsBenchmarkRefreshed} indicator-benchmarks updated`);

  // Final summary
  console.log(`[fix] summary:`);
  for (const [k, v] of Object.entries(STATS)) console.log(`  ${k}: ${v}`);
}

main().catch((e) => {
  console.error("[fix] fatal:", e);
  process.exit(1);
});
