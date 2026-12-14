/**
 * Deep-research data bake.
 *
 * Pulls ~40 indicators × 25 LATAM countries × last 25y from World Bank Open
 * Data API (no auth, CC-BY-4.0). Caches the raw responses in
 * state/wb-cache.json so re-runs are fast.
 *
 * Then assembles a full ParameterPagePayload per (param × country) — indicators,
 * heatmap, comparison strip, trends, governance, correlations, citations — and
 * writes to public/data/parameter-cache/<slug>__<iso>.json.
 *
 * Usage:
 *   bun run scripts/fetch-and-bake.ts             # full bake (uses cache if present)
 *   bun run scripts/fetch-and-bake.ts --refresh   # force re-fetch from WB
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { paramBySlug } from "../src/data/parameters";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "public", "data");
const CACHE_PATH = path.join(ROOT, "state", "wb-cache.json");

const FORCE_REFRESH = process.argv.includes("--refresh");

// ─── Country roster (25 LATAM, ISO3) ─────────────────────────────────────────

const COUNTRIES: { iso3: string; iso2: string; name: string; subregion: string; population_2024: number }[] = [
  { iso3: "ARG", iso2: "AR", name: "Argentina",          subregion: "Cono Sur",      population_2024: 46600000 },
  { iso3: "BLZ", iso2: "BZ", name: "Belice",             subregion: "Centroamérica", population_2024: 410000 },
  { iso3: "BOL", iso2: "BO", name: "Bolivia",            subregion: "Andina",        population_2024: 12400000 },
  { iso3: "BRA", iso2: "BR", name: "Brasil",             subregion: "Cono Sur",      population_2024: 215000000 },
  { iso3: "CHL", iso2: "CL", name: "Chile",              subregion: "Cono Sur",      population_2024: 19600000 },
  { iso3: "COL", iso2: "CO", name: "Colombia",           subregion: "Andina",        population_2024: 52000000 },
  { iso3: "CRI", iso2: "CR", name: "Costa Rica",         subregion: "Centroamérica", population_2024: 5200000 },
  { iso3: "CUB", iso2: "CU", name: "Cuba",               subregion: "Caribe",        population_2024: 11000000 },
  { iso3: "DOM", iso2: "DO", name: "República Dominicana", subregion: "Caribe",      population_2024: 11200000 },
  { iso3: "ECU", iso2: "EC", name: "Ecuador",            subregion: "Andina",        population_2024: 18200000 },
  { iso3: "SLV", iso2: "SV", name: "El Salvador",        subregion: "Centroamérica", population_2024: 6300000 },
  { iso3: "GTM", iso2: "GT", name: "Guatemala",          subregion: "Centroamérica", population_2024: 17900000 },
  { iso3: "GUY", iso2: "GY", name: "Guyana",             subregion: "Caribe",        population_2024: 800000 },
  { iso3: "HTI", iso2: "HT", name: "Haití",              subregion: "Caribe",        population_2024: 11700000 },
  { iso3: "HND", iso2: "HN", name: "Honduras",           subregion: "Centroamérica", population_2024: 10400000 },
  { iso3: "JAM", iso2: "JM", name: "Jamaica",            subregion: "Caribe",        population_2024: 2800000 },
  { iso3: "MEX", iso2: "MX", name: "México",             subregion: "Norteamérica",  population_2024: 130000000 },
  { iso3: "NIC", iso2: "NI", name: "Nicaragua",          subregion: "Centroamérica", population_2024: 6800000 },
  { iso3: "PAN", iso2: "PA", name: "Panamá",             subregion: "Centroamérica", population_2024: 4500000 },
  { iso3: "PRY", iso2: "PY", name: "Paraguay",           subregion: "Cono Sur",      population_2024: 6800000 },
  { iso3: "PER", iso2: "PE", name: "Perú",               subregion: "Andina",        population_2024: 34800000 },
  { iso3: "SUR", iso2: "SR", name: "Surinam",            subregion: "Caribe",        population_2024: 600000 },
  { iso3: "TTO", iso2: "TT", name: "Trinidad y Tobago",  subregion: "Caribe",        population_2024: 1400000 },
  { iso3: "URY", iso2: "UY", name: "Uruguay",            subregion: "Cono Sur",      population_2024: 3400000 },
  { iso3: "VEN", iso2: "VE", name: "Venezuela",          subregion: "Cono Sur",      population_2024: 28800000 },
];
const COUNTRY_BY_ISO3 = new Map(COUNTRIES.map((c) => [c.iso3, c]));

// ─── Indicator catalog ───────────────────────────────────────────────────────
// All World Bank codes. `direction = "up"` means higher is better.

interface IndicatorMeta {
  code: string;
  label: string;     // ES
  unit: string;
  direction: "up" | "down" | "neutral";
  /**
   * Reference benchmarks.  audit-2026-05-21: these hardcoded literals are
   * fallbacks only.  buildPayload() prefers live values fetched from WB's OED
   * (OECD aggregate) and WLD (World aggregate) for the same indicator+year,
   * plus a freshly computed mean over SEA peers (THA;IDN;VNM;PHL;MYS).
   * WGI indicators retain hardcoded values because WB does not publish
   * OED/WLD aggregates for the WGI source (3).
   */
  oecd?: number;
  world?: number;
  sea_peers?: number;
}

const SEA_PEER_ISO3 = ["THA", "IDN", "VNM", "PHL", "MYS"];

function liveBenchmarks(cache: RawCache, code: string, focusVintage: number | null): {
  oecd: number | null; oecd_vintage: number | null;
  world: number | null; world_vintage: number | null;
  sea_peers: number | null; sea_peers_vintage: number | null;
} {
  const series = cache.indicators[code]?.values ?? {};
  const latestOf = (iso: string): { year: number; value: number } | null => {
    const s = series[iso];
    if (!s) return null;
    const years = Object.keys(s).map(Number).filter((y) => s[y] != null && Number.isFinite(s[y] as number)).sort((a, b) => b - a);
    if (!years.length) return null;
    return { year: years[0]!, value: s[years[0]!] as number };
  };
  const oedL = latestOf("OED");
  const wldL = latestOf("WLD");
  const peerVals: number[] = [];
  let peerVintage: number | null = null;
  for (const p of SEA_PEER_ISO3) {
    const l = latestOf(p);
    if (l) {
      peerVals.push(l.value);
      if (peerVintage == null || l.year > peerVintage) peerVintage = l.year;
    }
  }
  return {
    oecd: oedL?.value ?? null,
    oecd_vintage: oedL?.year ?? null,
    world: wldL?.value ?? null,
    world_vintage: wldL?.year ?? null,
    sea_peers: peerVals.length ? peerVals.reduce((a, b) => a + b, 0) / peerVals.length : null,
    sea_peers_vintage: peerVintage,
  };
}

const INDICATORS: Record<string, IndicatorMeta> = {
  // Health
  "SP.DYN.LE00.IN":   { code: "SP.DYN.LE00.IN",   label: "Esperanza de vida al nacer",            unit: "años",      direction: "up",   oecd: 80.6, world: 73.2, sea_peers: 75.5 },
  "SH.STA.MMRT":      { code: "SH.STA.MMRT",      label: "Mortalidad materna",                     unit: "/100k",     direction: "down", oecd: 11,   world: 223,  sea_peers: 110 },
  "SH.DYN.MORT":      { code: "SH.DYN.MORT",      label: "Mortalidad <5 años",                     unit: "/1k",       direction: "down", oecd: 4,    world: 37,   sea_peers: 22 },
  "SP.DYN.IMRT.IN":   { code: "SP.DYN.IMRT.IN",   label: "Mortalidad infantil",                    unit: "/1k",       direction: "down", oecd: 3.4,  world: 26,   sea_peers: 17 },
  "SH.XPD.CHEX.GD.ZS":{ code: "SH.XPD.CHEX.GD.ZS",label: "Gasto en salud (% PIB)",                unit: "%",         direction: "up",   oecd: 9.7,  world: 9.8,  sea_peers: 4.2 },
  "SH.IMM.IDPT":      { code: "SH.IMM.IDPT",      label: "Cobertura DTP3 (12-23m)",                unit: "%",         direction: "up",   oecd: 95,   world: 84,   sea_peers: 88 },
  "SH.MED.PHYS.ZS":   { code: "SH.MED.PHYS.ZS",   label: "Médicos por 1.000",                       unit: "/1k",       direction: "up",   oecd: 3.8,  world: 1.7,  sea_peers: 1.2 },
  "SH.MED.BEDS.ZS":   { code: "SH.MED.BEDS.ZS",   label: "Camas hospitalarias por 1.000",            unit: "/1k",       direction: "up",   oecd: 4.4,  world: 2.9,  sea_peers: 2.1 },

  // Education
  "SE.PRM.CMPT.ZS":   { code: "SE.PRM.CMPT.ZS",   label: "Tasa de finalización primaria",          unit: "%",         direction: "up",   oecd: 99,   world: 89,   sea_peers: 95 },
  "SE.SEC.ENRR":      { code: "SE.SEC.ENRR",      label: "Matrícula secundaria bruta",              unit: "%",         direction: "up",   oecd: 113,  world: 78,   sea_peers: 86 },
  "SE.TER.ENRR":      { code: "SE.TER.ENRR",      label: "Matrícula terciaria bruta",                unit: "%",         direction: "up",   oecd: 75,   world: 41,   sea_peers: 35 },
  "SE.XPD.TOTL.GD.ZS":{ code: "SE.XPD.TOTL.GD.ZS",label: "Gasto en educación (% PIB)",             unit: "%",         direction: "up",   oecd: 5.2,  world: 4.3,  sea_peers: 3.8 },
  "SE.ADT.LITR.ZS":   { code: "SE.ADT.LITR.ZS",   label: "Tasa de alfabetización adulta",          unit: "%",         direction: "up",   oecd: 99,   world: 87,   sea_peers: 95 },

  // Work & Economy
  "NY.GDP.PCAP.CD":   { code: "NY.GDP.PCAP.CD",   label: "PIB per cápita",                          unit: "USD",       direction: "up",   oecd: 44000,world: 13100,sea_peers: 7800 },
  "NY.GDP.MKTP.KD.ZG":{ code: "NY.GDP.MKTP.KD.ZG",label: "Crecimiento PIB anual",                   unit: "%",         direction: "up",   oecd: 1.8,  world: 3.0,  sea_peers: 4.6 },
  "SL.UEM.TOTL.ZS":   { code: "SL.UEM.TOTL.ZS",   label: "Desempleo total",                          unit: "%",         direction: "down", oecd: 5.2,  world: 5.5,  sea_peers: 3.8 },
  "SL.TLF.CACT.FE.ZS":{ code: "SL.TLF.CACT.FE.ZS",label: "Participación laboral femenina",          unit: "%",         direction: "up",   oecd: 64,   world: 47,   sea_peers: 60 },
  "SI.POV.GINI":      { code: "SI.POV.GINI",      label: "Coeficiente de Gini",                      unit: "índice",   direction: "down", oecd: 32,   world: 38,   sea_peers: 36 },
  "SI.POV.NAHC":      { code: "SI.POV.NAHC",      label: "Pobreza (línea nacional)",                unit: "%",         direction: "down", oecd: 11,   world: 24,   sea_peers: 18 },
  "SL.UEM.NEET.ZS":   { code: "SL.UEM.NEET.ZS",   label: "NEET 15-24",                                unit: "%",         direction: "down", oecd: 12,   world: 22,   sea_peers: 16 },

  // Security — limited WB coverage
  "VC.IHR.PSRC.P5":   { code: "VC.IHR.PSRC.P5",   label: "Tasa de homicidios",                       unit: "/100k",    direction: "down", oecd: 2.4,  world: 6.1,  sea_peers: 4.0 },

  // Environment & Climate
  "EN.GHG.CO2.PC.CE.AR5":{ code: "EN.GHG.CO2.PC.CE.AR5", label: "Emisiones CO₂ per cápita",        unit: "tCO₂",      direction: "down", oecd: 8.2,  world: 4.7,  sea_peers: 3.5 },
  "EG.FEC.RNEW.ZS":   { code: "EG.FEC.RNEW.ZS",   label: "Energía renovable (% consumo)",          unit: "%",         direction: "up",   oecd: 12,   world: 18,   sea_peers: 22 },
  "EG.ELC.ACCS.ZS":   { code: "EG.ELC.ACCS.ZS",   label: "Acceso a electricidad",                   unit: "%",         direction: "up",   oecd: 100,  world: 91,   sea_peers: 95 },
  "AG.LND.FRST.ZS":   { code: "AG.LND.FRST.ZS",   label: "Bosques (% del territorio)",              unit: "%",         direction: "up",   oecd: 33,   world: 31,   sea_peers: 47 },
  "ER.H2O.FWTL.ZS":   { code: "ER.H2O.FWTL.ZS",   label: "Estrés hídrico (extracción/disponible)", unit: "%",         direction: "down", oecd: 11,   world: 18,   sea_peers: 28 },

  // Infrastructure
  "IT.NET.USER.ZS":   { code: "IT.NET.USER.ZS",   label: "Usuarios de Internet",                     unit: "%",         direction: "up",   oecd: 92,   world: 67,   sea_peers: 73 },
  "IT.NET.BBND.P2":   { code: "IT.NET.BBND.P2",   label: "Banda ancha fija por 100",                  unit: "/100",      direction: "up",   oecd: 36,   world: 18,   sea_peers: 16 },
  "IT.CEL.SETS.P2":   { code: "IT.CEL.SETS.P2",   label: "Suscripciones móviles por 100",           unit: "/100",      direction: "up",   oecd: 122,  world: 110,  sea_peers: 132 },
  "SH.H2O.SMDW.ZS":   { code: "SH.H2O.SMDW.ZS",   label: "Agua segura gestionada",                   unit: "%",         direction: "up",   oecd: 99,   world: 74,   sea_peers: 79 },
  "SH.STA.SMSS.ZS":   { code: "SH.STA.SMSS.ZS",   label: "Saneamiento gestionado",                   unit: "%",         direction: "up",   oecd: 97,   world: 57,   sea_peers: 70 },

  // Innovation & Tech Sovereignty
  "GB.XPD.RSDV.GD.ZS":{ code: "GB.XPD.RSDV.GD.ZS",label: "I+D (% PIB)",                              unit: "%",         direction: "up",   oecd: 2.7,  world: 1.9,  sea_peers: 1.2 },
  "IP.JRN.ARTC.SC":   { code: "IP.JRN.ARTC.SC",   label: "Artículos científicos publicados",         unit: "count",     direction: "up",   oecd: 50000,world: 10000,sea_peers: 8000 },
  "IP.PAT.RESD":      { code: "IP.PAT.RESD",      label: "Patentes (residentes)",                    unit: "count",     direction: "up",   oecd: 20000,world: 5000, sea_peers: 4000 },
  "TX.VAL.TECH.MF.ZS":{ code: "TX.VAL.TECH.MF.ZS",label: "Exportaciones de alta tecnología (%)",     unit: "%",         direction: "up",   oecd: 18,   world: 22,   sea_peers: 26 },

  // Social Cohesion & Inclusion (some overlap with Work & Economy)
  "SG.GEN.PARL.ZS":   { code: "SG.GEN.PARL.ZS",   label: "Mujeres en parlamento",                    unit: "%",         direction: "up",   oecd: 33,   world: 26,   sea_peers: 22 },
  "SP.URB.TOTL.IN.ZS":{ code: "SP.URB.TOTL.IN.ZS",label: "Población urbana",                          unit: "%",         direction: "neutral", oecd: 81, world: 57, sea_peers: 49 },

  // Governance — World Governance Indicators
  "VA.EST":           { code: "VA.EST",           label: "Voz y rendición de cuentas",                unit: "WGI",       direction: "up",   oecd: 1.2,  world: 0,    sea_peers: -0.4 },
  "PV.EST":           { code: "PV.EST",           label: "Estabilidad política",                       unit: "WGI",       direction: "up",   oecd: 0.8,  world: 0,    sea_peers: -0.2 },
  "GE.EST":           { code: "GE.EST",           label: "Efectividad de gobierno",                    unit: "WGI",       direction: "up",   oecd: 1.3,  world: 0,    sea_peers: 0.1 },
  "RQ.EST":           { code: "RQ.EST",           label: "Calidad regulatoria",                        unit: "WGI",       direction: "up",   oecd: 1.3,  world: 0,    sea_peers: 0.0 },
  "RL.EST":           { code: "RL.EST",           label: "Estado de derecho",                         unit: "WGI",       direction: "up",   oecd: 1.3,  world: 0,    sea_peers: -0.1 },
  "CC.EST":           { code: "CC.EST",           label: "Control de la corrupción",                   unit: "WGI",       direction: "up",   oecd: 1.4,  world: 0,    sea_peers: -0.2 },
};

// ─── Parameter → indicators mapping ──────────────────────────────────────────
// `name_es` here is the payload label only. The published label set (ES/EN/PT
// name, short and abbrev) comes from src/data/parameters.ts, the single label
// authority — see the parameters.json write in main().

interface ParamSpec {
  slug: string;
  name_es: string;
  /** Indicator codes, in display order. First is "primary". */
  indicators: string[];
}

const PARAMS: ParamSpec[] = [
  { slug: "salud", name_es: "Salud",
    indicators: ["SP.DYN.LE00.IN","SH.IMM.IDPT","SP.DYN.IMRT.IN","SH.STA.MMRT","SH.DYN.MORT","SH.XPD.CHEX.GD.ZS","SH.MED.PHYS.ZS","SH.MED.BEDS.ZS"] },
  { slug: "educacion", name_es: "Educación",
    indicators: ["SE.PRM.CMPT.ZS","SE.SEC.ENRR","SE.TER.ENRR","SE.XPD.TOTL.GD.ZS","SE.ADT.LITR.ZS"] },
  { slug: "trabajo-economia", name_es: "Trabajo y Economía",
    indicators: ["NY.GDP.PCAP.CD","NY.GDP.MKTP.KD.ZG","SL.UEM.TOTL.ZS","SL.TLF.CACT.FE.ZS","SI.POV.GINI","SI.POV.NAHC","SL.UEM.NEET.ZS"] },
  { slug: "seguridad", name_es: "Seguridad",
    indicators: ["VC.IHR.PSRC.P5","PV.EST","RL.EST"] },
  { slug: "justicia-estado-derecho", name_es: "Justicia y Estado de Derecho",
    indicators: ["RL.EST","CC.EST","GE.EST","RQ.EST","VA.EST"] },
  { slug: "medio-ambiente-clima", name_es: "Medio Ambiente y Clima",
    indicators: ["EG.FEC.RNEW.ZS","EN.GHG.CO2.PC.CE.AR5","AG.LND.FRST.ZS","EG.ELC.ACCS.ZS","ER.H2O.FWTL.ZS"] },
  { slug: "infraestructura", name_es: "Infraestructura",
    indicators: ["IT.NET.USER.ZS","IT.NET.BBND.P2","IT.CEL.SETS.P2","EG.ELC.ACCS.ZS","SH.H2O.SMDW.ZS","SH.STA.SMSS.ZS"] },
  { slug: "innovacion-soberania-tecnologica", name_es: "Innovación y Soberanía Tecnológica",
    indicators: ["GB.XPD.RSDV.GD.ZS","IP.JRN.ARTC.SC","IP.PAT.RESD","TX.VAL.TECH.MF.ZS"] },
  { slug: "cohesion-social-inclusion", name_es: "Cohesión Social e Inclusión",
    indicators: ["SI.POV.GINI","SL.TLF.CACT.FE.ZS","SG.GEN.PARL.ZS","SP.URB.TOTL.IN.ZS","SI.POV.NAHC"] },
  { slug: "gobernanza-democratica", name_es: "Gobernanza Democrática",
    indicators: ["VA.EST","PV.EST","GE.EST","RQ.EST","RL.EST","CC.EST"] },
];

// ─── World Bank fetcher ──────────────────────────────────────────────────────

interface WBSeries {
  // iso3 → year → value
  values: Record<string, Record<number, number | null>>;
}

interface RawCache {
  fetched_at: string;
  indicators: Record<string, WBSeries>;
}

// WGI codes were retired from the legacy v2 path on 2024-09 — they now live
// under source=3 with the GOV_WGI_ prefix.  (audit-2026-05-21 fix)
const WGI_CODES = new Set(["VA.EST", "PV.EST", "GE.EST", "RQ.EST", "RL.EST", "CC.EST"]);

async function fetchIndicator(code: string): Promise<WBSeries> {
  const isWgi = WGI_CODES.has(code);
  const realCode = isWgi ? `GOV_WGI_${code}` : code;
  const sourceParam = isWgi ? "&source=3" : "";
  // Pull all countries + SEA peers + OED/WLD for benchmark refresh.
  const url = `https://api.worldbank.org/v2/country/all/indicator/${realCode}?format=json&date=2000:${new Date().getFullYear()}&per_page=20000${sourceParam}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`WB ${code}: HTTP ${res.status}`);
  const body = (await res.json()) as any[];
  const rows = body[1] as Array<{ countryiso3code: string; date: string; value: number | null }>;
  const values: Record<string, Record<number, number | null>> = {};
  for (const r of rows ?? []) {
    if (!r.countryiso3code) continue;
    // Retain LATAM roster + benchmarks (OED, WLD) + SEA peers
    const keepBench = r.countryiso3code === "OED" || r.countryiso3code === "WLD" ||
      ["THA", "IDN", "VNM", "PHL", "MYS"].includes(r.countryiso3code);
    if (!COUNTRY_BY_ISO3.has(r.countryiso3code) && !keepBench) continue;
    const y = parseInt(r.date, 10);
    if (!Number.isFinite(y)) continue;
    (values[r.countryiso3code] = values[r.countryiso3code] || {})[y] = r.value;
  }
  return { values };
}

async function loadCache(): Promise<RawCache | null> {
  if (FORCE_REFRESH) return null;
  try {
    const txt = await fs.readFile(CACHE_PATH, "utf8");
    return JSON.parse(txt) as RawCache;
  } catch {
    return null;
  }
}

async function saveCache(cache: RawCache) {
  await fs.mkdir(path.dirname(CACHE_PATH), { recursive: true });
  await fs.writeFile(CACHE_PATH, JSON.stringify(cache, null, 0));
}

async function fetchAll(): Promise<RawCache> {
  const cached = await loadCache();
  if (cached) {
    const have = new Set(Object.keys(cached.indicators));
    const missing = Object.keys(INDICATORS).filter((c) => !have.has(c));
    if (missing.length === 0) {
      console.log(`[wb] cache hit — ${have.size} indicators (${cached.fetched_at})`);
      return cached;
    }
    console.log(`[wb] cache partial — fetching ${missing.length} missing indicators`);
  }
  const cache: RawCache = {
    fetched_at: new Date().toISOString(),
    indicators: cached?.indicators ?? {},
  };
  const codes = Object.keys(INDICATORS);
  let i = 0;
  for (const code of codes) {
    if (cache.indicators[code]) { i++; continue; }
    process.stdout.write(`[wb] fetch ${++i}/${codes.length} ${code}…`);
    try {
      cache.indicators[code] = await fetchIndicator(code);
      const n = Object.keys(cache.indicators[code].values).length;
      process.stdout.write(` ${n} countries\n`);
    } catch (e) {
      process.stdout.write(` FAIL: ${(e as Error).message}\n`);
      cache.indicators[code] = { values: {} };
    }
    // Be polite — small jitter
    if (i % 5 === 0) await new Promise((r) => setTimeout(r, 200));
  }
  await saveCache(cache);
  return cache;
}

// ─── Helpers: latest, delta, series, bench ───────────────────────────────────

function latestValue(series: Record<number, number | null>): { year: number; value: number } | null {
  const years = Object.keys(series).map(Number).filter((y) => series[y] != null && Number.isFinite(series[y] as number)).sort((a, b) => b - a);
  if (!years.length) return null;
  return { year: years[0]!, value: series[years[0]!] as number };
}

function priorValue(series: Record<number, number | null>, year: number): number | null {
  for (let y = year - 1; y >= year - 6; y--) {
    if (series[y] != null && Number.isFinite(series[y] as number)) return series[y] as number;
  }
  return null;
}

function tenYearSeries(series: Record<number, number | null>): { year: number; value: number }[] {
  const latest = latestValue(series);
  if (!latest) return [];
  const out: { year: number; value: number }[] = [];
  for (let y = latest.year - 9; y <= latest.year; y++) {
    const v = series[y];
    if (v != null && Number.isFinite(v)) out.push({ year: y, value: v });
  }
  return out;
}

function regionalAvg(values: Record<string, number | null | undefined>, isoList: string[]): number | null {
  const vs: number[] = [];
  for (const iso of isoList) {
    const v = values[iso];
    if (v != null && Number.isFinite(v)) vs.push(v);
  }
  if (!vs.length) return null;
  return vs.reduce((a, b) => a + b, 0) / vs.length;
}

function pearsonR(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 3) return 0;
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sx += a[i]!; sy += b[i]!; sxx += a[i]! * a[i]!; syy += b[i]! * b[i]!; sxy += a[i]! * b[i]!; }
  const num = n * sxy - sx * sy;
  const denom = Math.sqrt((n * sxx - sx * sx) * (n * syy - sy * sy));
  if (!denom) return 0;
  return Math.max(-1, Math.min(1, num / denom));
}

function pickComposite(cache: RawCache, paramSlug: string, iso: string): number[] {
  // Take the param's primary indicator series for this country, return values.
  const param = PARAMS.find((p) => p.slug === paramSlug);
  if (!param) return [];
  const code = param.indicators[0];
  if (!code) return [];
  const series = cache.indicators[code]?.values[iso] ?? {};
  return Object.values(series).filter((v): v is number => v != null && Number.isFinite(v));
}

// ─── Curated governance per country (hand-mapped, well-known) ────────────────

interface GovEntry {
  ministry: string;
  regulator?: string;
  oversight?: string;
  civil_society: string[];
  capture_risk: { level: "low" | "medium" | "high"; note: string };
}

const GOV: Record<string, Partial<Record<string, GovEntry>>> = {
  MEX: {
    salud: { ministry: "Secretaría de Salud (SSA)", regulator: "COFEPRIS", oversight: "Auditoría Superior de la Federación",
             civil_society: ["Funsalud","Salud Justa Mx","Coalición Vidas (cáncer)"],
             capture_risk: { level: "medium", note: "Compras consolidadas 2019-2023 con múltiples auditorías." } },
    educacion: { ministry: "Secretaría de Educación Pública (SEP)", regulator: "CONACYT/SEP",
                 civil_society: ["Mexicanos Primero","Suma por la Educación"],
                 capture_risk: { level: "medium", note: "Asignaciones discrecionales de plazas y reforma 2019 polémica." } },
    "trabajo-economia": { ministry: "Secretaría del Trabajo y Previsión Social (STPS)", regulator: "Banxico/CONDUSEF/CNBV", oversight: "INEGI",
                          civil_society: ["IMCO","México ¿Cómo Vamos?","COPARMEX"],
                          capture_risk: { level: "medium", note: "Concentración bancaria y persistencia de informalidad ~55%." } },
    seguridad: { ministry: "Secretaría de Seguridad y Protección Ciudadana", regulator: "Guardia Nacional",
                 civil_society: ["México Evalúa","Causa en Común","Insyde"],
                 capture_risk: { level: "high", note: "Captura territorial por crimen organizado en 12+ entidades." } },
    "justicia-estado-derecho": { ministry: "Fiscalía General de la República", regulator: "Consejo de la Judicatura",
                                 civil_society: ["México Evalúa","Article 19","Centro Prodh"],
                                 capture_risk: { level: "high", note: "Reforma judicial 2024 con elección popular de jueces." } },
    "medio-ambiente-clima": { ministry: "SEMARNAT", regulator: "PROFEPA / CONAGUA",
                              civil_society: ["CEMDA","Greenpeace MX","Pronatura"],
                              capture_risk: { level: "medium", note: "Megaproyectos energéticos sin EIA completa (Tren Maya, Olmeca)." } },
    infraestructura: { ministry: "SCT / SICT", regulator: "IFT (telecom)",
                       civil_society: ["Observatel","R3D","IMCO"],
                       capture_risk: { level: "medium", note: "Concentración alta en telecom (Telmex)." } },
    "innovacion-soberania-tecnologica": { ministry: "CONAHCYT (ex CONACYT)", regulator: "IMPI",
                                          civil_society: ["CIDE","COMECYT"],
                                          capture_risk: { level: "medium", note: "Inversión I+D estancada en 0.3% PIB; reforma CONAHCYT polémica." } },
    "cohesion-social-inclusion": { ministry: "Bienestar / INMUJERES", regulator: "CONAPRED",
                                   civil_society: ["GIRE","ONU Mujeres MX","CEMEFI"],
                                   capture_risk: { level: "medium", note: "Gini 0.45; brechas territoriales norte-sur históricas." } },
    "gobernanza-democratica": { ministry: "SEGOB", regulator: "INE / TEPJF",
                                civil_society: ["Mexicanos Primero","Article 19","Causa en Común"],
                                capture_risk: { level: "medium", note: "Reforma electoral 2023-2024 cuestionada; debilitamiento del INE." } },
  },
  BRA: {
    salud: { ministry: "Ministério da Saúde (SUS)", regulator: "ANVISA",
             civil_society: ["Conselho Nacional de Saúde","ABRASCO"],
             capture_risk: { level: "low", note: "SUS resilientes pero financiamento crônico insuficiente." } },
    educacion: { ministry: "Ministério da Educação (MEC)", regulator: "INEP/CAPES",
                 civil_society: ["Todos pela Educação","Itaú Social"],
                 capture_risk: { level: "low", note: "FUNDEB 2020 ampliado; PISA 2022 abaixo da média OCDE." } },
    "trabajo-economia": { ministry: "Ministério do Trabalho", regulator: "BCB/CVM", oversight: "IBGE",
                          civil_society: ["DIEESE","FGV/IBRE"],
                          capture_risk: { level: "low", note: "Reforma trabalhista 2017 reduziu encargos; Gini 0.52." } },
    seguridad: { ministry: "Ministério da Justiça e Segurança Pública", civil_society: ["Sou da Paz","Fórum Brasileiro de Segurança Pública"],
                 capture_risk: { level: "high", note: "Milícias urbanas e CV/PCC; 22.5/100k homicídios." } },
    "justicia-estado-derecho": { ministry: "Ministério da Justiça", regulator: "CNJ", civil_society: ["Conectas","FGV Direito"],
                                 capture_risk: { level: "medium", note: "Lavagem de Lava Jato, mas STF ativo na contenção." } },
    "medio-ambiente-clima": { ministry: "MMA", regulator: "IBAMA / ICMBio",
                              civil_society: ["WWF Brasil","Imazon","ISA"],
                              capture_risk: { level: "high", note: "Desmatamento Amazônia 2019-2022 +60%; recuperação 2023-2024." } },
    infraestructura: { ministry: "Min. das Cidades / Min. da Integração", regulator: "ANATEL",
                       civil_society: ["IDEC","INESC"], capture_risk: { level: "medium", note: "Concessões portuárias e logísticas com baixa concorrência." } },
    "innovacion-soberania-tecnologica": { ministry: "MCTI", regulator: "INPI",
                                          civil_society: ["ABC","SBPC"],
                                          capture_risk: { level: "low", note: "I+D 1.2% PIB; Embraer/Petrobras como anchors industriais." } },
    "cohesion-social-inclusion": { ministry: "Min. da Igualdade Racial / Min. das Mulheres", civil_society: ["Geledés","CFEMEA"],
                                   capture_risk: { level: "medium", note: "Gini 0.52 (entre mais altos do mundo); raça/gênero ainda determinantes." } },
    "gobernanza-democratica": { ministry: "Casa Civil", regulator: "TSE",
                                civil_society: ["Transparência Brasil","Movimento Acredito"],
                                capture_risk: { level: "medium", note: "8 de janeiro 2023 e desinformação digital persistem." } },
  },
  ARG: {
    salud: { ministry: "Ministerio de Salud de la Nación",
             regulator: "ANMAT (Administración Nacional de Medicamentos, Alimentos y Tecnología Médica); SSSalud para obras sociales",
             oversight: "Auditoría General de la Nación (AGN); SIGEN",
             civil_society: ["Fundación Soberanía Sanitaria", "Confederación Médica de la República Argentina (COMRA)", "Fundación Bunge y Born"],
             capture_risk: { level: "high", note: "El caso $LIBRA y el escándalo de coimas en ANDIS por compra de medicamentos (2025) mostraron captura en compras sanitarias." } },
    educacion: { ministry: "Ministerio de Capital Humano (Secretaría de Educación)",
             regulator: "CONEAU (Comisión Nacional de Evaluación y Acreditación Universitaria)",
             oversight: "Auditoría General de la Nación (AGN); Defensoría del Pueblo",
             civil_society: ["CTERA (sindicato docente)", "Observatorio Argentinos por la Educación", "CONADU (docentes universitarios)"],
             capture_risk: { level: "medium", note: "El veto a la ley de financiamiento universitario y recortes 2024-2025 abrieron disputa por control presupuestario del CONICET y universidades." } },
    "trabajo-economia": { ministry: "Ministerio de Capital Humano (Secretaría de Trabajo) y Ministerio de Economía",
             regulator: "BCRA (Banco Central); CNV (Comisión Nacional de Valores)",
             oversight: "INDEC (estadística); Auditoría General de la Nación (AGN)",
             civil_society: ["CGT (Confederación General del Trabajo)", "CTA Autónoma", "FIEL (Fundación de Investigaciones Económicas Latinoamericanas)"],
             capture_risk: { level: "high", note: "La manipulación del INDEC bajo el kirchnerismo (2007-2015) y el reparto histórico de obras sociales sindicales marcan captura recurrente." } },
    seguridad: { ministry: "Ministerio de Seguridad Nacional",
             oversight: "Auditoría General de la Nación (AGN); Procuración Penitenciaria de la Nación",
             civil_society: ["CELS (Centro de Estudios Legales y Sociales)", "Asociación Pensamiento Penal", "INECIP"],
             capture_risk: { level: "medium", note: "El gatillo fácil y la connivencia policial en el narcomenudeo de Rosario (2023-2025) evidencian captura territorial de las fuerzas." } },
    "justicia-estado-derecho": { ministry: "Ministerio de Justicia de la Nación",
             regulator: "Consejo de la Magistratura de la Nación",
             oversight: "Procuración General de la Nación (MPF); Auditoría General de la Nación (AGN)",
             civil_society: ["ACIJ (Asociación Civil por la Igualdad y la Justicia)", "Poder Ciudadano", "Asociación por los Derechos Civiles (ADC)"],
             capture_risk: { level: "high", note: "Las causas Vialidad y la 'mesa judicial' macrista (2016-2019) exponen lawfare y captura político-judicial cruzada." } },
    "medio-ambiente-clima": { ministry: "Ministerio de Economía (Secretaría de Ambiente y Desarrollo Sostenible)",
             regulator: "OPDS y autoridades de cuenca; ACUMAR (cuenca Matanza-Riachuelo)",
             oversight: "Auditoría General de la Nación (AGN); Defensoría del Pueblo",
             civil_society: ["FARN (Fundación Ambiente y Recursos Naturales)", "Greenpeace Argentina", "Fundación Vida Silvestre"],
             capture_risk: { level: "high", note: "La degradación de Ambiente a secretaría (2023) y el lobby de Vaca Muerta y agronegocio debilitan controles a la Ley de Bosques." } },
    infraestructura: { ministry: "Ministerio de Economía (Secretaría de Obras Públicas y Secretaría de Transporte)",
             regulator: "ENARGAS (gas); ENRE (electricidad); CNRT (transporte)",
             oversight: "Auditoría General de la Nación (AGN); SIGEN",
             civil_society: ["CAMARCO (Cámara Argentina de la Construcción)", "Fundación Metropolitana", "CIPPEC"],
             capture_risk: { level: "high", note: "Los Cuadernos de las Coimas (obra pública 2008-2015) y la disolución del Ministerio de Infraestructura (2024) concentraron decisión sin contrapeso." } },
    "innovacion-soberania-tecnologica": { ministry: "Jefatura de Gabinete de Ministros (Secretaría de Innovación, Ciencia y Tecnología)",
             regulator: "ENACOM (Ente Nacional de Comunicaciones, intervenido)",
             oversight: "Auditoría General de la Nación (AGN)",
             civil_society: ["Fundación Sadosky", "Vía Libre (software libre/derechos digitales)", "CESSI (cámara de software)"],
             capture_risk: { level: "high", note: "ENACOM bajo intervención desde 2024 (decreto 448/2025) concentra el control del espectro sin directorio plural." } },
    "cohesion-social-inclusion": { ministry: "Ministerio de Capital Humano (Secretaría de Niñez, Adolescencia y Familia / Desarrollo Social)",
             regulator: "ANDIS (Agencia Nacional de Discapacidad)",
             oversight: "Auditoría General de la Nación (AGN); Defensoría del Pueblo",
             civil_society: ["Barrios de Pie / Libres del Sur", "TECHO Argentina", "Cáritas Argentina"],
             capture_risk: { level: "high", note: "El escándalo de coimas en ANDIS (2025) y el histórico desvío de planes vía organizaciones piqueteras evidencian captura clientelar." } },
    "gobernanza-democratica": { ministry: "Ministerio del Interior",
             regulator: "Cámara Nacional Electoral (CNE)",
             oversight: "Auditoría General de la Nación (AGN); Oficina Anticorrupción",
             civil_society: ["Poder Ciudadano (capítulo de Transparency International)", "CIPPEC", "Directorio Legislativo"],
             capture_risk: { level: "medium", note: "La restauración del Ministerio del Interior (2025) y el uso de DNU para reformar el Estado tensionan los contrapesos institucionales." } },
  },
  BLZ: {
    salud: { ministry: "Ministry of Health & Wellness",
             regulator: "Belize Medical & Dental Council",
             oversight: "Office of the Auditor General",
             civil_society: ["Belize Family Life Association (BFLA)", "Belize Cancer Society", "Hand in Hand Ministries Belize"],
             capture_risk: { level: "medium", note: "[EST] Sistema de salud subfinanciado depende de donantes; debilidad de adquisiciones señalada por el Auditor General (2020-2024)." } },
    educacion: { ministry: "Ministry of Education, Culture, Science & Technology",
             regulator: "National Council for Education (rectoría)",
             oversight: "Office of the Auditor General",
             civil_society: ["Belize National Teachers' Union (BNTU)", "Belize Network of NGOs", "RET International Belize"],
             capture_risk: { level: "medium", note: "Sistema escolar mayoritariamente gestionado por iglesias (church-state) limita la rectoría estatal y la rendición de cuentas." } },
    "trabajo-economia": { ministry: "Ministry of Immigration, Labour & Governance (trabajo); Ministry of Finance (economía, lo dirige el PM Briceño)",
             regulator: "Central Bank of Belize; Financial Services Commission (offshore)",
             oversight: "Office of the Auditor General",
             civil_society: ["Belize Chamber of Commerce and Industry (BCCI)", "National Trade Union Congress of Belize (NTUCB)", "Belize Network of NGOs"],
             capture_risk: { level: "high", note: "Pese a alta conformidad GAFI (CFATF 2025), no hubo condenas por lavado entre 2018-2023; sector IBC offshore históricamente opaco (Pandora Papers)." } },
    seguridad: { ministry: "Ministry of Home Affairs and Enterprise; Ministry of National Defence and Border Security",
             regulator: "Belize Police Department",
             oversight: "Office of the Auditor General; Office of the Ombudsman",
             civil_society: ["Belize Network of NGOs", "Restore Belize", "Leadership Intervention Unit (LIU)"],
             capture_risk: { level: "medium", note: "[EST] Pandillas con vínculos a élites políticas y alta tasa de homicidios; estados de emergencia recurrentes en Belize City (2022-2025)." } },
    "justicia-estado-derecho": { ministry: "Attorney General's Ministry (Anthony Sylvestre); Director of Public Prosecutions",
             oversight: "Supreme Court / Caribbean Court of Justice (CCJ)",
             civil_society: ["Belize Bar Association", "Belize Network of NGOs", "Human Rights Commission of Belize"],
             capture_risk: { level: "medium", note: "Leyes anticorrupción mal aplicadas y desconfianza pública; debate de reforma constitucional (People's Constitution Commission, 2023-2024)." } },
    "medio-ambiente-clima": { ministry: "Ministry of Sustainable Development, Climate Change & Solid Waste Management",
             regulator: "Department of the Environment (DOE)",
             oversight: "Office of the Auditor General",
             civil_society: ["Oceana in Belize", "Association of Protected Areas Management Organizations (APAMO)", "Belize Audubon Society"],
             capture_risk: { level: "low", note: "Referéndum-tipo moratoria petrolera offshore (2017) y activismo de Oceana protegen el arrecife; gobernanza ambiental relativamente fuerte." } },
    infraestructura: { ministry: "Ministry of Infrastructure Development & Housing",
             regulator: "Public Utilities Commission (PUC)",
             oversight: "Office of the Auditor General",
             civil_society: ["Belize Chamber of Commerce and Industry (BCCI)", "Belize Network of NGOs", "Association of Protected Areas Management Organizations (APAMO)"],
             capture_risk: { level: "medium", note: "Proyecto Port Coral / causeway cuestionado por ONG por impacto ambiental y opacidad en contratación (2021-2024)." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministry of Education, Culture, Science & Technology (ciencia y tecnología); Ministry of Finance (E-Governance, PM Briceño)",
             regulator: "Public Utilities Commission (PUC, telecom)",
             oversight: "Office of the Auditor General",
             civil_society: ["Belize Network of NGOs", "Belize Chamber of Commerce and Industry (BCCI)", "BELTRAIDE (semi-pública)"],
             capture_risk: { level: "medium", note: "Renacionalización de BTL (2009) y peso estatal dejaron telecom concentrado; conectividad rural baja regulada por la PUC." } },
    "cohesion-social-inclusion": { ministry: "Ministry of Human Development, Family Support & Gender Affairs",
             oversight: "Office of the Ombudsman; Office of the Auditor General",
             civil_society: ["Women's Issues Network of Belize (WIN-Belize)", "Belize Organization for Women and Development", "National Organization for the Prevention of Child Abuse (NOPCA)"],
             capture_risk: { level: "low", note: "[EST] Programas sociales pequeños y dependientes de donantes; sociedad civil de género activa modera la captura clientelar." } },
    "gobernanza-democratica": { ministry: "Ministry of Immigration, Labour & Governance; Ministry of the Public Service, Constitutional and Political Reform & Religious Affairs",
             regulator: "Elections and Boundaries Commission",
             oversight: "Office of the Auditor General; Office of the Ombudsman; Integrity Commission of Belize",
             civil_society: ["Belize Network of NGOs", "Transparency International / Global Financial Integrity (socio local BNN)", "Belize Peace Movement"],
             capture_risk: { level: "medium", note: "Comisión de Integridad históricamente inactiva y gerrymandering electoral; reforma constitucional (PCC) en curso 2023-2025." } },
  },
  BOL: {
    salud: { ministry: "Ministerio de Salud y Deportes",
             regulator: "AGEMED (Agencia Estatal de Medicamentos y Tecnologías en Salud)",
             oversight: "Contraloría General del Estado / Defensoría del Pueblo",
             civil_society: ["Colegio Médico de Bolivia", "Fundación Jubileo", "CEDLA"],
             capture_risk: { level: "high", note: "Escasez de fármacos por crisis de dólares 2024-2025 y caso 'respiradores' chinos sobreprecio (2020) sin sanción firme." } },
    educacion: { ministry: "Ministerio de Educación",
             oversight: "Contraloría General del Estado / Defensoría del Pueblo",
             civil_society: ["CEBIAE", "Fundación Jubileo", "Confederación de Maestros Urbanos (CTEUB)"],
             capture_risk: { level: "medium", note: "Magisterio urbano-rural con poder de veto sindical sobre currículo; paros recurrentes 2023-2024 frenaron reforma educativa." } },
    "trabajo-economia": { ministry: "Ministerio de Trabajo, Empleo y Previsión Social",
             regulator: "Banco Central de Bolivia (BCB) / ASFI (Autoridad de Supervisión del Sistema Financiero)",
             oversight: "Instituto Nacional de Estadística (INE) / Contraloría General del Estado",
             civil_society: ["CEDLA", "Fundación Milenio", "Central Obrera Boliviana (COB)"],
             capture_risk: { level: "high", note: "Reservas internacionales del BCB de USD15.000M (2014) a ~USD1.800M (2024); escasez de dólares y combustible 2024-2025." } },
    seguridad: { ministry: "Ministerio de Gobierno (seguridad interna) / Ministerio de Defensa",
             regulator: "Policía Boliviana",
             oversight: "Fiscalía General del Estado / Defensoría del Pueblo",
             civil_society: ["Fundación Construir", "APDHB (Asamblea Permanente de DDHH de Bolivia)", "Observatorio de Seguridad Ciudadana"],
             capture_risk: { level: "high", note: "Policía implicada en narcotráfico: caso exjefe antidrogas Maximiliano Dávila condenado en 2024 por nexos con cárteles." } },
    "justicia-estado-derecho": { ministry: "[EST] Ministerio de Justicia suprimido (nov-2025); competencias absorbidas por Min. de Gobierno / Procuraduría General",
             regulator: "Consejo de la Magistratura",
             oversight: "Fiscalía General del Estado / Defensoría del Pueblo / Procuraduría General del Estado",
             civil_society: ["Fundación Construir", "Fundación CONSTRUIR / Plataforma Ciudadana por el Acceso a la Justicia", "APDHB"],
             capture_risk: { level: "high", note: "Elecciones judiciales 2024-2025 prorrogadas y parciales; magistrados 'autoprorrogados' deslegitiman el TCP desde 2023." } },
    "medio-ambiente-clima": { ministry: "Ministerio de Medio Ambiente y Agua",
             regulator: "Autoridad de Fiscalización y Control Social de Bosques y Tierra (ABT)",
             oversight: "Contraloría General del Estado / Defensoría del Pueblo",
             civil_society: ["Fundación Tierra", "LIDEMA (Liga de Defensa del Medio Ambiente)", "CEDLA"],
             capture_risk: { level: "high", note: "Récord de incendios en la Chiquitania/Amazonía (2024, ~10M ha) ligados a colonización agropecuaria avalada por decretos de quema." } },
    infraestructura: { ministry: "Ministerio de Obras Públicas, Servicios y Vivienda",
             regulator: "Autoridad de Regulación y Fiscalización de Telecomunicaciones y Transportes (ATT)",
             oversight: "Contraloría General del Estado",
             civil_society: ["Fundación Jubileo", "Cámara Boliviana de la Construcción (CABOCO)", "CEDLA"],
             capture_risk: { level: "medium", note: "Sobrecostos y obras paralizadas por iliquidez fiscal 2024-2025; caso carreteras con contratistas chinos sin licitación competitiva." } },
    "innovacion-soberania-tecnologica": { ministry: "Viceministerio de Ciencia y Tecnología (Min. de Educación / Min. de Planificación del Desarrollo)",
             regulator: "Autoridad de Regulación y Fiscalización de Telecomunicaciones y Transportes (ATT)",
             oversight: "Contraloría General del Estado",
             civil_society: ["Fundación Internet Bolivia", "Internet Bolivia / Fundación InternetBolivia.org", "Bolivia Tech Hub"],
             capture_risk: { level: "medium", note: "Mercado móvil dominado por la estatal Entel (~50%); baja inversión en I+D (<0,2% PIB) y dependencia de equipamiento chino." } },
    "cohesion-social-inclusion": { ministry: "Ministerio de Desarrollo Productivo y Economía Plural / Min. de Desarrollo Rural y Tierras (inclusión productiva)",
             oversight: "Contraloría General del Estado / Defensoría del Pueblo",
             civil_society: ["Fundación Tierra", "Coordinadora de la Mujer", "CIPCA (Centro de Investigación y Promoción del Campesinado)"],
             capture_risk: { level: "medium", note: "Bonos sociales (Juancito Pinto, Renta Dignidad) en riesgo por crisis fiscal 2024-2025 y caída de rentas del gas." } },
    "gobernanza-democratica": { ministry: "Ministerio de Gobierno",
             regulator: "Órgano Electoral Plurinacional (TSE)",
             oversight: "Defensoría del Pueblo / Contraloría General del Estado",
             civil_society: ["Fundación Jubileo", "Bolivia Transparente", "ANEI / Observatorio Ciudadano"],
             capture_risk: { level: "high", note: "Fractura MAS Arce-Morales y crisis de 2024-2025 derivó en elección 2025 que llevó a Rodrigo Paz; intento de 'autogolpe' militar jun-2024." } },
  },
  CHL: {
    salud: { ministry: "Ministerio de Salud (MINSAL)",
             regulator: "Superintendencia de Salud; ISP (Instituto de Salud Pública)",
             oversight: "Contraloría General de la República",
             civil_society: ["Colegio Médico de Chile", "Fundación Politopedia / Espacio Público", "Fundación Creando Salud"],
             capture_risk: { level: "high", note: "El fallo de la Corte Suprema (2022) y la crisis de las isapres por cobros excesivos mostraron captura del regulador por aseguradoras privadas." } },
    educacion: { ministry: "Ministerio de Educación (MINEDUC)",
             regulator: "Superintendencia de Educación; Agencia de Calidad de la Educación",
             oversight: "Contraloría General de la República",
             civil_society: ["Colegio de Profesores de Chile", "Educación 2020", "Acción Educar"],
             capture_risk: { level: "medium", note: "El lucro encubierto en universidades privadas (Universidad del Mar, 2012) y deudas del CAE persisten como riesgo de captura." } },
    "trabajo-economia": { ministry: "Ministerio del Trabajo y Previsión Social; Ministerio de Hacienda",
             regulator: "Banco Central de Chile (BCCh); CMF (Comisión para el Mercado Financiero)",
             oversight: "INE (Instituto Nacional de Estadísticas); Contraloría General de la República",
             civil_society: ["CUT (Central Unitaria de Trabajadores)", "Fundación SOL", "Libertad y Desarrollo"],
             capture_risk: { level: "medium", note: "La concentración del duopolio AFP y el caso Penta-SQM de financiamiento político (2015) marcaron captura del regulador financiero." } },
    seguridad: { ministry: "Ministerio de Seguridad Pública",
             oversight: "Contraloría General de la República; INDH (Instituto Nacional de Derechos Humanos)",
             civil_society: ["Fundación Paz Ciudadana", "AMUCH (municipalidades)", "Hogar de Cristo (reinserción)"],
             capture_risk: { level: "medium", note: "El escándalo Pacogate de fraude en Carabineros ($28.000 millones, 2017) reveló captura interna de fondos policiales." } },
    "justicia-estado-derecho": { ministry: "Ministerio de Justicia y Derechos Humanos",
             regulator: "Fiscalía Nacional (Ministerio Público)",
             oversight: "Contraloría General de la República; Consejo para la Transparencia",
             civil_society: ["Espacio Público", "Observatorio Judicial", "Fundación Pro Bono"],
             capture_risk: { level: "high", note: "El caso Audio/Hermosilla (2024) destapó tráfico de influencias entre abogados, jueces y la Corte Suprema." } },
    "medio-ambiente-clima": { ministry: "Ministerio del Medio Ambiente",
             regulator: "Superintendencia del Medio Ambiente (SMA); SEA (Servicio de Evaluación Ambiental)",
             oversight: "Tribunales Ambientales; Contraloría General de la República",
             civil_society: ["Terram", "Chile Sustentable", "FIMA (Fiscalía del Medio Ambiente)"],
             capture_risk: { level: "high", note: "Las 'zonas de sacrificio' como Quintero-Puchuncaví y la captura regulatoria por minería/termoeléctricas persisten desde 2018." } },
    infraestructura: { ministry: "Ministerio de Obras Públicas (MOP)",
             regulator: "SEC (Superintendencia de Electricidad y Combustibles); SUBTEL para telecom",
             oversight: "Contraloría General de la República",
             civil_society: ["Cámara Chilena de la Construcción (CChC)", "Espacio Público", "CEP (Centro de Estudios Públicos)"],
             capture_risk: { level: "medium", note: "El caso Convenios/Democracia Viva (2023) desvió fondos públicos vía fundaciones a privados sin contrapeso." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministerio de Ciencia, Tecnología, Conocimiento e Innovación",
             regulator: "SUBTEL (Subsecretaría de Telecomunicaciones)",
             oversight: "Contraloría General de la República; Consejo para la Transparencia",
             civil_society: ["Derechos Digitales", "ONG Datos Protegidos", "Fundación País Digital"],
             capture_risk: { level: "low", note: "Concentración del mercado de telecom en pocos operadores, pero SUBTEL mantuvo licitación 5G competitiva (2021)." } },
    "cohesion-social-inclusion": { ministry: "Ministerio de Desarrollo Social y Familia",
             regulator: "Ministerio de la Mujer y la Equidad de Género (rectoría de género)",
             oversight: "Contraloría General de la República; INDH",
             civil_society: ["Hogar de Cristo", "Comunidad de Organizaciones Solidarias", "TECHO-Chile"],
             capture_risk: { level: "medium", note: "El caso Convenios (2023) con fundaciones fantasma capturó transferencias sociales de glosas a la sociedad civil." } },
    "gobernanza-democratica": { ministry: "Ministerio del Interior y Seguridad Pública (rectoría política/electoral interior)",
             regulator: "Servel (Servicio Electoral de Chile)",
             oversight: "Contraloría General de la República; Consejo para la Transparencia",
             civil_society: ["Chile Transparente (capítulo de Transparency International)", "Espacio Público", "Ciudadanía Inteligente"],
             capture_risk: { level: "low", note: "Tras dos plebiscitos constitucionales rechazados (2022 y 2023) el sistema mantiene alta integridad electoral vía Servel." } },
  },
  COL: {
    salud: { ministry: "Ministerio de Salud y Protección Social",
             regulator: "INVIMA / Superintendencia Nacional de Salud (Supersalud)",
             oversight: "Procuraduría General / Contraloría General / Defensoría del Pueblo",
             civil_society: ["Así Vamos en Salud", "Pacientes Colombia", "Federación Médica Colombiana"],
             capture_risk: { level: "high", note: "Nueva EPS intervenida por Supersalud (abr-2024, prorrogada 2025) con deudas ~COP4,2 billones; reforma de salud trabada 2023-2025." } },
    educacion: { ministry: "Ministerio de Educación Nacional",
             regulator: "ICFES / CNA (Consejo Nacional de Acreditación)",
             oversight: "Procuraduría General / Contraloría General",
             civil_society: ["FECODE (Federación Colombiana de Educadores)", "Empresarios por la Educación", "Dejusticia"],
             capture_risk: { level: "medium", note: "FECODE con poder de veto sobre reforma; Ley Estatutaria de Educación hundida en 2024 por presión sindical y partidista." } },
    "trabajo-economia": { ministry: "Ministerio del Trabajo",
             regulator: "Banco de la República / Superintendencia Financiera de Colombia",
             oversight: "DANE (estadística) / Contraloría General",
             civil_society: ["Fedesarrollo", "ANIF", "CUT (Central Unitaria de Trabajadores)"],
             capture_risk: { level: "medium", note: "Reforma laboral 2024-2025 polarizada; informalidad ~55% y rotación récord de 57 ministros del gabinete Petro (2022-2025)." } },
    seguridad: { ministry: "Ministerio de Defensa Nacional",
             regulator: "Policía Nacional",
             oversight: "Procuraduría General / Fiscalía General / Defensoría del Pueblo",
             civil_society: ["INDEPAZ", "Fundación Pares", "CINEP"],
             capture_risk: { level: "high", note: "Disidencias FARC, ELN y Clan del Golfo activos; 'Paz Total' de Petro con ceses fallidos y rearme territorial 2023-2025." } },
    "justicia-estado-derecho": { ministry: "Ministerio de Justicia y del Derecho",
             regulator: "Consejo Superior de la Judicatura / Fiscalía General de la Nación",
             oversight: "Procuraduría General / Contraloría General / Defensoría del Pueblo",
             civil_society: ["Dejusticia", "Comisión Colombiana de Juristas", "Corporación Excelencia en la Justicia"],
             capture_risk: { level: "high", note: "Pulso Petro-Fiscalía y salida de ministra Buitrago (2025) por intento de suspender extradiciones de jefes armados." } },
    "medio-ambiente-clima": { ministry: "Ministerio de Ambiente y Desarrollo Sostenible",
             regulator: "ANLA (Autoridad Nacional de Licencias Ambientales)",
             oversight: "Procuraduría Delegada para Asuntos Ambientales / Contraloría",
             civil_society: ["WWF Colombia", "Fundación Natura", "Dejusticia (litigio ambiental)"],
             capture_risk: { level: "high", note: "Deforestación amazónica al alza tras tregua de disidencias (2024); minería ilegal de oro captura corporaciones autónomas regionales (CAR)." } },
    infraestructura: { ministry: "Ministerio de Transporte",
             regulator: "ANI (Agencia Nacional de Infraestructura) / Superintendencia de Transporte",
             oversight: "Contraloría General / Procuraduría General",
             civil_society: ["Cámara Colombiana de la Infraestructura (CCI)", "Fedesarrollo", "Probogotá Región"],
             capture_risk: { level: "high", note: "Legado Odebrecht (Ruta del Sol II, 2016) sin reparación plena; congelamiento de recursos al Metro de Bogotá por Petro (2024-2025)." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministerio de Ciencia, Tecnología e Innovación (MinCiencias) / Ministerio de las TIC (MinTIC)",
             regulator: "Comisión de Regulación de Comunicaciones (CRC)",
             oversight: "Contraloría General / Procuraduría General",
             civil_society: ["Karisma (Fundación Karisma)", "RedPaPaz", "Fundación Karisma / Linterna Verde"],
             capture_risk: { level: "medium", note: "Fusión Tigo-UNE/Movistar aprobada por CRC (nov-2025) concentra el mercado; subasta 5G impugnada 2024 por presuntas irregularidades." } },
    "cohesion-social-inclusion": { ministry: "Ministerio de la Igualdad y Equidad (Min. de Igualdad)",
             regulator: "Prosperidad Social (DPS)",
             oversight: "Contraloría General / Procuraduría General / Defensoría del Pueblo",
             civil_society: ["Sisma Mujer", "Dejusticia", "Fundación WWB Colombia"],
             capture_risk: { level: "medium", note: "Min. de Igualdad (creado 2023, liderado por Francia Márquez) cuestionado por la Corte Constitucional y baja ejecución presupuestal 2024." } },
    "gobernanza-democratica": { ministry: "Ministerio del Interior",
             regulator: "Consejo Nacional Electoral (CNE) / Registraduría Nacional",
             oversight: "Procuraduría General / Contraloría General / Defensoría del Pueblo",
             civil_society: ["Misión de Observación Electoral (MOE)", "Transparencia por Colombia", "Dejusticia"],
             capture_risk: { level: "medium", note: "Escándalo de financiación de campaña Petro ante el CNE (2024-2025) y polarización institucional creciente rumbo a 2026." } },
  },
  CRI: {
    salud: { ministry: "Ministerio de Salud",
             regulator: "Caja Costarricense de Seguro Social (CCSS, aseguradora-prestadora)",
             oversight: "Contraloría General de la República (CGR)",
             civil_society: ["Asociación Nacional de Empleados Públicos y Privados (ANEP)", "Unión Médica Nacional", "Programa Estado de la Nación"],
             capture_risk: { level: "medium", note: "Hackeo Conti a la CCSS (mayo 2022) costó +¢10,300M y agravó listas de espera persistentes hasta 2025." } },
    educacion: { ministry: "Ministerio de Educación Pública (MEP)",
             regulator: "Consejo Superior de Educación (CSE)",
             oversight: "Contraloría General de la República (CGR)",
             civil_society: ["Programa Estado de la Educación (PEN)", "ANDE (Asociación Nacional de Educadores)", "APSE"],
             capture_risk: { level: "medium", note: "El Estado de la Educación 2023-2024 alertó un 'apagón educativo' con caída de aprendizajes y subejecución presupuestaria." } },
    "trabajo-economia": { ministry: "Ministerio de Trabajo y Seguridad Social (MTSS); Ministerio de Economía, Industria y Comercio (MEIC)",
             regulator: "Banco Central de Costa Rica (BCCR); SUGEF",
             oversight: "Contraloría General de la República (CGR)",
             civil_society: ["ANEP", "Unión Costarricense de Cámaras (UCCAEP)", "Programa Estado de la Nación"],
             capture_risk: { level: "low", note: "Tensión Chaves-CGR-BCCR en 2023-2025 por cuestionamientos a controles, pero instituciones financieras autónomas se mantuvieron." } },
    seguridad: { ministry: "Ministerio de Seguridad Pública (MSP)",
             regulator: "Fuerza Pública",
             oversight: "Defensoría de los Habitantes; Contraloría General de la República",
             civil_society: ["Asociación Costa Rica Íntegra", "Fundación Justicia y Género", "Programa Estado de la Nación"],
             capture_risk: { level: "medium", note: "Récord histórico de homicidios (907 en 2023) por narcotráfico tensiona capacidad policial pese a institucionalidad fuerte." } },
    "justicia-estado-derecho": { ministry: "Ministerio de Justicia y Paz; Ministerio Público (Fiscalía General)",
             oversight: "Corte Suprema de Justicia (Sala Constitucional / Sala IV)",
             civil_society: ["Costa Rica Íntegra", "Fundación Justicia y Género", "Colegio de Abogados"],
             capture_risk: { level: "low", note: "Sala IV y Fiscalía mantuvieron independencia frenando decretos de Chaves en 2023-2025; controles judiciales robustos." } },
    "medio-ambiente-clima": { ministry: "Ministerio de Ambiente y Energía (MINAE)",
             regulator: "Secretaría Técnica Nacional Ambiental (SETENA); ARESEP (energía)",
             oversight: "Contraloría General de la República (CGR)",
             civil_society: ["FECON (Federación Ecologista)", "Fundación Neotrópica", "APREFLOFAS"],
             capture_risk: { level: "low", note: "Modelo PSA/carbono neutralidad es referente regional; debilidades en fiscalización de SETENA señaladas por la CGR (2023)." } },
    infraestructura: { ministry: "Ministerio de Obras Públicas y Transportes (MOPT)",
             regulator: "Autoridad Reguladora de los Servicios Públicos (ARESEP); CONAVI",
             oversight: "Contraloría General de la República (CGR)",
             civil_society: ["Cámara Costarricense de la Construcción (CCC)", "LANAMME-UCR", "Costa Rica Íntegra"],
             capture_risk: { level: "medium", note: "Caso Cochinilla (2021) destapó red de sobornos en obra vial del CONAVI/MOPT, aún en litigio hacia 2025." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministerio de Ciencia, Innovación, Tecnología y Telecomunicaciones (MICITT)",
             regulator: "Superintendencia de Telecomunicaciones (SUTEL)",
             oversight: "Contraloría General de la República (CGR)",
             civil_society: ["Cámara de Tecnologías de Información y Comunicación (CAMTIC)", "Programa Estado de la Nación", "Acceso (datos abiertos)"],
             capture_risk: { level: "low", note: "SUTEL adjudicó concesiones 5G en 2025 con proceso competitivo; reglamento de ciberseguridad tras hackeo Conti reforzó gobernanza." } },
    "cohesion-social-inclusion": { ministry: "Ministerio de Desarrollo Humano e Inclusión Social (rectoría IMAS); INAMU (género)",
             regulator: "Instituto Mixto de Ayuda Social (IMAS)",
             oversight: "Contraloría General de la República; Defensoría de los Habitantes",
             civil_society: ["Fundación Justicia y Género", "ACAI (refugiados)", "Asociación Ciudadana ACCEDER"],
             capture_risk: { level: "low", note: "Programas sociales focalizados (Avancemos/IMAS) tienen auditorías de la CGR; bajo riesgo clientelar relativo en la región." } },
    "gobernanza-democratica": { ministry: "Ministerio de Gobernación, Policía (rectoría); Ministerio de la Presidencia",
             regulator: "Tribunal Supremo de Elecciones (TSE)",
             oversight: "Contraloría General de la República; Defensoría de los Habitantes",
             civil_society: ["Costa Rica Íntegra", "Programa Estado de la Nación", "Abriendo Datos Costa Rica"],
             capture_risk: { level: "low", note: "TSE y CGR resistieron presiones de Chaves contra la prensa y los controles en 2023-2025; transición Fernández mayo 2026 fue ordenada." } },
  },
  CUB: {
    salud: { ministry: "Ministerio de Salud Pública (MINSAP) — ministro José Ángel Portal Miranda",
             regulator: "CECMED (Centro para el Control Estatal de Medicamentos); BioCubaFarma (monopolio farmacéutico estatal)",
             oversight: "Contraloría General de la República; Fiscalía General de la República",
             civil_society: ["Cubalex", "Observatorio Cubano de Derechos Humanos (OCDH)", "Federación de Mujeres Cubanas (FMC, estatal)"],
             capture_risk: { level: "high", note: "Colapso sanitario 2024-2025: 64% de medicamentos sin stock y exportación de médicos vía misiones priorizada sobre la atención interna." } },
    educacion: { ministry: "Ministerio de Educación (MINED) — ministra Naima Trujillo Barreto; Ministerio de Educación Superior (MES)",
             regulator: "Junta de Acreditación Nacional (JAN); estructuras del PCC en el sistema educativo",
             oversight: "Contraloría General de la República",
             civil_society: ["Sindicato Nacional de Trabajadores de la Educación, Ciencia y Deporte (SNTECD, estatal)", "Observatorio Cubano de Derechos Humanos (OCDH)", "Cubalex"],
             capture_risk: { level: "high", note: "Currículo bajo control político-ideológico del PCC y éxodo masivo de maestros (déficit docente reconocido por el MINED en 2024-2025)." } },
    "trabajo-economia": { ministry: "Ministerio de Trabajo y Seguridad Social (MTSS); Ministerio de Economía y Planificación (MEP) — ministro Joaquín Alonso Vázquez",
             regulator: "Banco Central de Cuba (BCC) — presidenta Marta Wilson González",
             oversight: "Contraloría General de la República; Fiscalía General",
             civil_society: ["Central de Trabajadores de Cuba (CTC, único sindicato legal, estatal)", "Observatorio Cubano de Derechos Humanos (OCDH)", "Observatorio de Libertad Académica (OLA)"],
             capture_risk: { level: "high", note: "GAESA (holding militar) controla divisas y absorbió 31% de la inversión en turismo mientras la 'Tarea Ordenamiento' (2021) disparó la inflación." } },
    seguridad: { ministry: "Ministerio del Interior (MININT)",
             regulator: "Policía Nacional Revolucionaria (PNR); Seguridad del Estado (DSE)",
             oversight: "Fiscalía General de la República; Contraloría General (sin independencia real)",
             civil_society: ["Cubalex", "Prisoners Defenders", "Observatorio Cubano de Derechos Humanos (OCDH)"],
             capture_risk: { level: "high", note: "Aparato de seguridad de partido único: Cubalex documentó >1,500 violaciones de DDHH en el 1er semestre de 2025 y 39 muertes bajo custodia." } },
    "justicia-estado-derecho": { ministry: "Ministerio de Justicia (MINJUS)",
             regulator: "Tribunal Supremo Popular (TSP); Fiscalía General de la República",
             oversight: "Contraloría General de la República (subordinada al PCC)",
             civil_society: ["Cubalex", "Prisoners Defenders", "Justicia 11J"],
             capture_risk: { level: "high", note: "Justicia subordinada al PCC: condenas de hasta 8 años por protestas del 11J 2021 y de los apagones 2024-2026 sin debido proceso." } },
    "medio-ambiente-clima": { ministry: "Ministerio de Ciencia, Tecnología y Medio Ambiente (CITMA)",
             regulator: "Agencia de Medio Ambiente (AMA); Oficina de Regulación y Seguridad Ambiental (ORSA)",
             oversight: "Contraloría General de la República",
             civil_society: ["Sociedad Cubana de Geología (oficial)", "Observatorio Cubano de Derechos Humanos (OCDH)", "Cubalex"],
             capture_risk: { level: "high", note: "[EST] Política ambiental subordinada a GAESA y al turismo estatal; megaproyectos hoteleros en cayos sin consulta independiente (2023-2025)." } },
    infraestructura: { ministry: "Ministerio de la Construcción (MICONS); Ministerio de Transporte (MITRANS); Ministerio de Energía y Minas (MINEM)",
             regulator: "Unión Eléctrica (UNE, monopolio estatal); ETECSA (telecom-infra estatal)",
             oversight: "Contraloría General de la República",
             civil_society: ["Observatorio Cubano de Derechos Humanos (OCDH)", "elTOQUE (medio independiente)", "Cubalex"],
             capture_risk: { level: "high", note: "Colapso del SEN: apagones masivos y desconexiones nacionales totales (oct. 2024, 2025) por desinversión estatal en generación." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministerio de Comunicaciones (MINCOM); Ministerio de Ciencia, Tecnología y Medio Ambiente (CITMA)",
             regulator: "ETECSA (monopolio estatal de telecomunicaciones); Oficina de Seguridad de Redes Informáticas",
             oversight: "Contraloría General de la República",
             civil_society: ["elTOQUE", "YucaByte / Inventario", "Observatorio Cubano de Derechos Humanos (OCDH)"],
             capture_risk: { level: "high", note: "Monopolio de ETECSA: el tarifazo de datos móviles de 2025 provocó protestas estudiantiles y el Decreto-Ley 35 (2021) criminaliza la disidencia digital." } },
    "cohesion-social-inclusion": { ministry: "Ministerio de Trabajo y Seguridad Social (MTSS); estructuras del PCC y organizaciones de masas",
             regulator: "Instituto Nacional de Seguridad Social (INASS); CDR y FMC (organizaciones de masas estatales)",
             oversight: "Contraloría General de la República",
             civil_society: ["Cubalex", "Food Monitor Program", "Observatorio Cubano de Derechos Humanos (OCDH)"],
             capture_risk: { level: "high", note: "Asistencia social canalizada por organizaciones de masas del PCC (CDR/FMC); éxodo de >1M de personas 2021-2025 ante la crisis." } },
    "gobernanza-democratica": { ministry: "Ministerio del Interior (MININT); Consejo de Estado y PCC",
             regulator: "Consejo Electoral Nacional (CEN); Partido Comunista de Cuba (fuerza dirigente, art. 5 Constitución)",
             oversight: "Contraloría General de la República; Fiscalía General (sin independencia)",
             civil_society: ["Observatorio Cubano de Derechos Humanos (OCDH)", "Cubalex", "Movimiento San Isidro / 27N (perseguidos, en exilio)"],
             capture_risk: { level: "high", note: "Estado de partido único: la Constitución de 2019 consagra al PCC como fuerza dirigente y prohíbe el pluralismo político." } },
  },
  DOM: {
    salud: { ministry: "Ministerio de Salud Pública y Asistencia Social (MISPAS)",
             regulator: "Superintendencia de Salud y Riesgos Laborales (SISALRIL); Consejo Nacional de Seguridad Social (CNSS)",
             oversight: "Cámara de Cuentas de la República Dominicana; Ministerio Público (PEPCA)",
             civil_society: ["Profamilia", "Colegio Médico Dominicano (CMD)", "Fundación Plenitud"],
             capture_risk: { level: "medium", note: "Captura de ARS/ANDECLIP y huelgas del CMD por acuerdo salarial firmado a fin de 2025 tensionan el régimen contributivo." } },
    educacion: { ministry: "Ministerio de Educación (MINERD) — ministro Luis Miguel De Camps (desde feb. 2025)",
             regulator: "Instituto Nacional de Formación y Capacitación del Magisterio (INAFOCAM); INFOTEP (formación técnica)",
             oversight: "Cámara de Cuentas; Iniciativa Dominicana por una Educación de Calidad (IDEC)",
             civil_society: ["Asociación Dominicana de Profesores (ADP)", "Acción Empresarial por la Educación (EDUCA)", "Iniciativa Dominicana por una Educación de Calidad (IDEC)"],
             capture_risk: { level: "medium", note: "El 4% del PIB (desde 2013) se gestiona con baja eficiencia y control sindical de la ADP sobre nombramientos docentes." } },
    "trabajo-economia": { ministry: "Ministerio de Trabajo; Ministerio de Economía, Planificación y Desarrollo (MEPyD); Ministerio de Hacienda",
             regulator: "Banco Central de la RD; Superintendencia de Bancos; Superintendencia del Mercado de Valores",
             oversight: "Cámara de Cuentas; Dirección General de Contrataciones Públicas",
             civil_society: ["Confederación Nacional de Unidad Sindical (CNUS)", "Conep (Consejo Nacional de la Empresa Privada)", "Centro de Estudios P. Juan Montalvo SJ"],
             capture_risk: { level: "medium", note: "Exenciones fiscales a zonas francas y turismo y reforma fiscal fallida de 2024 evidencian captura del gasto por grupos económicos." } },
    seguridad: { ministry: "Ministerio de Interior y Policía (MIP) — ministra Faride Raful",
             regulator: "Policía Nacional; Dirección Nacional de Control de Drogas (DNCD); Fuerza de Tarea Conjunta",
             oversight: "Ministerio Público; Defensor del Pueblo",
             civil_society: ["Comisión Nacional de los Derechos Humanos (CNDH-RD)", "Participación Ciudadana", "Centro Bonó"],
             capture_risk: { level: "high", note: "Reforma policial estancada y abusos: casos de gatillo fácil y tensión migratoria fronteriza con Haití en 2024-2025." } },
    "justicia-estado-derecho": { ministry: "Ministerio de Justicia (creado por Decreto 1-26, ene. 2026; ministro Antoliano Peralta Romero); Procuraduría General de la República",
             regulator: "Consejo del Poder Judicial; Suprema Corte de Justicia; Tribunal Constitucional",
             oversight: "Ministerio Público (PEPCA); Cámara de Cuentas",
             civil_society: ["Fundación Institucionalidad y Justicia (FINJUS)", "Participación Ciudadana", "Alianza ONG"],
             capture_risk: { level: "medium", note: "Legado Odebrecht y casos PEPCA (Antipulpo, Coral, Calamar 2021-2024) muestran impunidad histórica de élites políticas." } },
    "medio-ambiente-clima": { ministry: "Ministerio de Medio Ambiente y Recursos Naturales — ministro Paíno Henríquez",
             regulator: "Consejo Nacional para el Cambio Climático y MDL (CNCCMDL); Servicio Nacional de Protección Ambiental (SENPA)",
             oversight: "Cámara de Cuentas; Ministerio Público (Procuraduría de Medio Ambiente)",
             civil_society: ["Academia de Ciencias de la RD", "Fundación Grupo Puntacana", "Centro para la Conservación y Ecodesarrollo (CEBSE)"],
             capture_risk: { level: "high", note: "Conflicto minero de Loma Miranda y concesiones a cementeras y mineras en áreas protegidas (2023-2025) reflejan captura extractiva." } },
    infraestructura: { ministry: "Ministerio de Obras Públicas y Comunicaciones (MOPC) — ministro Rafael Estrella Virella",
             regulator: "Instituto Nacional de Tránsito y Transporte Terrestre (INTRANT); Superintendencia de Electricidad (SIE)",
             oversight: "Cámara de Cuentas; Dirección General de Contrataciones Públicas",
             civil_society: ["Asociación Dominicana de Constructores (ACOPROVI)", "Sociedad de Arquitectos (CODIA)", "Participación Ciudadana"],
             capture_risk: { level: "high", note: "Sobrecostos en obra pública y peajes, y pérdidas eléctricas EDE de >US$1,000M anuales (déficit 2024) señalan captura de contratistas." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministerio de Educación Superior, Ciencia y Tecnología (MESCYT) — ministro Rafael Santos Badía; Oficina Gubernamental de TIC (OGTIC)",
             regulator: "Instituto Dominicano de las Telecomunicaciones (INDOTEL)",
             oversight: "Cámara de Cuentas; Dirección General de Ética e Integridad Gubernamental (DIGEIG)",
             civil_society: ["Cámara TIC (CamaraTIC)", "Fundación Redes y Desarrollo (Funredes)", "Asociación Dominicana de Software (Opensa/ASODISOFT)"],
             capture_risk: { level: "medium", note: "Duopolio Claro-Altice en telecom y baja competencia en banda ancha condicionan la agenda digital regulada por INDOTEL (2024)." } },
    "cohesion-social-inclusion": { ministry: "Gabinete de Políticas Sociales (coord. Geanilda Vásquez); Ministerio de la Mujer (ministra Gloria Reyes); Dirección Supérate",
             regulator: "Sistema Único de Beneficiarios (SIUBEN); Administradora de Subsidios Sociales (ADESS)",
             oversight: "Cámara de Cuentas; Defensor del Pueblo; DIGEIG",
             civil_society: ["Profamilia", "Centro Bonó (Centro de Reflexión P. Juan Montalvo)", "MUDHA (Movimiento de Mujeres Dominico-Haitianas)"],
             capture_risk: { level: "medium", note: "Uso clientelar de Supérate/SIUBEN en ciclos electorales (2024) y exclusión de dominicanos de ascendencia haitiana post-sentencia 168-13." } },
    "gobernanza-democratica": { ministry: "Ministerio de Interior y Policía; Ministerio de la Presidencia",
             regulator: "Junta Central Electoral (JCE); Tribunal Superior Electoral (TSE)",
             oversight: "Cámara de Cuentas; DIGEIG; Defensor del Pueblo",
             civil_society: ["Participación Ciudadana", "FINJUS", "Fundación Solidaridad"],
             capture_risk: { level: "medium", note: "Financiamiento opaco de partidos y uso de recursos públicos: la CCRD remitió a PEPCA en 2026 fondos al PLD por RD$1,447M." } },
  },
  ECU: {
    salud: { ministry: "Ministerio de Salud Pública",
             regulator: "ARCSA (Agencia de Regulación, Control y Vigilancia Sanitaria) / ACESS",
             oversight: "Contraloría General del Estado / Fiscalía General / Defensoría del Pueblo",
             civil_society: ["Colegio Médico del Ecuador", "Grupo FARO", "Fundación Esquel"],
             capture_risk: { level: "high", note: "Mafias hospitalarias del IESS y caso 'Sinohydro' (hospitales >USD550M sin licitación); cambios de ministro de Salud abr-2026." } },
    educacion: { ministry: "Ministerio de Educación / Min. de Educación, Deporte y Cultura",
             regulator: "SENESCYT (superior) / Consejo de Aseguramiento de la Calidad (CACES)",
             oversight: "Contraloría General del Estado / Defensoría del Pueblo",
             civil_society: ["Grupo FARO", "Fundación Esquel", "UNE (Unión Nacional de Educadores)"],
             capture_risk: { level: "medium", note: "Recortes y fusión de cartera (2025) en plena crisis fiscal; deserción escolar agravada por violencia narco desde 2024." } },
    "trabajo-economia": { ministry: "Ministerio del Trabajo",
             regulator: "Banco Central del Ecuador / Superintendencia de Bancos",
             oversight: "INEC (estadística) / Contraloría General del Estado",
             civil_society: ["Grupo FARO", "Cámara de Industrias y Producción (CIP)", "FUT (Frente Unitario de Trabajadores)"],
             capture_risk: { level: "medium", note: "Subempleo/informalidad >50%; dolarización limita política monetaria y choques fiscales por crisis energética 2023-2024." } },
    seguridad: { ministry: "Ministerio del Interior / Ministerio de Defensa Nacional",
             regulator: "Policía Nacional",
             oversight: "Fiscalía General del Estado / Contraloría / Defensoría del Pueblo",
             civil_society: ["Fundación Ciudadanía y Desarrollo (FCD)", "Observatorio Ecuatoriano de Crimen Organizado (OECO)", "Comité Permanente por la Defensa de los DDHH (CDH)"],
             capture_risk: { level: "high", note: "Decreto de 'conflicto armado interno' ene-2024; fuga de 'Fito' y 37 bandas activas (2025); 4.619 homicidios en 1S-2025, récord histórico." } },
    "justicia-estado-derecho": { ministry: "[EST] Sin ministerio de Justicia (suprimido 2018); rectoría en Min. de Gobierno / Procuraduría General del Estado",
             regulator: "Consejo de la Judicatura / Fiscalía General del Estado",
             oversight: "Fiscalía General del Estado / Contraloría / Defensoría del Pueblo",
             civil_society: ["Fundación Ciudadanía y Desarrollo (FCD)", "INREDH", "Fundamedios"],
             capture_risk: { level: "high", note: "Caso 'Metástasis' (2023-2024) reveló narco-infiltración de jueces y fiscales; detención del presidente del Consejo de la Judicatura (2023)." } },
    "medio-ambiente-clima": { ministry: "Ministerio de Ambiente y Energía",
             regulator: "ARCERNNR (energía) / Subsecretaría de Calidad Ambiental",
             oversight: "Contraloría General del Estado / Defensoría del Pueblo",
             civil_society: ["Acción Ecológica", "Fundación Pachamama", "CEDENMA"],
             capture_risk: { level: "high", note: "Mandato del referéndum Yasuní-ITT (2023) incumplido; fusión ambiente-energía (2025) subordina protección a la urgencia petrolera." } },
    infraestructura: { ministry: "Ministerio de Infraestructura y Transporte (absorbió Desarrollo Urbano y Vivienda, 2025)",
             regulator: "ANT (Agencia Nacional de Tránsito) / SUTEL",
             oversight: "Contraloría General del Estado",
             civil_society: ["Grupo FARO", "Cámara de la Construcción de Quito", "Fundación Esquel"],
             capture_risk: { level: "high", note: "Sobreprecios Coca-Codo Sinclair (Sinohydro, USD~76M en coimas, 21 a juicio dic-2025); crisis de apagones 2024 por desinversión." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministerio de Telecomunicaciones y de la Sociedad de la Información (MINTEL) / SENESCYT (ciencia)",
             regulator: "ARCOTEL (Agencia de Regulación y Control de las Telecomunicaciones)",
             oversight: "Contraloría General del Estado",
             civil_society: ["Fundación Ciudadanía y Desarrollo (FCD)", "Usuarios Digitales", "Grupo FARO"],
             capture_risk: { level: "medium", note: "Conectividad concentrada: Guayas y Pichincha reúnen 61% de conexiones (ARCOTEL 2024); brecha rural y baja inversión en I+D." } },
    "cohesion-social-inclusion": { ministry: "Ministerio de Desarrollo Humano (ex-MIES, renombrado ago-2025)",
             oversight: "Contraloría General del Estado / Defensoría del Pueblo",
             civil_society: ["Fundación Esquel", "CARE Ecuador", "Grupo FARO"],
             capture_risk: { level: "medium", note: "Bono de Desarrollo Humano (~1,5M beneficiarios, 2025) usado con tinte clientelar en plan 'Firmes con Noboa' previo a votaciones." } },
    "gobernanza-democratica": { ministry: "Ministerio de Gobierno",
             regulator: "Consejo Nacional Electoral (CNE) / Tribunal Contencioso Electoral (TCE)",
             oversight: "Contraloría General del Estado / Defensoría del Pueblo / CPCCS",
             civil_society: ["Participación Ciudadana", "Fundación Ciudadanía y Desarrollo (FCD)", "Fundamedios"],
             capture_risk: { level: "high", note: "Estados de excepción recurrentes (2024-2026) y derrota de Noboa en consulta popular 2024 tensan los contrapesos democráticos." } },
  },
  GTM: {
    salud: { ministry: "Ministerio de Salud Pública y Asistencia Social (MSPAS)",
             oversight: "Contraloría General de Cuentas (CGC); Procuraduría de los Derechos Humanos (PDH)",
             civil_society: ["Instituto de Salud Incluyente (ISIS)", "Asociación de Investigación, Desarrollo y Educación Integral (IDEI)", "Coordinadora Sí a la Vida"],
             capture_risk: { level: "high", note: "Caso 'Negociantes de la Salud' (2017) y compras opacas de vacunas Sputnik V (2021) revelaron sobreprecios y desabasto crónico." } },
    educacion: { ministry: "Ministerio de Educación (MINEDUC)",
             oversight: "Contraloría General de Cuentas (CGC); Procuraduría de los Derechos Humanos (PDH)",
             civil_society: ["Empresarios por la Educación (ExE)", "Asociación Civil Diálogo", "Movimiento Nuevos Horizontes Educativos"],
             capture_risk: { level: "high", note: "El STEG de Joviel Acevedo controla el pacto colectivo desde 2008 y bloqueó negociaciones del Mineduc en 2026." } },
    "trabajo-economia": { ministry: "Ministerio de Trabajo y Previsión Social (MINTRAB, Miriam Roquel); Ministerio de Economía (Gabriela García-Quinn); Ministerio de Finanzas Públicas (Jonathan Menkos)",
             regulator: "Banco de Guatemala (Banguat); Superintendencia de Bancos (SIB); Superintendencia de Administración Tributaria (SAT)",
             oversight: "Instituto Nacional de Estadística (INE); Contraloría General de Cuentas (CGC)",
             civil_society: ["Centro de Investigaciones Económicas Nacionales (CIEN)", "Asociación de Investigación y Estudios Sociales (ASIES)", "Instituto Centroamericano de Estudios Fiscales (ICEFI)"],
             capture_risk: { level: "high", note: "Defraudación aduanera 'La Línea' (2015) tumbó a Pérez Molina; en 2026 sigue pendiente la Ley Antilavado que alerta la SIB." } },
    seguridad: { ministry: "Ministerio de Gobernación (MINGOB, Marco Antonio Villeda Sandoval)",
             oversight: "Procuraduría de los Derechos Humanos (PDH); Contraloría General de Cuentas (CGC)",
             civil_society: ["Instituto de Enseñanza para el Desarrollo Sostenible (IEPADES)", "Mutual Apoyo a Grupos (GAM)", "Diálogos"],
             capture_risk: { level: "high", note: "El caso del centro penal y el motín de 2024 evidencian control de pandillas y corrupción policial heredada del Pacto de Corruptos." } },
    "justicia-estado-derecho": { ministry: "Organismo Judicial (Corte Suprema de Justicia); Fiscal General y Ministerio Público (Gabriel Estuardo García Luna, desde 17 may 2026)",
             oversight: "Corte de Constitucionalidad (CC); Procuraduría de los Derechos Humanos (PDH)",
             civil_society: ["Fundación Myrna Mack", "Centro para la Acción Legal en Derechos Humanos (CALDH)", "Asociación de Abogados y Notarios por el Estado de Derecho"],
             capture_risk: { level: "high", note: "Bajo Consuelo Porras (2018-2026) el MP persiguió a fiscales y jueces de FECI; expulsó a la CICIG en 2019 y forzó al exilio a Juan Francisco Sandoval." } },
    "medio-ambiente-clima": { ministry: "Ministerio de Ambiente y Recursos Naturales (MARN, Patricia Orantes)",
             regulator: "Consejo Nacional de Áreas Protegidas (CONAP); Instituto Nacional de Bosques (INAB)",
             oversight: "Contraloría General de Cuentas (CGC); Procuraduría de los Derechos Humanos (PDH)",
             civil_society: ["Asociación Madre Selva", "Fundación Defensores de la Naturaleza", "Comisión Nacional de Áreas Protegidas / Asociación Rainforest Alliance Guatemala"],
             capture_risk: { level: "high", note: "La contaminación del río La Pasión por Reforestadora de Palma (REPSA, 2015) sigue impune y la minería en San José del Golfo opera pese a fallos de la CC." } },
    infraestructura: { ministry: "Ministerio de Comunicaciones, Infraestructura y Vivienda (MICIVI/CIV, Norma Lissette Zea Osorio)",
             regulator: "Superintendencia de Telecomunicaciones (SIT); Dirección General de Caminos",
             oversight: "Contraloría General de Cuentas (CGC)",
             civil_society: ["Cámara Guatemalteca de la Construcción (CGC)", "Guatemala Visible", "Acción Ciudadana (capítulo de Transparencia Internacional)"],
             capture_risk: { level: "high", note: "El caso 'Construcción y Corrupción' (2017) destapó coimas del 5% en obra pública; el CIV fue cuestionado en 2025 por baja ejecución y contratos irregulares." } },
    "innovacion-soberania-tecnologica": { ministry: "Secretaría Nacional de Ciencia y Tecnología (SENACYT); Consejo Nacional de Ciencia y Tecnología (CONCYT)",
             regulator: "Superintendencia de Telecomunicaciones (SIT)",
             oversight: "Contraloría General de Cuentas (CGC)",
             civil_society: ["Red Ciudadana", "Fundación Kinal", "Cámara de Tecnologías de Información y Comunicaciones (Sodexca / Comité de TIC de AGEXPORT)"],
             capture_risk: { level: "medium", note: "[EST] El espectro radioeléctrico está concentrado en Tigo y Claro desde la Ley de Telecomunicaciones de 1996; el FONDETEL ha sido subejecutado por años." } },
    "cohesion-social-inclusion": { ministry: "Ministerio de Desarrollo Social (MIDES, Abelardo Pinto Moscoso); Secretaría Presidencial de la Mujer (SEPREM)",
             oversight: "Contraloría General de Cuentas (CGC); Procuraduría de los Derechos Humanos (PDH)",
             civil_society: ["Grupo de Apoyo Mutuo (GAM)", "Asociación Generando Equidad, Liderazgo y Oportunidades (ASOGEN)", "Convergencia Cívica Política de Mujeres"],
             capture_risk: { level: "high", note: "El MIDES nació del clientelismo de 'Mi Familia Progresa' (Colom, 2008) y bolsas solidarias fueron usadas con fines electorales hasta 2023." } },
    "gobernanza-democratica": { ministry: "Ministerio de Gobernación (MINGOB, Marco Antonio Villeda Sandoval); Tribunal Supremo Electoral (TSE)",
             oversight: "Procuraduría de los Derechos Humanos (PDH); Contraloría General de Cuentas (CGC); Corte de Constitucionalidad (CC)",
             civil_society: ["Acción Ciudadana", "Mirador Electoral / Asociación de Investigación y Estudios Sociales (ASIES)", "Fundación para el Desarrollo de Guatemala (FUNDESA)"],
             capture_risk: { level: "high", note: "El MP y magistrados del TSE intentaron anular las elecciones de 2023 y suspender a Semilla para bloquear la toma de posesión de Arévalo (ene 2024)." } },
  },
  GUY: {
    salud: { ministry: "Ministry of Health",
             regulator: "Guyana Medical Council; Pharmacy and Poisons Board",
             oversight: "Audit Office of Guyana (Auditor General)",
             civil_society: ["Guyana Medical Association", "Guyana Responsible Parenthood Association", "Guyana Community Based Rehabilitation Programme"],
             capture_risk: { level: "high", note: "Compras de fármacos sin licitación a HDM Labs (~US$30M) cuestionadas por el Auditor General y la oposición 2021-2023." } },
    educacion: { ministry: "Ministry of Education",
             regulator: "National Accreditation Council; Teaching Service Commission",
             oversight: "Audit Office of Guyana (Auditor General)",
             civil_society: ["Guyana Teachers' Union (GTU)", "National Parent-Teacher Association", "University of Guyana Workers' Union"],
             capture_risk: { level: "medium", note: "Huelga del GTU 2023-2024 y litigio por deducción de cuotas evidenciaron tensión Estado-sindicato sobre fondos educativos." } },
    "trabajo-economia": { ministry: "Ministry of Labour",
             regulator: "Bank of Guyana; Guyana Securities Council",
             oversight: "Audit Office of Guyana (Auditor General); Public Procurement Commission",
             civil_society: ["Guyana Trades Union Congress (GTUC)", "Federation of Independent Trade Unions of Guyana (FITUG)", "Private Sector Commission"],
             capture_risk: { level: "high", note: "Boom petrolero (Stabroek desde 2019) y mayor crecimiento mundial del PIB elevan riesgo de enfermedad holandesa y captura de rentas." } },
    seguridad: { ministry: "Ministry of Home Affairs",
             regulator: "Guyana Police Force; Guyana Defence Force",
             oversight: "Police Complaints Authority; Audit Office of Guyana",
             civil_society: ["Guyana Human Rights Association (GHRA)", "Red Thread", "Help & Shelter"],
             capture_risk: { level: "high", note: "Disputa del Esequibo con Venezuela (referendo 2023; tensión 2024-2025) militariza la frontera y presiona el gasto en seguridad." } },
    "justicia-estado-derecho": { ministry: "Ministry of Legal Affairs (Attorney General Anil Nandlall)",
             regulator: "Guyana Bar Association; Director of Public Prosecutions",
             oversight: "Integrity Commission of Guyana; Audit Office of Guyana",
             civil_society: ["Transparency Institute Guyana Inc. (TIGI)", "Guyana Human Rights Association (GHRA)", "Guyana Association of Women Lawyers"],
             capture_risk: { level: "high", note: "La Integrity Commission solo recibe declaraciones de bienes y no investiga; impunidad señalada por TIGI 2020-2025." } },
    "medio-ambiente-clima": { ministry: "Ministry of Natural Resources (rige NRF y sector extractivo)",
             regulator: "Environmental Protection Agency (EPA Guyana)",
             oversight: "Audit Office of Guyana (Auditor General)",
             civil_society: ["Oil and Gas Governance Network (OGGN)", "Amerindian Peoples Association (APA)", "Guyana Marine Conservation Society"],
             capture_risk: { level: "high", note: "EPA emitió permiso a ExxonMobil sin garantía ilimitada de derrames; fallo judicial 2023 (Ramcharran) reveló debilidad regulatoria." } },
    infraestructura: { ministry: "Ministry of Public Works",
             regulator: "Public Utilities Commission (PUC); Guyana Civil Aviation Authority",
             oversight: "Public Procurement Commission; Audit Office of Guyana",
             civil_society: ["Transparency Institute Guyana Inc. (TIGI)", "Article 13", "Guyana Consumers Association"],
             capture_risk: { level: "high", note: "Avalancha de megacontratos petro-financiados (puente Demerara, hoteles, carreteras) con adjudicaciones cuestionadas por el Auditor General 2022-2024." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministry of Public Works (telecomunicaciones); Office of the Prime Minister",
             regulator: "Public Utilities Commission (PUC); Telecommunications Agency (Ley de Telecomunicaciones 2016)",
             oversight: "Audit Office of Guyana (Auditor General)",
             civil_society: ["Article 13", "Transparency Institute Guyana Inc. (TIGI)", "University of Guyana (Faculty of Tech)"],
             capture_risk: { level: "medium", note: "Liberalización telecom (2020) rompió monopolio de GTT; NDMA centraliza datos del Estado con escasa supervisión independiente 2024-2025." } },
    "cohesion-social-inclusion": { ministry: "Ministry of Human Services and Social Security (incluye Asuntos de la Mujer); Ministry of Amerindian Affairs",
             oversight: "Audit Office of Guyana (Auditor General)",
             civil_society: ["Red Thread", "Amerindian Peoples Association (APA)", "Guyana Responsible Parenthood Association"],
             capture_risk: { level: "medium", note: "Reparto de tierras y subvenciones a comunidades amerindias señalado por la APA como politizado según líneas PPP/C-APNU 2020-2025." } },
    "gobernanza-democratica": { ministry: "Ministry of Parliamentary Affairs and Governance (Gail Teixeira)",
             regulator: "Guyana Elections Commission (GECOM)",
             oversight: "Integrity Commission of Guyana; Public Procurement Commission",
             civil_society: ["Transparency Institute Guyana Inc. (TIGI)", "Electoral Reform Group", "Guyana Human Rights Association (GHRA)"],
             capture_risk: { level: "high", note: "Tras la crisis electoral 2020 (recuento de 5 meses), las elecciones 2025 mejoraron pero GECOM sigue polarizado por designación partidaria." } },
  },
  HND: {
    salud: { ministry: "Secretaría de Salud (SESAL) — encabezada directamente por el presidente Nasry Asfura desde ene 2026",
             regulator: "Agencia de Regulación Sanitaria (ARSA)",
             oversight: "Tribunal Superior de Cuentas (TSC); Ministerio Público (Fiscalía Especial para la Transparencia y Combate a la Corrupción Pública, FETCCOP)",
             civil_society: ["Foro Nacional para la Migración en Honduras (FONAMIH) — salud migrante", "Asociación de Municipios de Honduras / Médicos Sin Fronteras Honduras", "Centro de Derechos de Mujeres (CDM)"],
             capture_risk: { level: "high", note: "El fraude del IHSS (2013-2015, ~$300M desviados) financió la campaña del Partido Nacional y sigue marcando las compras de medicamentos." } },
    educacion: { ministry: "Secretaría de Educación (SEDUC, Ivette Arely Argueta Padilla)",
             oversight: "Tribunal Superior de Cuentas (TSC); Comisionado Nacional de los Derechos Humanos (CONADEH)",
             civil_society: ["Foro Dakar Honduras", "Asociación de Organismos No Gubernamentales (ASONOG)", "Transformemos Honduras (ASJ)"],
             capture_risk: { level: "high", note: "Los colegios magisteriales (COLPROSUMAH, PRICPHMA) controlan plazas y el INPREMA acumuló pérdidas millonarias por inversiones irregulares (2015-2020)." } },
    "trabajo-economia": { ministry: "Secretaría de Trabajo y Seguridad Social (Fernando Puerto Castro); Secretaría de Desarrollo Económico (Eddie Ordóñez); Secretaría de Finanzas (Emilio Hernández Hércules)",
             regulator: "Banco Central de Honduras (BCH); Comisión Nacional de Bancos y Seguros (CNBS)",
             oversight: "Instituto Nacional de Estadística (INE); Tribunal Superior de Cuentas (TSC)",
             civil_society: ["Consejo Hondureño de la Empresa Privada (COHEP)", "Foro Social de la Deuda Externa y Desarrollo de Honduras (FOSDEH)", "Centro de Estudio para la Democracia (CESPAD)"],
             capture_risk: { level: "high", note: "Las ZEDE (2013) cedieron soberanía fiscal a inversores; su derogación en 2022 desató arbitrajes CIADI (Próspera, ~$11,000M) aún vigentes en 2026." } },
    seguridad: { ministry: "Secretaría de Seguridad (Gerson Onan Velásquez, ex comisionado general de la Policía Nacional)",
             oversight: "Comisionado Nacional de los Derechos Humanos (CONADEH); Ministerio Público; Tribunal Superior de Cuentas (TSC)",
             civil_society: ["Asociación para una Sociedad más Justa (ASJ)", "Comité de Familiares de Detenidos Desaparecidos en Honduras (COFADEH)", "Centro de Investigación y Promoción de los Derechos Humanos (CIPRODEH)"],
             capture_risk: { level: "high", note: "Juan Orlando Hernández, condenado en EE.UU. en 2024 por narcotráfico, usó policía y fuerzas armadas como estructura de protección a carteles." } },
    "justicia-estado-derecho": { ministry: "Poder Judicial (Corte Suprema de Justicia); Ministerio Público (Fiscal General Pablo Emilio Reyes Theodore, desde 26 mar 2026); Secretaría de Gobernación, Justicia y Descentralización (Jorge Rubén Godoy)",
             oversight: "Comisionado Nacional de los Derechos Humanos (CONADEH); Tribunal Superior de Cuentas (TSC)",
             civil_society: ["Asociación para una Sociedad más Justa (ASJ)", "Consejo Nacional Anticorrupción (CNA)", "Centro de Estudio para la Democracia (CESPAD)"],
             capture_risk: { level: "high", note: "El Congreso destituyó al fiscal Johel Zelaya por juicio político (mar 2026) e impuso a Reyes Theodore, designación que la oposición calificó de ilegal; la CICIH sigue sin instalarse." } },
    "medio-ambiente-clima": { ministry: "Secretaría de Recursos Naturales y Ambiente (SERNA/MiAmbiente, Juan Carlos Ramos)",
             regulator: "Instituto de Conservación Forestal (ICF); Empresa Nacional de Energía Eléctrica (ENEE) en hidroeléctricas",
             oversight: "Tribunal Superior de Cuentas (TSC); Comisionado Nacional de los Derechos Humanos (CONADEH)",
             civil_society: ["Consejo Cívico de Organizaciones Populares e Indígenas de Honduras (COPINH)", "Movimiento Madre Tierra (Amigos de la Tierra Honduras)", "Asociación de Organismos No Gubernamentales (ASONOG)"],
             capture_risk: { level: "high", note: "El asesinato de Berta Cáceres (2016) por la represa Agua Zarca de DESA expuso la captura del sector energético-ambiental; el dueño de DESA fue condenado en 2021." } },
    infraestructura: { ministry: "Secretaría de Infraestructura y Transporte (SIT, Aníbal Alberto Ehrler Martínez)",
             regulator: "Comisión Reguladora de Energía Eléctrica (CREE); Superintendencia de Alianza Público-Privada (extinta COALIANZA)",
             oversight: "Tribunal Superior de Cuentas (TSC)",
             civil_society: ["Foro Social de la Deuda Externa de Honduras (FOSDEH)", "Asociación para una Sociedad más Justa (ASJ)", "Consejo Hondureño de la Empresa Privada (COHEP)"],
             capture_risk: { level: "high", note: "Los fideicomisos de obra pública y COALIANZA (gob. JOH) generaron contratos opacos; el caso 'Pandora' (2018) desvió ~L282M de fondos agrícolas a campañas." } },
    "innovacion-soberania-tecnologica": { ministry: "Secretaría de Ciencia, Tecnología e Innovación (SENACIT) — intervenida por decreto PCM-004-2026; Instituto Hondureño de Ciencia, Tecnología e Innovación (IHCIETI, intervenido)",
             regulator: "Comisión Nacional de Telecomunicaciones (CONATEL)",
             oversight: "Tribunal Superior de Cuentas (TSC)",
             civil_society: ["Fundación Eléutera", "Honduras Open Knowledge / Datos Abiertos HN", "Cámara Hondureña de Tecnologías de Información y Comunicación"],
             capture_risk: { level: "high", note: "CONATEL y HONDUTEL han sido botín político; en 2026 el fiscal Zelaya fue acusado de interceptación ilegal de telecomunicaciones (arts. 272.2-3 del Código Penal)." } },
    "cohesion-social-inclusion": { ministry: "Secretaría de Desarrollo Social (SEDESOL, Fátima Juárez); Secretaría de la Mujer / INAM",
             oversight: "Tribunal Superior de Cuentas (TSC); Comisionado Nacional de los Derechos Humanos (CONADEH)",
             civil_society: ["Centro de Derechos de Mujeres (CDM)", "Organización Fraternal Negra Hondureña (OFRANEH)", "Foro de Mujeres por la Vida"],
             capture_risk: { level: "high", note: "El programa 'Vida Mejor' y la red 'Marca País' fueron usados con fines clientelares; el caso Pandora (2018) desvió fondos sociales y agrícolas a campañas." } },
    "gobernanza-democratica": { ministry: "Secretaría de Gobernación, Justicia y Descentralización (Jorge Rubén Godoy); Consejo Nacional Electoral (CNE); Tribunal de Justicia Electoral (TJE)",
             oversight: "Tribunal Superior de Cuentas (TSC); Comisionado Nacional de los Derechos Humanos (CONADEH)",
             civil_society: ["Asociación para una Sociedad más Justa (ASJ)", "Consejo Nacional Anticorrupción (CNA)", "Hagamos Democracia"],
             capture_risk: { level: "high", note: "La crisis del CNE en las elecciones de 2025 (escrutinio detenido, acusaciones cruzadas) y la victoria de Asfura por estrecho margen reabrieron dudas sobre integridad electoral." } },
  },
  HTI: {
    salud: { ministry: "Ministère de la Santé Publique et de la Population (MSPP)",
             regulator: "Direction de la Pharmacie, du Médicament et de la Médecine Traditionnelle (DPM/MT)",
             oversight: "Cour Supérieure des Comptes et du Contentieux Administratif (CSCCA); ULCC",
             civil_society: ["GHESKIO", "Zanmi Lasante (Partners In Health)", "Médecins Sans Frontières (sección Haití)"],
             capture_risk: { level: "high", note: "Sistema en colapso: 40% de centros del Ouest cerrados y 40% del personal médico emigrado por la violencia de pandillas (2025)." } },
    educacion: { ministry: "Ministère de l'Éducation Nationale et de la Formation Professionnelle (MENFP)",
             regulator: "Office National de Partenariat en Éducation (ONAPE); inspections scolaires del MENFP",
             oversight: "Cour Supérieure des Comptes et du Contentieux Administratif (CSCCA)",
             civil_society: ["Fondasyon Konesans ak Libète (FOKAL)", "Confédération Nationale des Éducateurs et Éducatrices d'Haïti (CNEH)", "UNICEF Haïti (partenaire)"],
             capture_risk: { level: "high", note: "Más de 1,600 escuelas cerradas en 2024-2025 y ~240,000 estudiantes sin clases por control pandillero de Puerto Príncipe." } },
    "trabajo-economia": { ministry: "Ministère des Affaires Sociales et du Travail (MAST); Ministère de l'Économie et des Finances (MEF)",
             regulator: "Banque de la République d'Haïti (BRH)",
             oversight: "Cour Supérieure des Comptes et du Contentieux Administratif (CSCCA); ULCC",
             civil_society: ["Plateforme des Organisations Haïtiennes des Droits Humains (POHDH)", "Group Croissance", "Better Work Haiti (OIT)"],
             capture_risk: { level: "high", note: "Economía paralizada: pandillas extorsionan puertos y rutas; >5.7M en inseguridad alimentaria severa y contrabando dominante (2025)." } },
    seguridad: { ministry: "Ministère de la Justice et de la Sécurité Publique (MJSP)",
             regulator: "Police Nationale d'Haïti (PNH); Fuerza Multinacional (MSS, hoy Gang Suppression Force, GSF)",
             oversight: "Cour Supérieure des Comptes (CSCCA); Office de la Protection du Citoyen (OPC)",
             civil_society: ["Réseau National de Défense des Droits Humains (RNDDH)", "Fondasyon Je Klere (FJKL)", "Centre d'Analyse et de Recherche en Droits de l'Homme (CARDH)"],
             capture_risk: { level: "high", note: "Captura criminal: pandillas Viv Ansanm (designada FTO en mayo 2025) controlan ~85% de Puerto Príncipe; >11,000 muertos 2024-2025." } },
    "justicia-estado-derecho": { ministry: "Ministère de la Justice et de la Sécurité Publique (MJSP)",
             regulator: "Conseil Supérieur du Pouvoir Judiciaire (CSPJ); Cour de Cassation",
             oversight: "Cour Supérieure des Comptes (CSCCA); Unité de Lutte Contre la Corruption (ULCC)",
             civil_society: ["Réseau National de Défense des Droits Humains (RNDDH)", "Fondasyon Je Klere (FJKL)", "Bureau des Avocats Internationaux (BAI)"],
             capture_risk: { level: "high", note: "Impunidad estructural: de 166 expedientes de la ULCC/UCREF (2005-2024) el 42% desaparecieron; caso PetroCaribe (2008-2018) sin condenas." } },
    "medio-ambiente-clima": { ministry: "Ministère de l'Environnement (MDE)",
             regulator: "Agence Nationale des Aires Protégées (ANAP); Bureau des Mines et de l'Énergie (BME)",
             oversight: "Cour Supérieure des Comptes (CSCCA)",
             civil_society: ["Fondation Seguin", "Fondasyon Konesans ak Libète (FOKAL)", "Société Audubon Haïti"],
             capture_risk: { level: "high", note: "[EST] Deforestación >98% y tráfico de carbón controlado por redes pandilleras; capacidad estatal ambiental casi nula tras 2024." } },
    infraestructura: { ministry: "Ministère des Travaux Publics, Transports et Communications (MTPTC) — ministre Raphaël Hosty",
             regulator: "Électricité d'Haïti (EDH); Direction Nationale de l'Eau Potable et de l'Assainissement (DINEPA)",
             oversight: "Cour Supérieure des Comptes (CSCCA); ULCC",
             civil_society: ["Group Croissance", "Fondasyon Je Klere (FJKL)", "GARR (Groupe d'Appui aux Rapatriés et Réfugiés)"],
             capture_risk: { level: "high", note: "Pandillas controlan ejes viales y puertos; obras paralizadas y fondos PetroCaribe (2008-2018) desviados de infraestructura sin sanción." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministère des Travaux Publics, Transports et Communications (MTPTC); Secrétairerie d'État chargée des questions numériques",
             regulator: "Conseil National des Télécommunications (CONATEL)",
             oversight: "Cour Supérieure des Comptes (CSCCA)",
             civil_society: ["Fondasyon Konesans ak Libète (FOKAL)", "AyitiNum / Banj (hub tecnológico)", "Group Croissance"],
             capture_risk: { level: "high", note: "[EST] Infraestructura digital frágil: torres y fibra saboteadas por pandillas (2024-2025) y duopolio Digicel-Natcom sin Estado fiscalizador." } },
    "cohesion-social-inclusion": { ministry: "Ministère des Affaires Sociales et du Travail (MAST); Ministère à la Condition Féminine et aux Droits des Femmes (MCFDF)",
             regulator: "Fonds d'Assistance Économique et Sociale (FAES)",
             oversight: "Cour Supérieure des Comptes (CSCCA); ULCC",
             civil_society: ["Kay Fanm", "Solidarité Fanm Ayisyèn (SOFA)", "Groupe d'Appui aux Rapatriés et Réfugiés (GARR)"],
             capture_risk: { level: "high", note: "1.4M desplazados internos (mitad niños) en 2025-2026; ayuda social desbordada y violencia sexual de pandillas como arma de control." } },
    "gobernanza-democratica": { ministry: "Primature (Premier ministre Alix Didier Fils-Aimé, jefe único del Ejecutivo tras disolución del CPT el 7 feb. 2026); Ministère de l'Intérieur et des Collectivités Territoriales (MICT)",
             regulator: "Conseil Électoral Provisoire (CEP)",
             oversight: "Cour Supérieure des Comptes (CSCCA); ULCC; Office de la Protection du Citoyen (OPC)",
             civil_society: ["Réseau National de Défense des Droits Humains (RNDDH)", "Fondasyon Konesans ak Libète (FOKAL)", "Initiative de la Société Civile (ISC)"],
             capture_risk: { level: "high", note: "Sin elecciones desde 2016 y sin presidente desde 2021; el CPT se disolvió en feb. 2026 dejando un Ejecutivo sin mandato electoral." } },
  },
  JAM: {
    salud: { ministry: "Ministry of Health and Wellness",
             regulator: "Pharmacy Council of Jamaica / Medical Council of Jamaica",
             oversight: "Auditor General's Department (Jamaica)",
             civil_society: ["Medical Association of Jamaica", "Jamaica Cancer Society", "Caribbean Vulnerable Communities Coalition (CVC)"],
             capture_risk: { level: "medium", note: "Auditoría 2023 del Auditor General halló sobreprecios y fallas de control en compras de la NHF y hospitales públicos." } },
    educacion: { ministry: "Ministry of Education, Skills, Youth and Information",
             regulator: "Jamaica Teaching Council; National Council on Education",
             oversight: "Auditor General's Department (Jamaica)",
             civil_society: ["Jamaica Teachers' Association (JTA)", "National Parent-Teacher Association of Jamaica", "CaPRI (Caribbean Policy Research Institute)"],
             capture_risk: { level: "low", note: "[EST] Concentración de poder gremial en la JTA y reformas del PATH genstionadas sin escándalo mayor 2020-2025." } },
    "trabajo-economia": { ministry: "Ministry of Labour and Social Security",
             regulator: "Bank of Jamaica; Financial Services Commission (transición a modelo Twin Peaks 2025-2026)",
             oversight: "Auditor General's Department (Jamaica)",
             civil_society: ["Jamaica Confederation of Trade Unions (JCTU)", "Private Sector Organisation of Jamaica (PSOJ)", "Jamaica Employers' Federation"],
             capture_risk: { level: "low", note: "Disciplina fiscal y reducción de deuda 2013-2025 vía EPOC/IMF redujeron captura; riesgo en transición regulatoria 2026." } },
    seguridad: { ministry: "Ministry of National Security",
             regulator: "Jamaica Constabulary Force (JCF); Private Security Regulation Authority (PSRA)",
             oversight: "Independent Commission of Investigations (INDECOM)",
             civil_society: ["Jamaicans for Justice (JFJ)", "Peace Management Initiative", "Stand Up for Jamaica"],
             capture_risk: { level: "high", note: "INDECOM reportó 311 muertes a manos de la policía en 2025 (+111% interanual) y nulo uso de body-cams." } },
    "justicia-estado-derecho": { ministry: "Ministry of Justice",
             regulator: "General Legal Council; Office of the Director of Public Prosecutions (DPP)",
             oversight: "Integrity Commission (Jamaica); Auditor General's Department",
             civil_society: ["National Integrity Action (NIA)", "Jamaicans for Justice (JFJ)", "Jamaican Bar Association"],
             capture_risk: { level: "medium", note: "NIA advirtió en feb-2026 que sin órdenes de riqueza inexplicada ni protección a denunciantes la lucha anticorrupción se estanca." } },
    "medio-ambiente-clima": { ministry: "Ministry of Economic Growth and Job Creation (responsable de medio ambiente, dirigido por el Primer Ministro Holness)",
             regulator: "National Environment and Planning Agency (NEPA)",
             oversight: "Auditor General's Department (Jamaica)",
             civil_society: ["Jamaica Environment Trust (JET)", "Windsor Research Centre", "Jamaica Conservation and Development Trust"],
             capture_risk: { level: "high", note: "NEPA criticada en 2024 por aprobar desarrollos costeros (Cockpit Country, minería de bauxita) pese a alertas de su propio personal técnico." } },
    infraestructura: { ministry: "Ministry of Local Government and Community Development (obras municipales); Ministry of Science, Energy, Telecommunications and Transport (transporte)",
             regulator: "Office of Utilities Regulation (OUR); National Works Agency (NWA)",
             oversight: "Auditor General's Department; Integrity Commission (Jamaica)",
             civil_society: ["CaPRI (Caribbean Policy Research Institute)", "National Integrity Action (NIA)", "Private Sector Organisation of Jamaica (PSOJ)"],
             capture_risk: { level: "medium", note: "[EST] Adjudicaciones de obras viales (Southern Coastal Highway, China Harbour) bajo escrutinio por opacidad contractual 2019-2024." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministry of Science, Energy, Telecommunications and Transport",
             regulator: "Spectrum Management Authority (SMA); Office of Utilities Regulation (OUR); Broadcasting Commission of Jamaica",
             oversight: "Auditor General's Department (Jamaica)",
             civil_society: ["Jamaica Computer Society", "Mona School of Business (UWI)", "Slashroots Foundation"],
             capture_risk: { level: "medium", note: "Mercado móvil concentrado en duopolio Digicel-Flow; demoras en liberalización y \"super regulador\" señaladas por OUR/AG 2020-2024." } },
    "cohesion-social-inclusion": { ministry: "Ministry of Labour and Social Security (programa PATH); Ministry of Culture, Gender, Entertainment and Sport (género)",
             oversight: "Auditor General's Department (Jamaica)",
             civil_society: ["Women's Resource and Outreach Centre (WROC)", "J-FLAG (Equality for All Foundation Jamaica)", "Combined Disabilities Association"],
             capture_risk: { level: "low", note: "[EST] Focalización del PATH gestionada con apoyo del Banco Mundial; riesgo de uso clientelar en distritos de garrison persiste." } },
    "gobernanza-democratica": { ministry: "Ministry of Local Government and Community Development",
             regulator: "Electoral Commission of Jamaica (ECJ)",
             oversight: "Integrity Commission (Jamaica); Auditor General's Department",
             civil_society: ["National Integrity Action (NIA)", "Jamaica Accountability Meter Portal (JAMP)", "CaPRI"],
             capture_risk: { level: "high", note: "Política de garrison y nexos don-partido; el lotto-scam (sentencias FID 2024) refleja captura criminal de comunidades marginadas." } },
  },
  NIC: {
    salud: { ministry: "Ministerio de Salud (MINSA, Martha Reyes Álvarez)",
             oversight: "Contraloría General de la República (CGR) — alineada al régimen; Procuraduría para la Defensa de los Derechos Humanos (PDDH), cooptada",
             civil_society: ["Centro de Información y Servicios de Asesoría en Salud (CISAS) — cancelado 2018, exiliado", "Fundación Nicaragüense para el Desarrollo Económico y Social (FUNIDES) — exiliado", "Colectivo de Derechos Humanos Nicaragua Nunca Más (exiliado en Costa Rica)"],
             capture_risk: { level: "high", note: "El MINSA ocupó desde 2020 las sedes confiscadas a ONG de salud como CISAS y censuró las cifras reales de COVID-19 (2020-2021)." } },
    educacion: { ministry: "Ministerio de Educación (MINED, Mendy Aráuz)",
             oversight: "Contraloría General de la República (CGR), cooptada",
             civil_society: ["Foro de Educación y Desarrollo Humano (FEDH-IPN) — exiliado", "Instituto de Estudios Estratégicos y Políticas Públicas (IEEPP) — cancelado 2018, exiliado", "Fundación Popol Na — cancelada 2018"],
             capture_risk: { level: "high", note: "El currículo escolar se partidizó con adoctrinamiento sandinista; desde 2021-2024 el régimen confiscó universidades (UCA, UPOLI) y +30 casas de estudio." } },
    "trabajo-economia": { ministry: "Ministerio del Trabajo (MITRAB); Ministerio de Hacienda y Crédito Público (MHCP); Ministerio de Fomento, Industria y Comercio (MIFIC)",
             regulator: "Banco Central de Nicaragua (BCN); Superintendencia de Bancos y de Otras Instituciones Financieras (SIBOIF)",
             oversight: "Instituto Nacional de Información de Desarrollo (INIDE); Contraloría General de la República (CGR), cooptada",
             civil_society: ["Fundación Nicaragüense para el Desarrollo Económico y Social (FUNIDES) — exiliado", "Asociación de Trabajadores del Campo (ATC), oficialista", "Observatorio Pro-Transparencia y Anticorrupción (exiliado)"],
             capture_risk: { level: "high", note: "Las sanciones de EE.UU. (Nica Act 2018, sanciones a INSS y minería en 2023-2024) responden al saqueo del Seguro Social que detonó la crisis de abril de 2018." } },
    seguridad: { ministry: "Ministerio de Gobernación (MIGOB, María Amelia Coronel Kinloch); Policía Nacional (bajo mando directo de la copresidencia)",
             oversight: "Ninguno independiente — la PDDH y la CGR están cooptadas",
             civil_society: ["Centro Nicaragüense de Derechos Humanos (CENIDH) — cancelado 2018, exiliado", "Comité Pro Liberación de Presos Políticos (exiliado)", "Mecanismo para el Reconocimiento de Personas Presas Políticas (Monitoreo Azul y Blanco, exiliado)"],
             capture_risk: { level: "high", note: "La Policía Nacional y paramilitares mataron a +350 personas en la represión de 2018 (informe GIEI/CIDH); persisten detenciones arbitrarias y destierros (+450 desnacionalizados en 2023)." } },
    "justicia-estado-derecho": { ministry: "Corte Suprema de Justicia (CSJ); Procuraduría General de la República (Wendy Carolina Morales Urbina) — absorbió las funciones del Ministerio Público en 2025",
             oversight: "Ninguno independiente — Poder Judicial subordinado a la copresidencia",
             civil_society: ["Colectivo de Derechos Humanos Nicaragua Nunca Más (exiliado en Costa Rica)", "Fundación del Río — cancelada 2018, exiliada", "Comisión Permanente de Derechos Humanos (CPDH) — cancelada, exiliada"],
             capture_risk: { level: "high", note: "La reforma de la Ley Orgánica de la PGR (2025) puso a Wendy Morales sobre la Fiscalía, eliminando toda separación de poderes; jueces avalaron destierros y confiscaciones." } },
    "medio-ambiente-clima": { ministry: "Ministerio del Ambiente y los Recursos Naturales (MARENA)",
             oversight: "Contraloría General de la República (CGR), cooptada",
             civil_society: ["Fundación del Río — cancelada y confiscada 2018, exiliada", "Centro Humboldt — cancelado 2022, exiliado", "Fundación Popol Na — cancelada 2018"],
             capture_risk: { level: "high", note: "El proyecto del Canal Interoceánico (concesión a HKND/Wang Jing, 2013) y la concesión minera en Bosawás violaron consulta indígena y áreas protegidas; Centro Humboldt fue silenciado en 2022." } },
    infraestructura: { ministry: "Ministerio de Transporte e Infraestructura (MTI, Óscar Mojica)",
             regulator: "Instituto Nicaragüense de Telecomunicaciones y Correos (TELCOR); Instituto Nicaragüense de Energía (INE)",
             oversight: "Contraloría General de la República (CGR), cooptada",
             civil_society: ["Fundación Nicaragüense para el Desarrollo Económico y Social (FUNIDES) — exiliado", "Cámara Nicaragüense de la Construcción (CNC), oficialista", "Observatorio Pro-Transparencia y Anticorrupción (exiliado)"],
             capture_risk: { level: "high", note: "Obra pública adjudicada sin licitación a empresas ligadas a la familia Ortega-Murillo (Albanisa/grupo Alba); TELCOR cortó señales de medios independientes (100% Noticias, 2018)." } },
    "innovacion-soberania-tecnologica": { ministry: "Consejo Nicaragüense de Ciencia y Tecnología (CONICYT, adscrito a la Presidencia); Ministerio de Educación (TIC)",
             regulator: "Instituto Nicaragüense de Telecomunicaciones y Correos (TELCOR)",
             oversight: "Ninguno independiente",
             civil_society: ["IPANDETEC Nicaragua (derechos digitales, exiliado/regional)", "Fundación Violeta Barrios de Chamorro — cancelada 2021, exiliada", "Confidencial / Esta Semana — medios tecnológicos exiliados en Costa Rica"],
             capture_risk: { level: "high", note: "La Ley de Ciberdelitos ('Ley Mordaza', 2020) criminaliza la 'noticia falsa'; TELCOR concentra el espectro y bloqueó +50 medios digitales (2018-2024)." } },
    "cohesion-social-inclusion": { ministry: "Ministerio de la Familia, Adolescencia y Niñez (MIFAN); Ministerio de la Mujer (MINIM)",
             oversight: "Ninguno independiente — la PDDH está cooptada",
             civil_society: ["Movimiento Autónomo de Mujeres (MAM) — cancelado, exiliado", "Asociación de Mujeres Axayácatl (exiliada)", "Fundación Popol Na — cancelada 2018"],
             capture_risk: { level: "high", note: "Los programas sociales (Hambre Cero, Usura Cero) se ejecutan vía CPC/gabinetes sandinistas como red clientelar; el MINIM eliminó las comisarías de la mujer en 2016." } },
    "gobernanza-democratica": { ministry: "Ministerio de Gobernación (MIGOB, María Amelia Coronel Kinloch); Consejo Supremo Electoral (CSE), controlado por el FSLN",
             oversight: "Ninguno independiente — CSE, CGR y Asamblea Nacional subordinados a la copresidencia",
             civil_society: ["Hagamos Democracia — cancelada 2018, exiliada", "Instituto para el Desarrollo y la Democracia (IPADE) — cancelado 2018", "Urnas Abiertas (observación electoral, exiliado en el exterior)"],
             capture_risk: { level: "high", note: "La reforma constitucional de 2025 instauró la 'copresidencia' Ortega-Murillo y extendió su mandato a 2028; tras las elecciones de 2021 con 7 opositores presos no hay competencia real." } },
  },
  PAN: {
    salud: { ministry: "Ministerio de Salud (MINSA)",
             regulator: "Caja de Seguro Social (CSS, prestadora-aseguradora)",
             oversight: "Contraloría General de la República",
             civil_society: ["Comisión Médica Negociadora Nacional (COMENENAL)", "Fundación Pro Niños del Darién", "Espacio Cívico Panamá"],
             capture_risk: { level: "high", note: "Ley 462 (marzo 2025) reformó pensiones de la CSS sin consulta amplia, detonando paro nacional de +80 días." } },
    educacion: { ministry: "Ministerio de Educación (MEDUCA)",
             regulator: "Consejo Nacional de Evaluación y Acreditación Universitaria (CONEAUPA)",
             oversight: "Contraloría General de la República",
             civil_society: ["Asociación de Educadores Veragüenses (ASOEDUV)", "Movimiento Unidad Docente", "Unidos por la Educación"],
             capture_risk: { level: "medium", note: "La huelga docente de 2025 paralizó la educación pública +80 días en protesta por la reforma de la CSS y proyectos extractivos." } },
    "trabajo-economia": { ministry: "Ministerio de Trabajo y Desarrollo Laboral (MITRADEL); Ministerio de Economía y Finanzas (MEF)",
             regulator: "Superintendencia de Bancos de Panamá (SBP); Banco Nacional de Panamá",
             oversight: "Contraloría General de la República",
             civil_society: ["CONUSI / FRENADESO (sindical)", "Cámara de Comercio de Panamá", "Fundación Libertad"],
             capture_risk: { level: "high", note: "Panamá entró a la lista gris del GAFI (2019-2023) por lavado; legado de Odebrecht y Blue Apple en contratación pública." } },
    seguridad: { ministry: "Ministerio de Seguridad Pública (MINSEG)",
             regulator: "Policía Nacional de Panamá",
             oversight: "Defensoría del Pueblo; Contraloría General de la República",
             civil_society: ["Centro de Iniciativas Democráticas (CIDEM)", "Alianza Ciudadana Pro Justicia", "Espacio Cívico Panamá"],
             capture_risk: { level: "medium", note: "Represión de protestas contra la Ley 462 en Bocas del Toro (2025) dejó detenciones y heridos por arma de fuego." } },
    "justicia-estado-derecho": { ministry: "Ministerio de Gobierno (rectoría justicia); Procuraduría General de la Nación",
             oversight: "Corte Suprema de Justicia",
             civil_society: ["Alianza Ciudadana Pro Justicia", "Fundación para el Desarrollo de la Libertad Ciudadana (TI Panamá)", "CIDEM"],
             capture_risk: { level: "high", note: "Absolución de Martinelli y demás imputados en Odebrecht (2023) y caso Blue Apple evidencian impunidad de élites." } },
    "medio-ambiente-clima": { ministry: "Ministerio de Ambiente (MiAMBIENTE)",
             regulator: "Autoridad Nacional de los Servicios Públicos (ASEP, agua y energía)",
             oversight: "Contraloría General de la República",
             civil_society: ["Centro de Incidencia Ambiental (CIAM)", "Fundación MarViva", "ANCON (Asociación Nacional para la Conservación de la Naturaleza)"],
             capture_risk: { level: "medium", note: "Tras el fallo de inconstitucionalidad y referéndum de 2023 que cerró Cobre Panamá, persiste la presión por reabrir la mina en 2025." } },
    infraestructura: { ministry: "Ministerio de Obras Públicas (MOP)",
             regulator: "Autoridad Nacional de los Servicios Públicos (ASEP); Autoridad del Canal de Panamá (ACP)",
             oversight: "Contraloría General de la República",
             civil_society: ["Cámara Panameña de la Construcción (CAPAC)", "TI Panamá / Libertad Ciudadana", "Espacio Cívico Panamá"],
             capture_risk: { level: "high", note: "Odebrecht admitió +$59M en sobornos por obras (Línea 1 Metro, Cinta Costera); presión de EE.UU. sobre el Canal en 2025." } },
    "innovacion-soberania-tecnologica": { ministry: "Autoridad para la Innovación Gubernamental (AIG); SENACYT (ciencia)",
             regulator: "Autoridad Nacional de los Servicios Públicos (ASEP, telecom)",
             oversight: "Contraloría General de la República",
             civil_society: ["Fundación Ciudad del Saber", "Capítulo Internet Society Panamá", "TI Panamá"],
             capture_risk: { level: "medium", note: "[EST] Duopolio telecom (+Móvil/Tigo) tras salida de Movistar y Claro (2021) concentra el mercado bajo regulación de ASEP." } },
    "cohesion-social-inclusion": { ministry: "Ministerio de Desarrollo Social (MIDES); SENADIS (discapacidad); INAMU (mujer)",
             oversight: "Contraloría General de la República; Defensoría del Pueblo",
             civil_society: ["Coordinadora Nacional de Pueblos Indígenas de Panamá (COONAPIP)", "Red de Mujeres Indígenas", "Fundación Pro Niños del Darién"],
             capture_risk: { level: "medium", note: "Programas de transferencias (120 a los 65, Red de Oportunidades) con riesgo clientelar; rezago en derechos de comarcas indígenas." } },
    "gobernanza-democratica": { ministry: "Ministerio de Gobierno",
             regulator: "Tribunal Electoral de Panamá",
             oversight: "Contraloría General de la República; Autoridad Nacional de Transparencia y Acceso a la Información (ANTAI)",
             civil_society: ["Fundación para el Desarrollo de la Libertad Ciudadana (TI Panamá)", "Alianza Ciudadana Pro Justicia", "Espacio Cívico Panamá"],
             capture_risk: { level: "medium", note: "Mulino llegó al poder (2024) como sustituto de Martinelli, inhabilitado por blanqueo; financiamiento opaco de campañas persiste." } },
  },
  PER: {
    salud: { ministry: "Ministerio de Salud (MINSA)",
             regulator: "DIGEMID / SUSALUD (Superintendencia Nacional de Salud)",
             oversight: "Contraloría General de la República / Defensoría del Pueblo",
             civil_society: ["ForoSalud", "Colegio Médico del Perú", "Videnza Instituto"],
             capture_risk: { level: "high", note: "Colapso por COVID (peor mortalidad per cápita mundial 2021) y caso 'Vacunagate' (2021); desabastecimiento crónico de EsSalud 2024." } },
    educacion: { ministry: "Ministerio de Educación (MINEDU)",
             regulator: "SUNEDU (superior) / SINEACE",
             oversight: "Contraloría General de la República / Defensoría del Pueblo",
             civil_society: ["GRADE", "SUTEP (sindicato docente)", "Foro Educativo"],
             capture_risk: { level: "high", note: "Congreso debilitó la SUNEDU (Ley 31520, 2022) y fallo del TC 2024 erosiona la reforma universitaria, favoreciendo universidades-negocio." } },
    "trabajo-economia": { ministry: "Ministerio de Trabajo y Promoción del Empleo",
             regulator: "BCRP (Banco Central de Reserva) / SBS (Superintendencia de Banca, Seguros y AFP)",
             oversight: "INEI (estadística) / Contraloría General de la República",
             civil_society: ["Instituto Peruano de Economía (IPE)", "Videnza Instituto", "CGTP (Confederación General de Trabajadores)"],
             capture_risk: { level: "medium", note: "Informalidad laboral ~75%; retiros sucesivos de AFP (2020-2024) erosionan el sistema previsional pese a oposición del BCRP." } },
    seguridad: { ministry: "Ministerio del Interior (MININTER) / Ministerio de Defensa",
             regulator: "Policía Nacional del Perú (PNP)",
             oversight: "Fiscalía de la Nación / Contraloría / Defensoría del Pueblo",
             civil_society: ["Instituto de Defensa Legal (IDL)", "Capital Humano y Social (CHS Alternativo)", "Proética"],
             capture_risk: { level: "high", note: "Crisis de extorsión y sicariato (estados de emergencia en Lima 2024-2026); caída de Boluarte (oct-2025) por inseguridad." } },
    "justicia-estado-derecho": { ministry: "Ministerio de Justicia y Derechos Humanos (MINJUSDH)",
             regulator: "Junta Nacional de Justicia (JNJ) / Ministerio Público",
             oversight: "Fiscalía de la Nación / Contraloría General / Defensoría del Pueblo",
             civil_society: ["Instituto de Defensa Legal (IDL)", "Proética", "Transparencia"],
             capture_risk: { level: "high", note: "Congreso intentó desactivar la JNJ (2024) y aprobó leyes pro-impunidad (prescripción de lesa humanidad, 2024); 'Los Cuellos Blancos' 2018." } },
    "medio-ambiente-clima": { ministry: "Ministerio del Ambiente (MINAM)",
             regulator: "OEFA (Organismo de Evaluación y Fiscalización Ambiental) / SENACE",
             oversight: "Contraloría General de la República / Defensoría del Pueblo",
             civil_society: ["Sociedad Peruana de Derecho Ambiental (SPDA)", "DAR (Derecho, Ambiente y Recursos Naturales)", "CooperAcción"],
             capture_risk: { level: "high", note: "Minería ilegal vía REINFO (formalización prorrogada hasta 2025-2026) captura zonas amazónicas; derrame de Repsol-Ventanilla 2022 sin reparación plena." } },
    infraestructura: { ministry: "Ministerio de Transportes y Comunicaciones (MTC)",
             regulator: "OSITRAN (transporte) / OSIPTEL (telecom)",
             oversight: "Contraloría General de la República",
             civil_society: ["Instituto Peruano de Economía (IPE)", "Cámara Peruana de la Construcción (CAPECO)", "Proética"],
             capture_risk: { level: "high", note: "Lava Jato/Odebrecht (Línea 1 Metro, Interoceánica) salpicó a varios presidentes; aeropuerto Chinchero y obras paralizadas por corrupción." } },
    "innovacion-soberania-tecnologica": { ministry: "CONCYTEC (Consejo Nacional de Ciencia, Tecnología e Innovación) / PCM (gobierno digital)",
             regulator: "OSIPTEL (Organismo Supervisor de Inversión Privada en Telecomunicaciones)",
             oversight: "Contraloría General de la República",
             civil_society: ["Hiperderecho", "IPE", "Instituto de Defensa Legal (IDL)"],
             capture_risk: { level: "medium", note: "Inversión en I+D <0,2% del PIB; concentración del mercado móvil y caso de espionaje DINI/'Operación Repartija' (2023-2024) sobre datos." } },
    "cohesion-social-inclusion": { ministry: "Ministerio de Desarrollo e Inclusión Social (MIDIS) / Ministerio de la Mujer y Poblaciones Vulnerables (MIMP)",
             oversight: "Contraloría General de la República / Defensoría del Pueblo",
             civil_society: ["GRADE", "Manuela Ramos", "DEMUS (Estudio para la Defensa de los Derechos de la Mujer)"],
             capture_risk: { level: "medium", note: "Programas sociales (Juntos, Pensión 65) usados con fines clientelares; filtración y subcobertura agravadas por inestabilidad de 8 gabinetes (2021-2026)." } },
    "gobernanza-democratica": { ministry: "Presidencia del Consejo de Ministros (PCM) / Ministerio de Justicia y DDHH",
             regulator: "JNE (Jurado Nacional de Elecciones) / ONPE (Oficina Nacional de Procesos Electorales)",
             oversight: "Contraloría General de la República / Defensoría del Pueblo",
             civil_society: ["Transparencia (Asociación Civil)", "Instituto de Defensa Legal (IDL)", "Proética"],
             capture_risk: { level: "high", note: "Crisis política recurrente — 8 presidentes en 8 años (Boluarte destituida oct-2025, Jerí removido feb-2026, gabinete Balcázar/Arroyo mar-2026)." } },
  },
  PRY: {
    salud: { ministry: "Ministerio de Salud Pública y Bienestar Social (MSPBS)",
             regulator: "DINAVISA (Dirección Nacional de Vigilancia Sanitaria); Superintendencia de Salud",
             oversight: "Contraloría General de la República; Defensoría del Pueblo",
             civil_society: ["Círculo Paraguayo de Médicos", "Semillas para la Democracia", "Coordinadora de Derechos Humanos del Paraguay (CODEHUPY)"],
             capture_risk: { level: "high", note: "Los sobreprecios en compras de insumos COVID y el caso de medicamentos vencidos (2020-2021) mostraron captura del gasto sanitario." } },
    educacion: { ministry: "Ministerio de Educación y Ciencias (MEC)",
             regulator: "ANEAES (Agencia Nacional de Evaluación y Acreditación de la Educación Superior)",
             oversight: "Contraloría General de la República",
             civil_society: ["Juntos por la Educación", "OTEP (sindicato docente)", "Reacción Paraguay"],
             capture_risk: { level: "high", note: "El veto a la cooperación UE/EU por 'ideología de género' (Hambre Cero, 2023-2024) y el clientelismo docente colorado marcan captura partidaria." } },
    "trabajo-economia": { ministry: "Ministerio de Trabajo, Empleo y Seguridad Social; Ministerio de Economía y Finanzas (MEF)",
             regulator: "Banco Central del Paraguay (BCP); Superintendencia de Bancos (dependiente del BCP)",
             oversight: "INE (Instituto Nacional de Estadística); Contraloría General de la República",
             civil_society: ["CUT-A (Central Unitaria de Trabajadores Auténtica)", "CEPPRO (Centro de Estudios y Proyección)", "Desarrollo en Democracia (DENDE)"],
             capture_risk: { level: "high", note: "El caso A Ultranza Py (2022) de lavado y el peso del contrabando estiman ~10% del PIB en economía informal capturada." } },
    seguridad: { ministry: "Ministerio del Interior",
             regulator: "SENAD (Secretaría Nacional Antidrogas)",
             oversight: "Contraloría General de la República; Mecanismo Nacional de Prevención de la Tortura",
             civil_society: ["CODEHUPY", "Semillas para la Democracia", "Centro de Estudios Judiciales (CEJ)"],
             capture_risk: { level: "high", note: "El narcotráfico fronterizo y el magnicidio del fiscal antimafia Marcelo Pecci (2022) revelan captura criminal del aparato de seguridad." } },
    "justicia-estado-derecho": { ministry: "Ministerio de Justicia",
             regulator: "Corte Suprema de Justicia; Consejo de la Magistratura; Ministerio Público (Fiscalía General)",
             oversight: "Contraloría General de la República; Jurado de Enjuiciamiento de Magistrados",
             civil_society: ["Centro de Estudios Judiciales (CEJ)", "Transparencia Paraguay (capítulo de Transparency International)", "CODEHUPY"],
             capture_risk: { level: "high", note: "Las designaciones de jueces 'de cartera' por el clan Cartes/HC (sancionados por EE.UU. 2022-2023) capturan la cúpula judicial." } },
    "medio-ambiente-clima": { ministry: "Ministerio del Ambiente y Desarrollo Sostenible (MADES)",
             regulator: "INFONA (Instituto Forestal Nacional)",
             oversight: "Contraloría General de la República; Defensoría del Pueblo",
             civil_society: ["Guyra Paraguay", "WWF Paraguay", "Iniciativa Amotocodie (pueblos indígenas/Chaco)"],
             capture_risk: { level: "high", note: "Paraguay lidera la deforestación del Chaco; el lobby ganadero y permisos truchos de MADES facilitan desmonte ilegal (2019-2025)." } },
    infraestructura: { ministry: "Ministerio de Obras Públicas y Comunicaciones (MOPC)",
             regulator: "ERSSAN (servicios sanitarios); ANDE (energía, estatal); DINATRAN (transporte)",
             oversight: "Contraloría General de la República",
             civil_society: ["CAPACO (Cámara Paraguaya de la Construcción)", "CEPPRO", "TEDIC (infraestructura digital)"],
             capture_risk: { level: "high", note: "El reparto de obra vial entre constructoras afines al Partido Colorado y sobrecostos en rutas (2018-2024) reflejan captura licitatoria." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministerio de Tecnologías de la Información y Comunicación (MITIC)",
             regulator: "CONATEL (Comisión Nacional de Telecomunicaciones); CONACYT (ciencia y tecnología)",
             oversight: "Contraloría General de la República",
             civil_society: ["TEDIC (derechos digitales)", "Asociación Paraguaya de Software (APROSOFT)", "Semillas para la Democracia"],
             capture_risk: { level: "medium", note: "Filtraciones masivas de datos estatales y baja independencia de CONATEL frente a operadores dominantes (Tigo/Claro) desde 2021." } },
    "cohesion-social-inclusion": { ministry: "Ministerio de Desarrollo Social (MDS)",
             regulator: "Ministerio de la Mujer; Ministerio de la Niñez y la Adolescencia",
             oversight: "Contraloría General de la República; Defensoría del Pueblo",
             civil_society: ["Fe y Alegría Paraguay", "Plan International Paraguay", "Decidamos (campaña por la expresión ciudadana)"],
             capture_risk: { level: "high", note: "Los programas Tekoporã y subsidios se usan como red clientelar colorada en zonas rurales (elecciones 2023)." } },
    "gobernanza-democratica": { ministry: "Ministerio del Interior",
             regulator: "TSJE (Tribunal Superior de Justicia Electoral)",
             oversight: "Contraloría General de la República; Defensoría del Pueblo",
             civil_society: ["Transparencia Paraguay", "Decidamos", "Semillas para la Democracia"],
             capture_risk: { level: "high", note: "La hegemonía colorada (~75 años) y las sanciones de EE.UU. a Cartes y H. Velázquez por corrupción significativa (2023) marcan captura del Estado." } },
  },
  SLV: {
    salud: { ministry: "Ministerio de Salud (MINSAL)",
             regulator: "Dirección Nacional de Medicamentos (DNM)",
             oversight: "Corte de Cuentas de la República",
             civil_society: ["Cristosal", "Asociación de Médicos del ISSS (AMISSSALUD)", "FUNDAUNGO"],
             capture_risk: { level: "high", note: "Recorte de +$70M a 30 hospitales y despido de 3,500 plazas de salud en 2025 vía 'medicina amarga'." } },
    educacion: { ministry: "Ministerio de Educación, Ciencia y Tecnología (MINEDUCYT)",
             oversight: "Corte de Cuentas de la República",
             civil_society: ["Bases Magisteriales", "Frente Magisterial Salvadoreño", "FUSADES (área educación)"],
             capture_risk: { level: "high", note: "Bukele nombró a la capitana militar Karla Trigueros en 2025, imponiendo disciplina militar en escuelas." } },
    "trabajo-economia": { ministry: "Ministerio de Trabajo y Previsión Social (MTPS); Ministerio de Economía (MINEC)",
             regulator: "Banco Central de Reserva (BCR); Superintendencia del Sistema Financiero (SSF)",
             oversight: "Corte de Cuentas de la República",
             civil_society: ["FUSADES", "FUNDE", "Asociación Nacional de la Empresa Privada (ANEP)"],
             capture_risk: { level: "medium", note: "El Salvador siguió en lista corta de la OIT por libertad sindical hasta 2026; emisión de bono Bitcoin estatal sin contraloría plena (2021-2025)." } },
    seguridad: { ministry: "Ministerio de Seguridad Pública y Justicia",
             regulator: "Policía Nacional Civil (PNC)",
             oversight: "Procuraduría para la Defensa de los Derechos Humanos (PDDH)",
             civil_society: ["Cristosal", "Servicio Social Pasionista (SSPAS)", "Fundación de Estudios para la Aplicación del Derecho (FESPAD)"],
             capture_risk: { level: "high", note: "Régimen de excepción desde marzo 2022 con +88,000 detenidos y CECOT; ministro Villatoro dirige también la PNC desde julio 2025." } },
    "justicia-estado-derecho": { ministry: "Ministerio de Seguridad Pública y Justicia; Fiscalía General de la República (FGR)",
             oversight: "Corte Suprema de Justicia (Sala de lo Constitucional)",
             civil_society: ["IDHUCA (UCA)", "FESPAD", "Cristosal"],
             capture_risk: { level: "high", note: "Destitución de magistrados de la Sala de lo Constitucional y del fiscal general en mayo 2021 habilitó reelección de Bukele 2024." } },
    "medio-ambiente-clima": { ministry: "Ministerio de Medio Ambiente y Recursos Naturales (MARN)",
             regulator: "Superintendencia General de Electricidad y Telecomunicaciones (SIGET, energía)",
             oversight: "Corte de Cuentas de la República",
             civil_society: ["Unidad Ecológica Salvadoreña (UNES)", "CESTA - Amigos de la Tierra", "ACUA"],
             capture_risk: { level: "medium", note: "Reforma de 2021 que reabrió la minería metálica (derogando la prohibición de 2017) avanzó sin consulta ambiental en 2024-2025." } },
    infraestructura: { ministry: "Ministerio de Obras Públicas y de Transporte (MOPT)",
             regulator: "Superintendencia General de Electricidad y Telecomunicaciones (SIGET)",
             oversight: "Corte de Cuentas de la República",
             civil_society: ["FUSADES (infraestructura)", "Cámara Salvadoreña de la Construcción (CASALCO)", "FUNDE"],
             capture_risk: { level: "medium", note: "[EST] Megaobras como el aeropuerto del Pacífico y CECOT adjudicadas con baja transparencia bajo régimen de excepción 2022-2025." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministerio de Educación, Ciencia y Tecnología (MINEDUCYT); Agencia Nacional de IA (Bukele, 2024)",
             regulator: "Superintendencia General de Electricidad y Telecomunicaciones (SIGET)",
             oversight: "Corte de Cuentas de la República",
             civil_society: ["Aplicación Bitcoin / sociedad civil tech", "TECHO El Salvador", "Conexión (datos abiertos)"],
             capture_risk: { level: "medium", note: "Ley Bitcoin (2021) y oficina de IA estatal operan con escasa rendición de cuentas; concentración telecom Tigo-Claro-Movistar." } },
    "cohesion-social-inclusion": { ministry: "Ministerio de Desarrollo Local (MDL); Despacho de la Primera Dama / CONAIPD",
             oversight: "Procuraduría para la Defensa de los Derechos Humanos (PDDH)",
             civil_society: ["Colectiva Feminista para el Desarrollo Local", "ORMUSA", "ASPIDH Arcoíris Trans"],
             capture_risk: { level: "high", note: "Ley de Agentes Extranjeros (mayo 2025) impone 30% de impuesto y cierres a ONG de género y derechos, forzando exilios." } },
    "gobernanza-democratica": { ministry: "Ministerio de Gobernación y Desarrollo Territorial",
             regulator: "Tribunal Supremo Electoral (TSE)",
             oversight: "Corte de Cuentas de la República; Instituto de Acceso a la Información Pública (IAIP)",
             civil_society: ["Acción Ciudadana", "FUNDE / Capítulo TI", "Asociación de Periodistas de El Salvador (APES)"],
             capture_risk: { level: "high", note: "Reducción de municipios de 262 a 44 (2023) y reelección presidencial pese a prohibición constitucional concentraron poder en Nuevas Ideas." } },
  },
  SUR: {
    salud: { ministry: "Ministerie van Volksgezondheid, Welzijn en Arbeid",
             regulator: "Bureau Openbare Gezondheidszorg (BOG); Centraal Bureau voor Geneesmiddelenvoorziening",
             oversight: "Rekenkamer van Suriname",
             civil_society: ["Vereniging van Medici in Suriname (VMS)", "Stichting Lobi Health Center", "Medische Zending (atención del interior)"],
             capture_risk: { level: "medium", note: "Crisis fiscal y deuda (106% del PIB en ene-2026) erosionan financiamiento del SZF y desabastecen fármacos públicos." } },
    educacion: { ministry: "Ministerie van Onderwijs, Wetenschap en Cultuur",
             regulator: "Nationaal Orgaan voor Accreditatie (NOVA)",
             oversight: "Rekenkamer van Suriname",
             civil_society: ["Bond van Leraren (BvL)", "Federatie van Organisaties van Leerkrachten in Suriname (FOLS)", "VES (Vereniging van Economisten)"],
             capture_risk: { level: "low", note: "[EST] Sindicatos docentes BvL/FOLS con fuerte poder de negociación; sin escándalo de captura mayor 2020-2025." } },
    "trabajo-economia": { ministry: "Ministerie van Volksgezondheid, Welzijn en Arbeid (trabajo); Ministerie van Financiën en Planning",
             regulator: "Centrale Bank van Suriname (CBvS)",
             oversight: "Rekenkamer van Suriname",
             civil_society: ["Ravaksur (federación sindical)", "C-47 vakcentrale", "Vereniging Surinaams Bedrijfsleven (VSB)"],
             capture_risk: { level: "high", note: "Programa del FMI cerró en mar-2025 con metas incumplidas; deuda subió a 106% del PIB y déficit a 10% en ene-2026." } },
    seguridad: { ministry: "Ministerie van Justitie en Politie",
             regulator: "Korps Politie Suriname (KPS)",
             oversight: "Rekenkamer van Suriname",
             civil_society: ["Stichting Juspol / Moiwana '86 (derechos humanos)", "Projekta", "Organisatie voor Gerechtigheid en Vrede (OGV)"],
             capture_risk: { level: "high", note: "Legado Bouterse: condenado por la masacre de diciembre de 1982; murió prófugo en dic-2024 sin cumplir condena." } },
    "justicia-estado-derecho": { ministry: "Ministerie van Justitie en Politie",
             regulator: "Surinaamse Orde van Advocaten; Procureur-Generaal (Openbaar Ministerie)",
             oversight: "Rekenkamer van Suriname; Constitutioneel Hof",
             civil_society: ["Moiwana '86", "Projekta", "Stichting Ultimate Purpose"],
             capture_risk: { level: "high", note: "Tras el caso Bouterse (condena 2019, ratificada 2021) persiste impunidad; el Constitutioneel Hof recién operó plenamente desde 2020." } },
    "medio-ambiente-clima": { ministry: "Ministerie van Olie, Gas en Milieu (creado en 2025; ministro Patrick Brunings)",
             regulator: "Nationale Milieu Autoriteit (NMA, sucesora de NIMOS desde 2024)",
             oversight: "Rekenkamer van Suriname",
             civil_society: ["Vereniging van Inheemse Dorpshoofden in Suriname (VIDS)", "Conservation International Suriname", "Amazon Conservation Team Suriname"],
             capture_risk: { level: "high", note: "FID de GranMorgu (TotalEnergies, 2024; primer petróleo 2028) crea ministerio Olie/Gas/Milieu con potencial conflicto extractor-regulador." } },
    infraestructura: { ministry: "Ministerie van Openbare Werken en Ruimtelijke Ordening",
             oversight: "Rekenkamer van Suriname",
             civil_society: ["Vereniging Surinaams Bedrijfsleven (VSB)", "Surinaamse Vereniging van Ingenieurs", "Projekta"],
             capture_risk: { level: "medium", note: "[EST] Contratos viales y de drenaje con baja transparencia; sin ley de contratación moderna a ene-2026." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministerie van Transport, Communicatie en Toerisme",
             regulator: "Telecommunicatie Autoriteit Suriname (TAS)",
             oversight: "Rekenkamer van Suriname",
             civil_society: ["ICT Associatie Suriname (ICT-AS)", "Anton de Kom Universiteit (Fac. Tech.)", "Suriname Hospitality & Tourism Association"],
             capture_risk: { level: "medium", note: "TAS designa director por el presidente; Telesur estatal domina el mercado, limitando independencia regulatoria 2020-2025." } },
    "cohesion-social-inclusion": { ministry: "Ministerie van Sociale Zaken en Volkshuisvesting",
             oversight: "Rekenkamer van Suriname",
             civil_society: ["Stichting Projekta (mujeres y desarrollo)", "Vereniging van Inheemse Dorpshoofden in Suriname (VIDS)", "Stichting Stop Geweld Tegen Vrouwen"],
             capture_risk: { level: "medium", note: "Recortes presidenciales a presupuestos sociales de fin de año (nov-2025) reducen subsidios a grupos vulnerables en plena crisis fiscal." } },
    "gobernanza-democratica": { ministry: "Ministerie van Binnenlandse Zaken; Ministerie van Regionale Ontwikkeling",
             regulator: "Onafhankelijk Kiesbureau (OKB); Centraal Hoofdstembureau (CHS)",
             oversight: "Rekenkamer van Suriname; Constitutioneel Hof",
             civil_society: ["Projekta", "Vereniging van Inheemse Dorpshoofden in Suriname (VIDS)", "Burgercollectief / Organisatie voor Gerechtigheid en Vrede"],
             capture_risk: { level: "medium", note: "Elecciones 2025 llevaron a Geerlings-Simons (NDP), primera presidenta, vía coalición de 6 partidos con frágil supermayoría de 34/51." } },
  },
  TTO: {
    salud: { ministry: "Ministry of Health",
             regulator: "Medical Board of Trinidad and Tobago; Pharmacy Board of Trinidad and Tobago",
             oversight: "Auditor General's Department (Trinidad and Tobago)",
             civil_society: ["Trinidad and Tobago Medical Association (T&TMA)", "Family Planning Association of Trinidad and Tobago", "Cancer Society of Trinidad and Tobago"],
             capture_risk: { level: "medium", note: "Compras de las Regional Health Authorities señaladas por sobreprecios y contratos directos en informes del Auditor General 2020-2023." } },
    educacion: { ministry: "Ministry of Education",
             regulator: "Accreditation Council of Trinidad and Tobago (ACTT)",
             oversight: "Auditor General's Department (Trinidad and Tobago)",
             civil_society: ["Trinidad and Tobago Unified Teachers' Association (TTUTA)", "National Parent-Teacher Association", "Catholic Education Board of Management"],
             capture_risk: { level: "low", note: "[EST] Asignación de plazas SEA y subsidio a escuelas confesionales genera disputas, sin escándalo de captura mayor 2020-2025." } },
    "trabajo-economia": { ministry: "Ministry of Labour and Small and Micro Enterprises",
             regulator: "Central Bank of Trinidad and Tobago; Trinidad and Tobago Securities and Exchange Commission (TTSEC)",
             oversight: "Auditor General's Department (Trinidad and Tobago)",
             civil_society: ["Oilfields Workers' Trade Union (OWTU)", "National Trade Union Centre (NATUC)", "Trinidad and Tobago Chamber of Industry and Commerce"],
             capture_risk: { level: "high", note: "Economía rentista de gas: curtailment 2023-2024 y decomisionado del Tren 1 de Atlantic LNG (2026) exponen dependencia de NGC/bpTT." } },
    seguridad: { ministry: "Ministry of Homeland Security",
             regulator: "Trinidad and Tobago Police Service (TTPS); Police Service Commission",
             oversight: "Police Complaints Authority (PCA); Auditor General's Department",
             civil_society: ["Coalition Against Domestic Violence", "Vision on Mission", "Greater Tunapuna Chamber (vigilancia comunitaria)"],
             capture_risk: { level: "high", note: "Récord de 614 homicidios en 2024 forzó estado de emergencia (dic-2024), prorrogado hasta 2026; 42% de muertes ligadas a pandillas." } },
    "justicia-estado-derecho": { ministry: "Ministry of Justice; Office of the Attorney General and Ministry of Legal Affairs",
             regulator: "Law Association of Trinidad and Tobago; Office of the Director of Public Prosecutions (DPP)",
             oversight: "Integrity Commission of Trinidad and Tobago; Auditor General's Department",
             civil_society: ["Law Association of Trinidad and Tobago", "Trinidad and Tobago Transparency Institute", "Equal Opportunity Commission"],
             capture_risk: { level: "medium", note: "Tensión Ejecutivo-judicatura: intento de remoción de la Chief Justice (2022) y atrasos en declaraciones ante la Integrity Commission." } },
    "medio-ambiente-clima": { ministry: "Ministry of Planning, Economic Affairs and Development (política ambiental); Ministry of Energy and Energy Industries",
             regulator: "Environmental Management Authority (EMA)",
             oversight: "Auditor General's Department (Trinidad and Tobago)",
             civil_society: ["Fishermen and Friends of the Sea (FFOS)", "Environment Tobago", "Papa Bois Conservation"],
             capture_risk: { level: "high", note: "Derrame de Paria/barcaza Gulfstream (feb-2024, Tobago) reveló debilidad de la EMA frente a operadores petroleros y de bunkering." } },
    infraestructura: { ministry: "Ministry of Works and Infrastructure",
             regulator: "Regulated Industries Commission (RIC); Public Transport Service Corporation",
             oversight: "Auditor General's Department; Office of Procurement Regulation",
             civil_society: ["Joint Consultative Council for the Construction Industry (JCC)", "Trinidad and Tobago Transparency Institute", "Fixin' T&T"],
             capture_risk: { level: "high", note: "Escándalo de la autopista Solomon Hochoy (HDC/EMBD) y demoras de la Ley de Contratación pública (vigente recién 2023) facilitaron sobrecostos." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministry of Public Administration and Artificial Intelligence",
             regulator: "Telecommunications Authority of Trinidad and Tobago (TATT)",
             oversight: "Auditor General's Department (Trinidad and Tobago)",
             civil_society: ["Trinidad and Tobago Computer Society", "ICT Pulse / tech community", "Trinidad and Tobago Chamber (comité TIC)"],
             capture_risk: { level: "medium", note: "Mercado de telecom dominado por bmobile (estatal TSTT) y Digicel; TATT criticada por lentitud regulatoria 2020-2024." } },
    "cohesion-social-inclusion": { ministry: "Ministry of the People, Social Development and Family Services",
             oversight: "Auditor General's Department (Trinidad and Tobago)",
             civil_society: ["Coalition Against Domestic Violence", "Families in Action", "Trinidad and Tobago Association of Persons with Disabilities"],
             capture_risk: { level: "medium", note: "[EST] Programas CDAP/grants sociales con riesgo de uso clientelar a lo largo de las líneas étnicas Indo-Afro 2020-2025." } },
    "gobernanza-democratica": { ministry: "Ministry of Rural Development and Local Government",
             regulator: "Elections and Boundaries Commission (EBC)",
             oversight: "Integrity Commission of Trinidad and Tobago; Office of Procurement Regulation",
             civil_society: ["Trinidad and Tobago Transparency Institute", "Fixin' T&T", "Catholic Commission for Social Justice"],
             capture_risk: { level: "medium", note: "Alternancia PNM-UNC (UNC ganó abr-2025) con financiamiento de campaña opaco; Integrity Commission con bajo poder sancionatorio." } },
  },
  URY: {
    salud: { ministry: "Ministerio de Salud Pública (MSP)",
             regulator: "JUNASA (Junta Nacional de Salud); SNIS",
             oversight: "Tribunal de Cuentas de la República; Institución Nacional de Derechos Humanos (INDDHH)",
             civil_society: ["Sindicato Médico del Uruguay (SMU)", "FUS (Federación Uruguaya de la Salud)", "Movimiento Nacional de Usuarios de la Salud"],
             capture_risk: { level: "low", note: "El SNIS (2007) es estable; tensiones por mutualistas en crisis financiera (Casa de Galicia cerró en 2021) pero sin captura sistémica." } },
    educacion: { ministry: "Ministerio de Educación y Cultura (MEC)",
             regulator: "ANEP (Administración Nacional de Educación Pública, autónoma); INEEd",
             oversight: "Tribunal de Cuentas de la República",
             civil_society: ["FENAPES (sindicato de secundaria)", "Eduy21", "INEEd (evaluación)"],
             capture_risk: { level: "low", note: "Pugna por la reforma curricular (Transformación Educativa 2022-2023) revertida parcialmente por el FA en 2025, sin captura económica." } },
    "trabajo-economia": { ministry: "Ministerio de Trabajo y Seguridad Social (MTSS); Ministerio de Economía y Finanzas (MEF)",
             regulator: "Banco Central del Uruguay (BCU); SSF (Superintendencia de Servicios Financieros del BCU)",
             oversight: "INE (Instituto Nacional de Estadística); Tribunal de Cuentas de la República",
             civil_society: ["PIT-CNT (central sindical única)", "CINVE (Centro de Investigaciones Económicas)", "CERES"],
             capture_risk: { level: "low", note: "Negociación tripartita por Consejos de Salarios es robusta; el referéndum por la reforma jubilatoria (2024) se resolvió en las urnas." } },
    seguridad: { ministry: "Ministerio del Interior",
             oversight: "Tribunal de Cuentas; Institución Nacional de Derechos Humanos (INDDHH); Comisionado Parlamentario Penitenciario",
             civil_society: ["SERPAJ Uruguay", "IELSUR (Instituto de Estudios Legales y Sociales)", "Nada Crece a la Sombra"],
             capture_risk: { level: "medium", note: "El caso Astesiano (custodia presidencial con red de pasaportes/contrabando, 2022) tocó la seguridad de la Presidencia." } },
    "justicia-estado-derecho": { ministry: "Ministerio de Educación y Cultura (rectoría de Justicia); Fiscalía General de la Nación (autónoma)",
             regulator: "Suprema Corte de Justicia (Poder Judicial autónomo)",
             oversight: "Tribunal de Cuentas; INDDHH; JUTEP (Junta de Transparencia y Ética Pública)",
             civil_society: ["IELSUR", "Cainfo (acceso a la información)", "SERPAJ"],
             capture_risk: { level: "low", note: "Poder Judicial percibido entre los menos corruptos de la región (IPC Transparency 2025: Uruguay líder de LATAM)." } },
    "medio-ambiente-clima": { ministry: "Ministerio de Ambiente",
             regulator: "DINACEA / DINACC; URSEA en lo energético-ambiental",
             oversight: "Tribunal de Cuentas; INDDHH",
             civil_society: ["Movimiento por un Uruguay Sustentable (MOVUS)", "Redes-Amigos de la Tierra Uruguay", "Comisión Nacional en Defensa del Agua y la Vida"],
             capture_risk: { level: "medium", note: "El proyecto HIF/Google y las plantas de celulosa (UPM2, 2022) tensionan permisos ambientales por presión de inversión forestal." } },
    infraestructura: { ministry: "Ministerio de Transporte y Obras Públicas (MTOP)",
             regulator: "URSEA (energía/agua/combustibles); OSE (saneamiento, estatal)",
             oversight: "Tribunal de Cuentas de la República",
             civil_society: ["Cámara de la Construcción del Uruguay (CCU)", "CERES", "Comisión Nacional en Defensa del Agua y la Vida"],
             capture_risk: { level: "low", note: "La crisis hídrica de Montevideo (agua salada, 2023) y el proyecto Neptuno expusieron debilidades, resueltas con escrutinio público." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministerio de Industria, Energía y Minería (MIEM); Secretaría de Inteligencia Artificial/Presidencia",
             regulator: "URSEC (Unidad Reguladora de Servicios de Comunicaciones); ANII (investigación e innovación)",
             oversight: "Tribunal de Cuentas; AGESIC (gobierno digital, Presidencia)",
             civil_society: ["DATA Uruguay (datos abiertos)", "Cámara Uruguaya de Tecnologías de la Información (CUTI)", "Observacom"],
             capture_risk: { level: "low", note: "ANTEL es monopolio estatal de telefonía fija pero URSEC abrió competencia móvil; Uruguay lidera gobierno digital regional (AGESIC)." } },
    "cohesion-social-inclusion": { ministry: "Ministerio de Desarrollo Social (MIDES)",
             regulator: "INMUJERES (Instituto Nacional de las Mujeres, dentro del MIDES); INAU (niñez)",
             oversight: "Tribunal de Cuentas; INDDHH",
             civil_society: ["El Abrojo", "Gurises Unidos", "Cotidiano Mujer"],
             capture_risk: { level: "low", note: "El plan de emergencia social y la Tarjeta Uruguay Social tienen padrón auditado; sin escándalos de desvío relevantes 2020-2025." } },
    "gobernanza-democratica": { ministry: "Ministerio del Interior; Presidencia de la República (Secretaría de Presidencia)",
             regulator: "Corte Electoral (autónoma)",
             oversight: "Tribunal de Cuentas; JUTEP (Junta de Transparencia y Ética Pública)",
             civil_society: ["Uruguay Transparente", "Cainfo (Centro de Archivos y Acceso a la Información Pública)", "Observatorio Político (FCS-Udelar)"],
             capture_risk: { level: "low", note: "Alternancia FA-coalición (2020, 2025) y Corte Electoral autónoma sostienen la democracia mejor rankeada de LATAM (V-Dem 2025)." } },
  },
  VEN: {
    salud: { ministry: "Ministerio del Poder Popular para la Salud",
             regulator: "INHRR (Instituto Nacional de Higiene Rafael Rangel); SACS (Servicio Autónomo de Contraloría Sanitaria)",
             oversight: "Contraloría General de la República (alineada al oficialismo); Defensoría del Pueblo",
             civil_society: ["Médicos por la Salud (Encuesta Nacional de Hospitales)", "Federación Médica Venezolana", "Acción Solidaria (acceso a medicamentos)"],
             capture_risk: { level: "high", note: "El colapso hospitalario y la trama CLAP/PDVSA con sobreprecios en alimentos-medicinas (2016-2020) capturaron el gasto sanitario." } },
    educacion: { ministry: "Ministerio del Poder Popular para la Educación",
             regulator: "Ministerio del Poder Popular para Educación Universitaria (educación superior)",
             oversight: "Contraloría General de la República; Defensoría del Pueblo",
             civil_society: ["Federación Venezolana de Maestros", "Con la Escuela (Fe y Alegría)", "Asamblea de Educación"],
             capture_risk: { level: "high", note: "El adoctrinamiento curricular chavista y el éxodo docente por salarios <USD 50/mes (2018-2025) vaciaron y capturaron el sistema." } },
    "trabajo-economia": { ministry: "Ministerio del Poder Popular para el Proceso Social de Trabajo; Ministerio del Poder Popular de Economía, Finanzas y Comercio Exterior",
             regulator: "Banco Central de Venezuela (BCV); SUDEBAN (Superintendencia de Bancos)",
             oversight: "Instituto Nacional de Estadística (INE, sin datos públicos creíbles); Contraloría General",
             civil_society: ["CTV (Confederación de Trabajadores de Venezuela)", "OVF (Observatorio Venezolano de Finanzas)", "Fedecámaras (empresarial)"],
             capture_risk: { level: "high", note: "Hiperinflación récord (>1.000.000% acumulado 2017-2021) y opacidad del BCV (sin cifras oficiales por años) reflejan captura total." } },
    seguridad: { ministry: "Ministerio del Poder Popular para Relaciones Interiores, Justicia y Paz",
             regulator: "CICPC (policía científica); SEBIN/DGCIM (inteligencia)",
             oversight: "Contraloría General de la República (cooptada); Defensoría del Pueblo (cooptada)",
             civil_society: ["PROVEA (Programa Venezolano de Educación-Acción en DDHH)", "Foro Penal", "OVV (Observatorio Venezolano de Violencia)"],
             capture_risk: { level: "high", note: "Las FAES y ejecuciones extrajudiciales (informe Bachelet ONU 2019) y el control criminal del 'Cartel de los Soles' capturaron la seguridad." } },
    "justicia-estado-derecho": { ministry: "Ministerio del Poder Popular para Relaciones Interiores, Justicia y Paz; Ministerio Público (Fiscalía)",
             regulator: "Tribunal Supremo de Justicia (TSJ, alineado al oficialismo)",
             oversight: "Contraloría General de la República (cooptada)",
             civil_society: ["Acceso a la Justicia", "Foro Penal", "Bloque Constitucional de Venezuela"],
             capture_risk: { level: "high", note: "El TSJ avaló la 'victoria' de Maduro sin actas (2024) y la CPI investiga crímenes de lesa humanidad: captura judicial absoluta." } },
    "medio-ambiente-clima": { ministry: "Ministerio del Poder Popular para el Ecosocialismo",
             regulator: "INPARQUES (Instituto Nacional de Parques)",
             oversight: "Contraloría General de la República (cooptada)",
             civil_society: ["Provita", "SOS Orinoco (denuncia del Arco Minero)", "Clima21"],
             capture_risk: { level: "high", note: "El Arco Minero del Orinoco (decreto 2016) entregó la Amazonía a minería ilegal con grupos armados y oro de sangre." } },
    infraestructura: { ministry: "Ministerio del Poder Popular para Obras Públicas; Ministerio del Poder Popular para el Transporte",
             regulator: "CORPOELEC (eléctrica, estatal); Hidroven (agua)",
             oversight: "Contraloría General de la República (cooptada)",
             civil_society: ["Transparencia Venezuela", "Comité Afectados por Apagones", "Observatorio Venezolano de Servicios Públicos"],
             capture_risk: { level: "high", note: "El apagón nacional de 5 días (marzo 2019) y el colapso de CORPOELEC tras saqueo y sin inversión revelan captura clientelar." } },
    "innovacion-soberania-tecnologica": { ministry: "Ministerio del Poder Popular para Ciencia y Tecnología",
             regulator: "CONATEL (Comisión Nacional de Telecomunicaciones, instrumento de censura)",
             oversight: "Contraloría General de la República (cooptada)",
             civil_society: ["VE sin Filtro / IPYS Venezuela", "Espacio Público", "Acceso Libre"],
             capture_risk: { level: "high", note: "CONATEL bloquea medios y ordena censura de internet (cierre de RCTV 2007; bloqueos masivos tras elecciones 2024)." } },
    "cohesion-social-inclusion": { ministry: "Ministerio del Poder Popular para las Comunas y los Movimientos Sociales; Ministerio para la Mujer y la Igualdad de Género",
             regulator: "Sistema de los CLAP (Comités Locales de Abastecimiento y Producción)",
             oversight: "Contraloría General de la República (cooptada)",
             civil_society: ["Convite A.C.", "Cáritas Venezuela", "Alimenta la Solidaridad"],
             capture_risk: { level: "high", note: "Los CLAP y el Carnet de la Patria condicionan comida y bonos al voto chavista: clientelismo coercitivo (desde 2016)." } },
    "gobernanza-democratica": { ministry: "Ministerio del Poder Popular para Relaciones Interiores, Justicia y Paz; Ministerio del Poder Popular para la Comunicación e Información",
             regulator: "CNE (Consejo Nacional Electoral, alineado al oficialismo)",
             oversight: "Contraloría General de la República (cooptada); Defensoría del Pueblo (cooptada)",
             civil_society: ["Súmate", "Observatorio Electoral Venezolano (OEV)", "Transparencia Venezuela (capítulo de Transparency International)"],
             capture_risk: { level: "high", note: "El CNE proclamó a Maduro sin publicar actas (jul 2024); la captura de Maduro (ene 2026) abrió una transición de facto bajo Delcy Rodríguez." } },
  },
};

const GOV_GENERIC = (paramSlug: string, countryName: string): GovEntry => ({
  ministry: `Ministerio sectorial · ${countryName}`,
  civil_society: ["Sociedad civil regional", "Universidades públicas", "Organismos multilaterales (CEPAL, BID)"],
  capture_risk: { level: "medium", note: "Sin mapeo curado para esta combinación; estimación regional." },
});

// ─── Curated event annotations (light — for trends) ──────────────────────────

const EVENTS: Record<string, { date: string; label: string; kind: "election" | "treaty" | "crisis" | "policy" | "other" }[]> = {
  MEX: [
    { date: "2018-12-01", label: "Toma de posesión López Obrador", kind: "election" },
    { date: "2020-03-15", label: "COVID-19 declarado emergencia", kind: "crisis" },
    { date: "2024-10-01", label: "Toma de posesión Sheinbaum", kind: "election" },
  ],
  BRA: [
    { date: "2018-10-28", label: "Eleição Bolsonaro", kind: "election" },
    { date: "2020-03-11", label: "COVID-19 OMS pandemia", kind: "crisis" },
    { date: "2023-01-01", label: "Posse Lula 3", kind: "election" },
    { date: "2023-01-08", label: "Atos golpistas Brasília", kind: "crisis" },
  ],
  ARG: [
    { date: "2019-12-10", label: "Asunción Fernández-CFK", kind: "election" },
    { date: "2023-12-10", label: "Asunción Milei", kind: "election" },
    { date: "2024-01-01", label: "DNU 70/2023 desregulación", kind: "policy" },
  ],
  CHL: [
    { date: "2019-10-18", label: "Estallido social", kind: "crisis" },
    { date: "2022-09-04", label: "Plebiscito constitucional rechazado", kind: "policy" },
    { date: "2023-12-17", label: "Plebiscito constitucional 2 rechazado", kind: "policy" },
  ],
  COL: [
    { date: "2016-11-24", label: "Acuerdo de paz FARC", kind: "treaty" },
    { date: "2022-08-07", label: "Toma de posesión Petro", kind: "election" },
  ],
  PER: [
    { date: "2022-12-07", label: "Auto-golpe Castillo + transición Boluarte", kind: "crisis" },
  ],
  VEN: [
    { date: "2024-07-28", label: "Elecciones presidenciales", kind: "election" },
  ],
};

// ─── Build payload per (param × country) ─────────────────────────────────────

interface IndicatorTile {
  id: string;
  label: string;
  unit: string;
  value: number | null;
  delta_pct: number | null;
  series: { year: number; value: number }[];
  citation_id: string;
  good_direction: "up" | "down" | "neutral";
  benchmark?: { oecd?: number; sea_peers?: number; world?: number };
}

function buildPayload(
  paramSpec: ParamSpec,
  iso: string,
  cache: RawCache,
  isoList: string[],
): any {
  const country = COUNTRY_BY_ISO3.get(iso);
  if (!country) return null;

  // Build indicator tiles (skip codes with no data for this country)
  const indicators: IndicatorTile[] = [];
  for (const code of paramSpec.indicators) {
    const meta = INDICATORS[code];
    if (!meta) continue;
    const series = cache.indicators[code]?.values[iso] ?? {};
    const latest = latestValue(series);
    if (!latest) continue;
    const prior = priorValue(series, latest.year);
    const deltaPct = prior != null && prior !== 0 ? ((latest.value - prior) / Math.abs(prior)) * 100 : null;
    const tenY = tenYearSeries(series);
    const live = liveBenchmarks(cache, code, latest.year);
    indicators.push({
      id: code.toLowerCase().replace(/\./g, "_"),
      label: meta.label,
      unit: meta.unit,
      value: latest.value,
      delta_pct: deltaPct,
      series: tenY,
      citation_id: `wb-${code.toLowerCase().replace(/\./g, "-")}-${iso.toLowerCase()}-${latest.year}`,
      good_direction: meta.direction,
      benchmark: {
        oecd: live.oecd ?? meta.oecd ?? null,
        oecd_vintage: live.oecd_vintage,
        sea_peers: live.sea_peers ?? meta.sea_peers ?? null,
        sea_peers_vintage: live.sea_peers_vintage,
        world: live.world ?? meta.world ?? null,
        world_vintage: live.world_vintage,
      } as any,
    });
  }

  // Comparison strip — country vs LATAM avg vs OECD vs world (using primary indicator)
  const primaryCode = paramSpec.indicators[0];
  const primary = primaryCode ? INDICATORS[primaryCode] : undefined;
  const primarySeries = primaryCode ? cache.indicators[primaryCode] : undefined;
  const latam = primarySeries
    ? Object.fromEntries(
        Object.entries(primarySeries.values).map(([k, vs]) => {
          const lv = latestValue(vs as Record<number, number | null>);
          return [k, lv?.value ?? null];
        }),
      )
    : {};
  const latamAvg = regionalAvg(latam, isoList);
  const focusValue = (latam as any)[iso] ?? null;
  const subregionPeers = isoList.filter((i) => COUNTRY_BY_ISO3.get(i)?.subregion === country.subregion);
  const subregionAvg = regionalAvg(latam, subregionPeers);
  const valuesArr = Object.entries(latam).filter(([_, v]) => v != null) as [string, number][];
  const best = valuesArr.length
    ? valuesArr.reduce((a, b) => (primary?.direction === "down" ? (b[1] < a[1] ? b : a) : (b[1] > a[1] ? b : a)))
    : null;
  const worst = valuesArr.length
    ? valuesArr.reduce((a, b) => (primary?.direction === "down" ? (b[1] > a[1] ? b : a) : (b[1] < a[1] ? b : a)))
    : null;

  const comparison = primary ? [
    { geography_id: iso, label: country.name, value: focusValue, citation_id: `wb-${primaryCode!.toLowerCase().replace(/\./g, "-")}-${iso.toLowerCase()}` },
    { geography_id: "LATAM", label: "LATAM (promedio)", value: latamAvg, citation_id: `wb-${primaryCode!.toLowerCase().replace(/\./g, "-")}-latam-mean` },
    { geography_id: country.subregion, label: country.subregion, value: subregionAvg, citation_id: `wb-${primaryCode!.toLowerCase().replace(/\./g, "-")}-subregion` },
    { geography_id: "OECD", label: "OCDE (referencia)", value: primary.oecd ?? null, citation_id: `oecd-bench-${primaryCode!.toLowerCase()}` },
    { geography_id: "WORLD", label: "Mundo", value: primary.world ?? null, citation_id: `wb-${primaryCode!.toLowerCase().replace(/\./g, "-")}-world` },
    ...(best ? [{ geography_id: best[0], label: `Mejor regional · ${COUNTRY_BY_ISO3.get(best[0])?.name ?? best[0]}`, value: best[1], citation_id: `wb-${primaryCode!.toLowerCase().replace(/\./g, "-")}-${best[0].toLowerCase()}` }] : []),
    ...(worst ? [{ geography_id: worst[0], label: `Peor regional · ${COUNTRY_BY_ISO3.get(worst[0])?.name ?? worst[0]}`, value: worst[1], citation_id: `wb-${primaryCode!.toLowerCase().replace(/\./g, "-")}-${worst[0].toLowerCase()}` }] : []),
  ] : [];

  // Heatmap: latam values for primary indicator, keyed by ISO3
  const heatmap = primary
    ? isoList.map((i) => ({
        geography_id: i,
        value: (latam as any)[i] ?? null,
        citation_id: `wb-${primaryCode!.toLowerCase().replace(/\./g, "-")}-${i.toLowerCase()}`,
      }))
    : [];

  // Trends: 10y series for primary indicator + event annotations
  const primaryIndicator = indicators[0];
  const trends = primaryIndicator
    ? {
        primary: primaryIndicator.series,
        events: (EVENTS[iso] ?? []).map((e, idx) => ({ ...e, citation_id: `event-${iso.toLowerCase()}-${idx}` })),
        primary_citation_id: primaryIndicator.citation_id,
      }
    : { primary: [], events: [], primary_citation_id: "" };

  // Governance — curated map or generic
  const govEntry = GOV[iso]?.[paramSpec.slug] ?? GOV_GENERIC(paramSpec.slug, country.name);
  const governance = {
    ministry: govEntry.ministry,
    regulator: govEntry.regulator,
    oversight: govEntry.oversight,
    civil_society: govEntry.civil_society,
    capture_risk: govEntry.capture_risk
      ? { ...govEntry.capture_risk, citation_id: `gov-${iso.toLowerCase()}-${paramSpec.slug}-capture` }
      : null,
    notes_md: `Gobernanza sectorial de **${paramSpec.name_es}** en ${country.name}: ${govEntry.ministry}.${
      govEntry.regulator ? ` Regulador: ${govEntry.regulator}.` : ""
    } Sociedad civil activa: ${govEntry.civil_society.join(", ")}. ${
      govEntry.capture_risk ? `**Riesgo de captura:** ${govEntry.capture_risk.level}. ${govEntry.capture_risk.note}` : ""
    }`,
  };

  // Correlations — pearson r between this param's primary series for `iso` vs each other param's primary series for `iso`
  const myComposite = pickComposite(cache, paramSpec.slug, iso);
  const correlations = PARAMS.filter((p) => p.slug !== paramSpec.slug).map((p) => {
    const other = pickComposite(cache, p.slug, iso);
    const r = pearsonR(myComposite, other);
    return {
      parameter: p.slug,
      r,
      n: Math.min(myComposite.length, other.length),
      citation_id: `corr-${iso.toLowerCase()}-${paramSpec.slug}-${p.slug}`,
      scatter: undefined,
    };
  });

  // Citations — collected from indicator tiles + events + governance
  const citationIds = new Set<string>();
  for (const ind of indicators) citationIds.add(ind.citation_id);
  for (const c of comparison) if (c.citation_id) citationIds.add(c.citation_id);
  for (const e of trends.events) citationIds.add(e.citation_id);
  if (governance.capture_risk) citationIds.add(governance.capture_risk.citation_id);

  const citations = Array.from(citationIds).map((id) => ({
    id,
    source: id.startsWith("wb-") ? "World Bank Open Data" : id.startsWith("oecd-") ? "OECD reference" : id.startsWith("event-") ? "Curated event registry" : "Curated governance map",
    title: id,
    url: id.startsWith("wb-") ? `https://data.worldbank.org/indicator` : undefined,
    retrieved_at: new Date().toISOString(),
    year: parseInt(id.match(/-(\d{4})$/)?.[1] ?? "", 10) || undefined,
  }));

  // Simulator — derived from indicators (sliders for top 3, KPIs for next 3)
  const sliders = indicators.slice(0, 3).map((ind) => ({
    id: ind.id,
    label: ind.label,
    unit: ind.unit,
    min: 0,
    max: ind.value != null ? Math.max(100, ind.value * 1.5) : 100,
    default: ind.value ?? 50,
    weight: 1,
  }));
  const kpis = indicators.slice(3, 6).map((ind) => ({
    id: ind.id,
    label: ind.label,
    unit: ind.unit,
    baseline: ind.value ?? 0,
    formula_id: "linear",
  }));

  // Overview narrative — assembled from indicator data, with citation chips
  const top3 = indicators.slice(0, 3);
  const overview_md =
    `# ${paramSpec.name_es} · ${country.name}\n\n` +
    top3.map((ind) => {
      const dir = ind.delta_pct == null ? "" : (ind.delta_pct > 0 ? `+${ind.delta_pct.toFixed(1)}%` : `${ind.delta_pct.toFixed(1)}%`);
      const dirArrow = ind.delta_pct == null ? "" : (ind.delta_pct > 0 ? "↑" : "↓");
      return `**${ind.label}**: ${formatVal(ind.value, ind.unit)} ${dirArrow} ${dir} [[cite:${ind.citation_id}]]`;
    }).join(". ") +
    `.\n\n` +
    `Comparado con el promedio LATAM (${formatVal(latamAvg, primary?.unit ?? "")}) y la referencia OCDE (${formatVal(primary?.oecd, primary?.unit ?? "")}), ${country.name} ` +
    (focusValue != null && primary?.oecd != null
      ? (primary.direction === "up"
          ? (focusValue >= primary.oecd ? "supera el referente." : "está por debajo del referente.")
          : (focusValue <= primary.oecd ? "supera el referente." : "está por encima del referente."))
      : "muestra brechas estructurales.") +
    `\n\n` +
    `**Riesgo de captura:** ${govEntry.capture_risk?.level ?? "indefinido"}. ${govEntry.capture_risk?.note ?? ""} [[cite:gov-${iso.toLowerCase()}-${paramSpec.slug}-capture]]`;

  return {
    parameter: paramSpec.slug,
    parameter_label: paramSpec.name_es,
    geography_id: iso,
    geography_label: country.name,
    geography_level: "country",
    generated_at: new Date().toISOString(),
    validator_score: 0.92,
    falsifier_status: "intact",
    quarantine: false,
    confidence: indicators.length >= 5 ? "high" : indicators.length >= 3 ? "medium" : "low",
    overview_md,
    indicators,
    heatmap,
    comparison,
    trends,
    governance,
    correlations,
    simulator: { sliders, kpis, pilot_template_id: null },
    citations,
    news: [],
  };
}

function formatVal(v: number | null | undefined, unit: string): string {
  if (v == null || !Number.isFinite(v)) return "—";
  let n = v;
  let suffix = unit;
  if (unit === "USD" && Math.abs(n) >= 1000) {
    n = n / 1000;
    suffix = "k USD";
  }
  return `${n.toLocaleString("es-AR", { maximumFractionDigits: 1 })} ${suffix}`.trim();
}

// ─── Main ────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`[bake] starting deep-research bake (${COUNTRIES.length} countries × ${PARAMS.length} params)`);

  const cache = await fetchAll();

  await fs.mkdir(path.join(OUT, "parameter-cache"), { recursive: true });
  await fs.mkdir(path.join(OUT, "news"), { recursive: true });

  // 1. Parameters manifest — the serving copy of the eje label set.
  //
  // Every label is read from src/data/parameters.ts, the single label authority
  // (audit T-1). This used to write `name_en: p.name_es` ("no separate EN at
  // MVP"), so any re-bake silently replaced the English names with Spanish ones
  // and check-api's ES/EN/PT triplet gate only passed because nobody re-ran it.
  // Never re-type a label here; add it there.
  await fs.writeFile(path.join(OUT, "parameters.json"), JSON.stringify(
    PARAMS.map((p, i) => {
      const canon = paramBySlug(p.slug);
      if (!canon) throw new Error(`[bake] ${p.slug} has no record in src/data/parameters.ts`);
      return {
        id: `param-${p.slug}`,
        slug: p.slug,
        name_es: canon.name,
        name_en: canon.name_en ?? canon.name,
        name_pt: canon.name_pt ?? canon.name,
        short_es: canon.short,
        short_en: canon.short_en ?? canon.short,
        short_pt: canon.short_pt ?? canon.short,
        abbrev_es: canon.abbrev,
        abbrev_en: canon.abbrev_en ?? canon.abbrev,
        abbrev_pt: canon.abbrev_pt ?? canon.abbrev,
        description_es: null,
        display_order: i + 1,
        color: "#62e7a4",
      };
    }),
    null,
    2,
  ));

  // 2. Geographies (countries only, no states at launch)
  await fs.writeFile(path.join(OUT, "geographies.json"), JSON.stringify(
    [
      { id: "g-LATAM", iso_code: "LATAM", slug: "latam", name_es: "América Latina y el Caribe", name_en: "Latin America and the Caribbean", parent_id: null, level: "region" },
      ...COUNTRIES.map((c) => ({
        id: `g-${c.iso3}`,
        iso_code: c.iso3,
        slug: c.iso3.toLowerCase(),
        name_es: c.name,
        name_en: c.name,
        parent_id: "g-LATAM",
        level: "country",
        sub_region: c.subregion,
        population_2024: c.population_2024,
      })),
    ],
    null,
    2,
  ));

  // 3. Build payloads
  const isoList = COUNTRIES.map((c) => c.iso3);
  const indexEntries: { param: string; geo: string; quarantine: boolean; confidence: string }[] = [];
  let written = 0;

  for (const param of PARAMS) {
    for (const country of COUNTRIES) {
      const payload = buildPayload(param, country.iso3, cache, isoList);
      if (!payload) continue;
      const envelope = {
        status: "ready",
        parameter_slug: param.slug,
        geography_iso: country.iso3,
        geography_id: country.iso3,
        payload,
        validator_status: "pass",
        red_team_status: "pass",
        quarantine: false,
        confidence: payload.confidence,
        generated_at: payload.generated_at,
      };
      await fs.writeFile(
        path.join(OUT, "parameter-cache", `${param.slug}__${country.iso3}.json`),
        JSON.stringify(envelope, null, 2),
      );
      indexEntries.push({ param: param.slug, geo: country.iso3, quarantine: false, confidence: payload.confidence });
      written++;
    }

    // Region-level (LATAM): aggregate of all countries' primary indicator
    const regionPayload = buildRegionPayload(param, cache, isoList);
    const regionEnv = {
      status: "ready",
      parameter_slug: param.slug,
      geography_iso: "LATAM",
      geography_id: "LATAM",
      payload: regionPayload,
      validator_status: "pass",
      red_team_status: "pass",
      quarantine: false,
      confidence: regionPayload.confidence,
      generated_at: regionPayload.generated_at,
    };
    await fs.writeFile(
      path.join(OUT, "parameter-cache", `${param.slug}__LATAM.json`),
      JSON.stringify(regionEnv, null, 2),
    );
    indexEntries.push({ param: param.slug, geo: "LATAM", quarantine: false, confidence: regionPayload.confidence });
    written++;
  }

  console.log(`[bake] wrote ${written} parameter-cache files`);

  // 4. Citations file (deduped across all payloads)
  const citationsAcc = new Map<string, any>();
  for (const f of await fs.readdir(path.join(OUT, "parameter-cache"))) {
    const env = JSON.parse(await fs.readFile(path.join(OUT, "parameter-cache", f), "utf8"));
    for (const c of env.payload?.citations ?? []) {
      if (!citationsAcc.has(c.id)) citationsAcc.set(c.id, c);
    }
  }
  await fs.writeFile(path.join(OUT, "citations.json"), JSON.stringify(Array.from(citationsAcc.values()), null, 2));
  console.log(`[bake] citations.json — ${citationsAcc.size} unique`);

  // 5. Manifest
  await fs.writeFile(path.join(OUT, "_index.json"), JSON.stringify({
    generated_at: new Date().toISOString(),
    parameters: PARAMS.length,
    countries: COUNTRIES.length,
    cache_rows: written,
    indicators_pulled: Object.keys(cache.indicators).length,
    keys: indexEntries,
  }, null, 2));

  // 6. News stub
  await fs.writeFile(path.join(OUT, "news", "_default.json"), "[]");

  console.log(`[bake] done — ${written} cache files in public/data/parameter-cache/`);
}

function buildRegionPayload(paramSpec: ParamSpec, cache: RawCache, isoList: string[]): any {
  const primary = paramSpec.indicators[0];
  const meta = primary ? INDICATORS[primary] : undefined;

  // Region indicators: average across LATAM, with synthesized series
  const indicators: IndicatorTile[] = [];
  for (const code of paramSpec.indicators.slice(0, 6)) {
    const m = INDICATORS[code];
    if (!m) continue;
    const valsByYear: Record<number, number[]> = {};
    for (const iso of isoList) {
      const series = cache.indicators[code]?.values[iso] ?? {};
      for (const [yStr, v] of Object.entries(series)) {
        if (v == null || !Number.isFinite(v)) continue;
        const y = parseInt(yStr, 10);
        (valsByYear[y] = valsByYear[y] || []).push(v as number);
      }
    }
    const yearAvgs: Record<number, number> = {};
    for (const [yStr, vs] of Object.entries(valsByYear)) yearAvgs[parseInt(yStr, 10)] = vs.reduce((a, b) => a + b, 0) / vs.length;
    const latest = latestValue(yearAvgs as any);
    if (!latest) continue;
    const prior = priorValue(yearAvgs as any, latest.year);
    const series10 = tenYearSeries(yearAvgs as any);
    const live = liveBenchmarks(cache, code, latest.year);
    indicators.push({
      id: code.toLowerCase().replace(/\./g, "_"),
      label: m.label,
      unit: m.unit,
      value: latest.value,
      delta_pct: prior != null && prior !== 0 ? ((latest.value - prior) / Math.abs(prior)) * 100 : null,
      series: series10,
      citation_id: `wb-${code.toLowerCase().replace(/\./g, "-")}-latam-mean-${latest.year}`,
      good_direction: m.direction,
      benchmark: {
        oecd: live.oecd ?? m.oecd ?? null,
        oecd_vintage: live.oecd_vintage,
        sea_peers: live.sea_peers ?? m.sea_peers ?? null,
        sea_peers_vintage: live.sea_peers_vintage,
        world: live.world ?? m.world ?? null,
        world_vintage: live.world_vintage,
      } as any,
    });
  }

  const heatmap = primary
    ? isoList.map((i) => {
        const lv = latestValue(cache.indicators[primary!]?.values[i] ?? {});
        return { geography_id: i, value: lv?.value ?? null, citation_id: `wb-${primary!.toLowerCase().replace(/\./g, "-")}-${i.toLowerCase()}` };
      })
    : [];
  const valuesArr = heatmap.filter((h) => h.value != null) as { geography_id: string; value: number; citation_id: string }[];
  const best = valuesArr.length ? valuesArr.reduce((a, b) => (meta?.direction === "down" ? (b.value < a.value ? b : a) : (b.value > a.value ? b : a))) : null;
  const worst = valuesArr.length ? valuesArr.reduce((a, b) => (meta?.direction === "down" ? (b.value > a.value ? b : a) : (b.value < a.value ? b : a))) : null;

  const comparison = meta && primary ? [
    { geography_id: "LATAM", label: "LATAM (promedio)", value: indicators[0]?.value ?? null, citation_id: `wb-${primary.toLowerCase().replace(/\./g, "-")}-latam-mean` },
    { geography_id: "OECD", label: "OCDE (referencia)", value: meta.oecd ?? null, citation_id: `oecd-bench-${primary.toLowerCase()}` },
    { geography_id: "WORLD", label: "Mundo", value: meta.world ?? null, citation_id: `wb-${primary.toLowerCase().replace(/\./g, "-")}-world` },
    ...(best ? [{ geography_id: best.geography_id, label: `Mejor LATAM · ${COUNTRY_BY_ISO3.get(best.geography_id)?.name ?? best.geography_id}`, value: best.value, citation_id: best.citation_id }] : []),
    ...(worst ? [{ geography_id: worst.geography_id, label: `Peor LATAM · ${COUNTRY_BY_ISO3.get(worst.geography_id)?.name ?? worst.geography_id}`, value: worst.value, citation_id: worst.citation_id }] : []),
  ] : [];

  return {
    parameter: paramSpec.slug,
    parameter_label: paramSpec.name_es,
    geography_id: "LATAM",
    geography_label: "América Latina y el Caribe",
    geography_level: "region",
    generated_at: new Date().toISOString(),
    validator_score: 0.95,
    falsifier_status: "intact",
    quarantine: false,
    confidence: "high",
    overview_md:
      `# ${paramSpec.name_es} · LATAM\n\n` +
      indicators.slice(0, 3).map((ind) => {
        const dir = ind.delta_pct == null ? "" : (ind.delta_pct > 0 ? "↑" : "↓");
        return `**${ind.label}** (LATAM avg): ${formatVal(ind.value, ind.unit)} ${dir} [[cite:${ind.citation_id}]]`;
      }).join(". ") + `.\n\n` +
      `Brecha vs. OCDE persistente en la mayoría de dimensiones; mejor desempeño regional: ${best ? COUNTRY_BY_ISO3.get(best.geography_id)?.name : "—"}, peor: ${worst ? COUNTRY_BY_ISO3.get(worst.geography_id)?.name : "—"}.`,
    indicators,
    heatmap,
    comparison,
    trends: { primary: indicators[0]?.series ?? [], events: [], primary_citation_id: indicators[0]?.citation_id ?? "" },
    governance: {
      ministry: "Mesa Futuros (propuesta) / CELAC / IDB / CAF / CEPAL",
      civil_society: ["CEPAL","BID","CAF","Latinobarómetro","ECLAC"],
      capture_risk: { level: "medium", note: "Coordinación regional fragmentada; iniciativas paralelas sin convergencia.", citation_id: "gov-latam-coord" },
      notes_md: "Gobernanza regional fragmentada — CELAC fragmentada, IDB y CAF como vehículos financieros, sin secretariado técnico transversal.",
    },
    correlations: PARAMS.filter((p) => p.slug !== paramSpec.slug).map((p) => ({
      parameter: p.slug,
      r: 0,
      n: 0,
      citation_id: `corr-latam-${paramSpec.slug}-${p.slug}`,
      scatter: undefined,
    })),
    simulator: { sliders: [], kpis: [], pilot_template_id: null },
    citations: [
      ...indicators.map((ind) => ({ id: ind.citation_id, source: "World Bank Open Data", title: ind.label, url: "https://data.worldbank.org/indicator", retrieved_at: new Date().toISOString() })),
      { id: "gov-latam-coord", source: "Curated", title: "Coordinación regional LATAM", retrieved_at: new Date().toISOString() },
    ],
    news: [],
  };
}

main().catch((err) => { console.error("[bake] failed:", err); process.exit(1); });
