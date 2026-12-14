/**
 * Refresh public/data/parameter-cache/*.json from live primary-source APIs.
 *
 * Stream A — owns parameter-cache, frontier-indicators, refresh-meta.
 * Idempotent: re-running rebuilds values from scratch; narratives (ES/EN/PT)
 * are preserved unless the primary value moved >10%.
 *
 * Sources:
 *   - World Bank Open Data API v2 (https://api.worldbank.org/v2/)
 *     covers ~all indicators including WGI (VA.EST, RL.EST, GE.EST, RQ.EST,
 *     CC.EST, PV.EST) which are reached via the source=3 path with the
 *     GOV_WGI_ prefix (audit-2026-05-21 fix; WB retired the legacy v2 paths).
 *
 * Benchmarks (audit-2026-05-21):
 *   - OECD and WORLD reference values are pulled live from WB aggregate codes
 *     OED and WLD for the same indicator. SEA peers (THA, IDN, VNM, PHL, MYS)
 *     are computed as a mean of fresh values for the same year. Each value
 *     is stamped with a vintage_year so callers can verify alignment.
 *
 * Outputs:
 *   - rewritten public/data/parameter-cache/*.json (260 files)
 *   - new public/data/refresh-meta.json
 *   - new state/NEEDS_DATA_A.md (residue ledger)
 *
 * Run: bun run scripts/refresh-from-live-apis.ts
 * Scoped: bun run scripts/refresh-from-live-apis.ts --only=medio-ambiente-clima --skip-frontier
 * Disk-only: bun run scripts/refresh-from-live-apis.ts --align-cached --only=trabajo-economia
 *   Retargets wb citation years to the series tip and recomputes the GDP
 *   per capita delta. No fetch, no timestamp rewrite.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scoreEvidence, monthsSinceLatestObservation } from "../src/lib/evidence";
import { shouldPreserveCitation } from "./lib/preserve-citations";
import { liveWbIndicatorCode } from "../src/lib/source-registry";
import { alignWbIndicatorFields, isWbSeriesCitation } from "./ingest-multisource";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
const PCACHE = path.join(ROOT, "public", "data", "parameter-cache");
const FRONTIER = path.join(ROOT, "public", "data", "frontier-indicators");
const CITATIONS_OUT = path.join(ROOT, "public", "data", "citations.json");
const META_OUT = path.join(ROOT, "public", "data", "refresh-meta.json");
const NEEDS_OUT = path.join(ROOT, "state", "NEEDS_DATA_A.md");

const REFRESH_AT = new Date().toISOString();
const REFRESH_DATE_MS = Date.now();
const NOW_YEAR = new Date().getFullYear();

// 25 country ISO3 codes covered by Futuros
const ISO3_COUNTRIES = [
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU",
  "GTM", "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY",
  "SLV", "SUR", "TTO", "URY", "VEN",
];
const ALL_REGIONS = [...ISO3_COUNTRIES, "LATAM"];

const SUBREGION: Record<string, string> = {
  ARG: "Cono Sur", BRA: "Cono Sur", CHL: "Cono Sur", PRY: "Cono Sur", URY: "Cono Sur", VEN: "Cono Sur",
  BLZ: "Centroamérica", CRI: "Centroamérica", SLV: "Centroamérica", GTM: "Centroamérica",
  HND: "Centroamérica", NIC: "Centroamérica", PAN: "Centroamérica",
  BOL: "Andina", COL: "Andina", ECU: "Andina", PER: "Andina",
  CUB: "Caribe", DOM: "Caribe", GUY: "Caribe", HTI: "Caribe", JAM: "Caribe", SUR: "Caribe", TTO: "Caribe",
  MEX: "Norteamérica",
};

const COUNTRY_LABEL: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belice", BOL: "Bolivia", BRA: "Brasil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "República Dominicana",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haití",
  JAM: "Jamaica", MEX: "México", NIC: "Nicaragua", PAN: "Panamá", PER: "Perú",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Surinam", TTO: "Trinidad y Tobago",
  URY: "Uruguay", VEN: "Venezuela",
};

// indicator id (snake_case lowercase) ↔ World Bank code (DOTTED.UPPER)
// Some cache indicator ids are friendly names, not WDI codes: the naive
// uppercase mapping produced fake codes (WB.RESEARCHERS.PER.MILLION etc.) that
// always failed the WB fetch and polluted refresh-meta.json with 0/25 rows.
// Alias them to their real WDI codes (verified live 2026-07-23).
const WB_CODE_ALIASES: Record<string, string> = {
  "WB.RESEARCHERS.PER.MILLION": "SP.POP.SCIE.RD.P6", // Researchers in R&D (per million people)
  "WB.MILITARY.EXPENDITURE": "MS.MIL.XPND.GD.ZS", // Military expenditure (% of GDP)
  "WB.TRADE.OPENNESS": "NE.TRD.GNFS.ZS", // Trade (% of GDP)
};
function indicatorIdToWbCode(id: string): string {
  const naive = id.toUpperCase().replace(/_/g, ".");
  return WB_CODE_ALIASES[naive] ?? naive;
}
function wbCodeToCitationStem(code: string): string {
  return "wb-" + code.toLowerCase().replace(/\./g, "-");
}

// Heatmap indicator per parameter (deduced from existing citation IDs)
const HEATMAP_INDICATOR: Record<string, string> = {
  "cohesion-social-inclusion": "SI.POV.GINI",
  educacion: "SE.PRM.CMPT.ZS",
  "gobernanza-democratica": "VA.EST",
  infraestructura: "IT.NET.USER.ZS",
  "innovacion-soberania-tecnologica": "GB.XPD.RSDV.GD.ZS",
  "justicia-estado-derecho": "RL.EST",
  "medio-ambiente-clima": "EG.FEC.RNEW.ZS",
  salud: "SP.DYN.LE00.IN",
  seguridad: "VC.IHR.PSRC.P5",
  "trabajo-economia": "NY.GDP.PCAP.CD",
};

// good_direction (for context; preserved from existing cells, but seeded here as fallback)
// Cadence in months per indicator stem — drives next_refresh_due
const CADENCE_MONTHS: Record<string, number> = {
  // annual macro (WB WDI)
  default: 12,
  // sub-annual / quarterly
  "NY.GDP.PCAP.CD": 12,
  "NY.GDP.MKTP.KD.ZG": 12,
  // labour
  "SL.UEM.TOTL.ZS": 12,
  // education
  "SE.SEC.ENRR": 12,
  "SE.TER.ENRR": 12,
  "SE.XPD.TOTL.GD.ZS": 24, // public finance lag
  "SE.ADT.LITR.ZS": 24,
  "SE.PRM.CMPT.ZS": 24,
  // health (PAHO sometimes faster)
  "SP.DYN.LE00.IN": 24,
  "SH.STA.MMRT": 24,
  "SH.DYN.MORT": 24,
  "SP.DYN.IMRT.IN": 24,
  // governance (WGI annual, but offline)
  "VA.EST": 12,
  "RL.EST": 12,
};

interface CountrySeries {
  series: Array<{ year: number; value: number | null }>;
  latest_year: number | null;
  latest_value: number | null;
}

interface WbObservation {
  countryiso3code: string;
  date: string;
  value: number | null;
}

// WGI codes live under source=3 with the GOV_WGI_ prefix (legacy v2 path retired).
const WGI_CODES = new Set(["VA.EST", "PV.EST", "GE.EST", "RQ.EST", "RL.EST", "CC.EST"]);
// SEA peer roster (for benchmark.sea_peers computation).
const SEA_PEERS_ISO3 = ["THA", "IDN", "VNM", "PHL", "MYS"];

/** Hit WB API for one indicator across all 25 countries + SEA peers + ZJ + WLD + OED.
 *  Returns map keyed by iso3 (including ZJ, WLD, OED, and SEA peers). */
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function fetchWbIndicator(
  code: string,
  // 2000, not 2014: the baked cells carry series back to 2000 (the convergence,
  // temporal-atlas and trend pages depend on that depth). A shorter window here
  // silently trims ~14 years of history off every WB indicator on re-bake.
  startYear = 2000,
  endYear = new Date().getFullYear(),
): Promise<Map<string, CountrySeries> | null> {
  const isos = [...ISO3_COUNTRIES, ...SEA_PEERS_ISO3, "ZJ", "WLD", "OED"].join(";");
  const isWgi = WGI_CODES.has(code);
  const realCode = isWgi ? `GOV_WGI_${code}` : code;
  const sourceParam = isWgi ? "&source=3" : "";
  const url = `https://api.worldbank.org/v2/country/${isos}/indicator/${realCode}?format=json&date=${startYear}:${endYear}&per_page=2000${sourceParam}`;
  // Retry on transient failures. The WB API intermittently 5xx's / times out
  // under a sequential indicator sweep; without retry a single blip flags the
  // whole indicator "API offline" and the bake keeps stale values for all 25
  // countries (this is exactly how SI.POV.GINI + OWID health metrics went stale
  // while the endpoint was in fact live). A well-formed [meta, rows] envelope is
  // a success even when rows is empty (genuine no-data); only transport/HTTP/
  // error-envelope failures retry.
  const WB_MAX_RETRIES = 3;
  let json: any = null;
  for (let attempt = 0; attempt <= WB_MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (!res.ok) {
        if (attempt < WB_MAX_RETRIES) { await sleep(600 * 2 ** attempt); continue; }
        console.warn(`[wb] ${code} HTTP ${res.status} (gave up after ${WB_MAX_RETRIES} retries)`);
        return null;
      }
      const parsed = await res.json();
      if (!Array.isArray(parsed) || parsed.length < 2 || !Array.isArray(parsed[1])) {
        // WB error envelope { message: [...] } — transient server-side, retry.
        if (attempt < WB_MAX_RETRIES) { await sleep(600 * 2 ** attempt); continue; }
        console.warn(`[wb] ${code} error envelope (gave up after ${WB_MAX_RETRIES} retries)`);
        return null;
      }
      json = parsed;
      break;
    } catch (e) {
      if (attempt < WB_MAX_RETRIES) { await sleep(600 * 2 ** attempt); continue; }
      console.warn(`[wb] ${code} fetch failed:`, (e as Error).message);
      return null;
    }
  }
  const obs: WbObservation[] = json[1];
  const byIso = new Map<string, Array<{ year: number; value: number | null }>>();
  for (const o of obs) {
    const iso = (o.countryiso3code || "").toUpperCase();
    if (!iso) continue;
    const year = parseInt(o.date, 10);
    if (!Number.isFinite(year)) continue;
    const v = o.value == null ? null : Number(o.value);
    const arr = byIso.get(iso) ?? [];
    arr.push({ year, value: Number.isFinite(v as number) ? (v as number) : null });
    byIso.set(iso, arr);
  }
  const out = new Map<string, CountrySeries>();
  for (const [iso, arr] of byIso) {
    arr.sort((a, b) => a.year - b.year);
    const withVal = arr.filter((x) => x.value != null);
    const latest = withVal[withVal.length - 1];
    out.set(iso, {
      series: arr,
      latest_year: latest?.year ?? null,
      latest_value: latest?.value ?? null,
    });
  }
  return out;
}

interface IndicatorBundle {
  data: Map<string, CountrySeries>;
  fetched_at: string;
  ok: boolean;
}

const INDICATOR_CACHE = new Map<string, IndicatorBundle>();
async function getIndicator(code: string): Promise<IndicatorBundle> {
  const cached = INDICATOR_CACHE.get(code);
  if (cached) return cached;
  const data = await fetchWbIndicator(code);
  const bundle: IndicatorBundle = {
    data: data ?? new Map(),
    fetched_at: new Date().toISOString(),
    ok: !!data,
  };
  INDICATOR_CACHE.set(code, bundle);
  return bundle;
}

// ─── Indicator metadata catalog (per WB indicator) ───────────────────────
const WB_TITLE: Record<string, { es: string; en: string; unit: string }> = {
  "SE.SEC.ENRR": { es: "Matrícula secundaria bruta", en: "School enrollment, secondary (% gross)", unit: "%" },
  "SE.TER.ENRR": { es: "Matrícula terciaria bruta", en: "School enrollment, tertiary (% gross)", unit: "%" },
  "SE.XPD.TOTL.GD.ZS": { es: "Gasto en educación (% PIB)", en: "Government expenditure on education (% GDP)", unit: "%" },
  "SE.ADT.LITR.ZS": { es: "Tasa de alfabetización adulta", en: "Adult literacy rate (% ages 15+)", unit: "%" },
  "SE.PRM.CMPT.ZS": { es: "Tasa de finalización primaria", en: "Primary completion rate (%)", unit: "%" },
  "SI.POV.GINI": { es: "Coeficiente de Gini", en: "Gini index", unit: "0–100" },
  "SL.TLF.CACT.FE.ZS": { es: "Participación laboral femenina", en: "Female labor force participation (%)", unit: "%" },
  "SG.GEN.PARL.ZS": { es: "Mujeres en parlamento", en: "Women in national parliaments (%)", unit: "%" },
  "SP.URB.TOTL.IN.ZS": { es: "Población urbana", en: "Urban population (% of total)", unit: "%" },
  "IT.NET.USER.ZS": { es: "Usuarios de Internet", en: "Internet users (% of population)", unit: "%" },
  "IT.NET.BBND.P2": { es: "Banda ancha fija por 100", en: "Fixed broadband subscriptions (per 100)", unit: "per 100" },
  "IT.CEL.SETS.P2": { es: "Suscripciones móviles por 100", en: "Mobile subscriptions (per 100)", unit: "per 100" },
  "EG.ELC.ACCS.ZS": { es: "Acceso a electricidad", en: "Access to electricity (% of population)", unit: "%" },
  "SH.H2O.SMDW.ZS": { es: "Agua segura gestionada", en: "Safely managed drinking water (%)", unit: "%" },
  "SH.STA.SMSS.ZS": { es: "Saneamiento gestionado", en: "Safely managed sanitation (%)", unit: "%" },
  "GB.XPD.RSDV.GD.ZS": { es: "I+D (% PIB)", en: "R&D expenditure (% GDP)", unit: "%" },
  "IP.JRN.ARTC.SC": { es: "Artículos científicos publicados", en: "Scientific & technical journal articles", unit: "count" },
  "IP.PAT.RESD": { es: "Patentes (residentes)", en: "Patent applications, residents", unit: "count" },
  "TX.VAL.TECH.MF.ZS": { es: "Exportaciones de alta tecnología (%)", en: "High-technology exports (% manuf.)", unit: "%" },
  "EG.FEC.RNEW.ZS": { es: "Energía renovable (% consumo)", en: "Renewable energy consumption (%)", unit: "%" },
  "EN.GHG.CO2.PC.CE.AR5": { es: "Emisiones CO₂ per cápita", en: "CO₂ emissions per capita (AR5)", unit: "tCO₂" },
  "AG.LND.FRST.ZS": { es: "Bosques (% del territorio)", en: "Forest area (% of land)", unit: "%" },
  "ER.H2O.FWTL.ZS": { es: "Estrés hídrico", en: "Annual freshwater withdrawals (%)", unit: "%" },
  "SP.DYN.LE00.IN": { es: "Esperanza de vida al nacer", en: "Life expectancy at birth", unit: "años" },
  "SH.IMM.IDPT": { es: "Cobertura DTP3 (12-23m)", en: "DTP3 immunization (%, 12-23 mo)", unit: "%" },
  "SP.DYN.IMRT.IN": { es: "Mortalidad infantil", en: "Infant mortality rate (per 1k)", unit: "/1k" },
  "SH.STA.MMRT": { es: "Mortalidad materna", en: "Maternal mortality ratio (per 100k)", unit: "/100k" },
  "SH.DYN.MORT": { es: "Mortalidad <5 años", en: "Under-5 mortality rate (per 1k)", unit: "/1k" },
  "SH.XPD.CHEX.GD.ZS": { es: "Gasto en salud (% PIB)", en: "Current health expenditure (% GDP)", unit: "%" },
  "SH.MED.PHYS.ZS": { es: "Médicos por 1.000", en: "Physicians (per 1,000)", unit: "/1k" },
  "SH.MED.BEDS.ZS": { es: "Camas hospitalarias por 1.000", en: "Hospital beds (per 1,000)", unit: "/1k" },
  "VC.IHR.PSRC.P5": { es: "Tasa de homicidios", en: "Intentional homicides (per 100k)", unit: "/100k" },
  "NY.GDP.PCAP.CD": { es: "PIB per cápita", en: "GDP per capita (current USD)", unit: "USD" },
  "NY.GDP.MKTP.KD.ZG": { es: "Crecimiento PIB anual", en: "GDP growth (annual %)", unit: "%" },
  "SL.UEM.TOTL.ZS": { es: "Desempleo total", en: "Unemployment, total (% labor force)", unit: "%" },
  "SL.UEM.NEET.ZS": { es: "NEET 15-24", en: "Youth NEET (% ages 15-24)", unit: "%" },
  "VA.EST": { es: "Voz y rendición de cuentas", en: "Voice & Accountability (WGI)", unit: "z-score" },
  "RL.EST": { es: "Estado de derecho", en: "Rule of Law (WGI)", unit: "z-score" },
};

function wbIndicatorUrl(code: string, iso?: string): string {
  // The six WGI codes are ARCHIVED on the legacy data.worldbank.org indicator
  // path — it still answers 200 with an archived record while the API refuses
  // the code outright. Deep-link to the live GOV_WGI_* replacement instead
  // (link audit 2026-09-04); every other code passes through unchanged.
  const c = encodeURIComponent(liveWbIndicatorCode(code));
  if (iso) return `https://data.worldbank.org/indicator/${c}?locations=${iso}`;
  return `https://data.worldbank.org/indicator/${c}`;
}

function dropTrailingNulls(series: Array<{ year: number; value: number | null }>) {
  const out: Array<{ year: number; value: number }> = [];
  for (const s of series) {
    if (s.value == null) continue;
    out.push({ year: s.year, value: s.value });
  }
  return out;
}

function deltaPct(series: Array<{ year: number; value: number }>): number {
  if (series.length < 2) return 0;
  const a = series[series.length - 1].value;
  const baselineCount = Math.min(3, series.length - 1);
  const baseAvg =
    series.slice(-baselineCount - 1, -1).reduce((acc, s) => acc + s.value, 0) / baselineCount;
  if (!baseAvg) return 0;
  return ((a - baseAvg) / Math.abs(baseAvg)) * 100;
}

interface CellNeedsEntry {
  file: string;
  parameter: string;
  geo: string;
  reason: string;
}
const NEEDS_DATA: CellNeedsEntry[] = [];

interface RefreshMetaEntry {
  indicator_code: string;
  source: string;
  source_url: string;
  cadence_months: number;
  last_refreshed: string;
  last_observation_year: number | null;
  next_refresh_due: string;
  countries_with_data: number;
  total_countries: number;
  // Freshness attribution — the difference between "the source has published
  // nothing newer" and "we owe a re-pull". Without it an old
  // last_observation_year is unreadable: 11 of the 48 tracked codes sit at
  // 2020-2023 because that IS the Bank's frontier, and one sat there because we
  // were behind. scripts/recheck-wb-freshness.ts refines these (it also probes
  // the Bank's global frontier); this writer sets them at every value pull.
  source_latest_year: number | null;
  source_checked_at: string;
  freshness_status: "current" | "source_not_updated" | "no_data";
  freshness_note: string;
}
const REFRESH_META: Record<string, RefreshMetaEntry> = {};

function nextRefreshDue(code: string, latestYear: number | null): string {
  const cad = CADENCE_MONTHS[code] ?? CADENCE_MONTHS.default;
  const base = latestYear ? new Date(latestYear, 11, 31).getTime() : REFRESH_DATE_MS;
  // due = latest observation + cadence + 2 months publication lag
  const due = base + (cad + 2) * 30.44 * 24 * 60 * 60 * 1000;
  return new Date(Math.max(due, REFRESH_DATE_MS + 30 * 24 * 60 * 60 * 1000)).toISOString();
}

function recordMeta(code: string, bundle: IndicatorBundle) {
  if (REFRESH_META[code]) return;
  const ok = bundle.ok;
  let latestYear: number | null = null;
  let countriesWithData = 0;
  for (const iso of ISO3_COUNTRIES) {
    const s = bundle.data.get(iso);
    if (s?.latest_year != null) {
      countriesWithData++;
      if (!latestYear || s.latest_year > latestYear) latestYear = s.latest_year;
    }
  }
  // After a successful pull we hold exactly what the API serves for these 25
  // countries, so `latestYear` IS the source's current frontier for our
  // coverage. Record that fact: an old year then reads as the source's own
  // limit rather than as an unexplained backlog. (Never "behind" here — that
  // status only arises when the Bank moves ahead of a cached corpus, which
  // scripts/recheck-wb-freshness.ts detects between refreshes.)
  const stamp = REFRESH_AT.slice(0, 10);
  const status: RefreshMetaEntry["freshness_status"] =
    !ok || latestYear == null ? "no_data" : NOW_YEAR - latestYear >= 3 ? "source_not_updated" : "current";
  const note =
    status === "no_data"
      ? `World Bank returned no observation for any of the 25 Futuros countries for ${code} (pulled ${stamp}).`
      : status === "source_not_updated"
        ? `Source limit, not a backlog: ${latestYear} is the newest year the World Bank publishes for these 25 countries (pulled ${stamp}). Run scripts/recheck-wb-freshness.ts for the Bank's global frontier.`
        : `At the source frontier: ${latestYear} is the newest year the World Bank publishes for these 25 countries (pulled ${stamp}).`;

  REFRESH_META[code] = {
    indicator_code: code,
    source: WGI_CODES.has(code) ? "World Bank: Worldwide Governance Indicators (source=3)" : "World Bank Open Data",
    source_url: wbIndicatorUrl(code),
    cadence_months: CADENCE_MONTHS[code] ?? CADENCE_MONTHS.default,
    last_refreshed: REFRESH_AT,
    last_observation_year: latestYear,
    next_refresh_due: nextRefreshDue(code, latestYear),
    countries_with_data: ok ? countriesWithData : 0,
    total_countries: ISO3_COUNTRIES.length,
    source_latest_year: ok ? latestYear : null,
    source_checked_at: REFRESH_AT,
    freshness_status: status,
    freshness_note: note,
  };
}

// ─── Per-cell refresh ────────────────────────────────────────────────────

interface PayloadIndicator {
  id: string;
  label: string;
  unit?: string;
  value: number | null;
  delta_pct?: number;
  series: Array<{ year: number; value: number }>;
  citation_id: string;
  good_direction?: string;
  benchmark?: Record<string, number>;
  coverage?: string;
  source?: string;
  source_url?: string;
  vintage_year?: number | null;
}

interface CitationRec {
  id: string;
  source: string;
  title: string;
  url?: string;
  retrieved_at: string;
  year?: number | null;
}

interface CellPayload {
  parameter: string;
  parameter_label: string;
  geography_id: string;
  geography_label: string;
  geography_level: string;
  generated_at: string;
  last_refreshed?: string;
  evidence_badge?: ReturnType<typeof scoreEvidence>;
  indicators: PayloadIndicator[];
  heatmap: Array<{ geography_id: string; value: number | null; citation_id: string; year?: number | null }>;
  comparison: Array<{ geography_id: string; label: string; value: number | null; citation_id: string }>;
  trends: { primary: Array<{ year: number; value: number }>; events: any[]; primary_citation_id: string };
  citations: CitationRec[];
  coverage?: string;
  [k: string]: any;
}

interface CellFile {
  status: string;
  parameter_slug: string;
  geography_iso: string;
  geography_id: string;
  payload: CellPayload;
  validator_status?: string;
  red_team_status?: string;
  quarantine?: boolean;
  confidence?: string;
  generated_at?: string;
  narrative_version?: string;
  last_refreshed?: string;
  evidence_badge?: ReturnType<typeof scoreEvidence>;
}

async function refreshCell(filePath: string): Promise<void> {
  const fileName = path.basename(filePath);
  const raw = await fs.readFile(filePath, "utf8");
  let cell: CellFile;
  try {
    cell = JSON.parse(raw);
  } catch {
    NEEDS_DATA.push({ file: fileName, parameter: "?", geo: "?", reason: "JSON parse failed" });
    return;
  }
  const payload = cell.payload;
  if (!payload) {
    NEEDS_DATA.push({ file: fileName, parameter: cell.parameter_slug, geo: cell.geography_iso, reason: "empty payload" });
    return;
  }

  const paramSlug = cell.parameter_slug;
  const iso3 = cell.geography_iso;

  // 1. Refresh each indicator's value + series from WB API
  const indicatorCodes: string[] = [];
  const indicators = payload.indicators ?? [];
  const primarySources: string[] = []; // citation IDs counted toward evidence score

  let primaryLatestYear: number | null = null;
  let materialDelta = 0; // for narrative regen flag

  for (const ind of indicators) {
    // Multi-source layer (scripts/ingest-multisource.ts) owns non-World-Bank
    // indicators. The WB refresh leaves them untouched so the two pipelines
    // coexist; without this guard a re-bake would relabel them as WB and break
    // their citations. Anchor to the START of the source: multisource indicators
    // like OWID's "Our World in Data — World Bank PIP" or "Banco Mundial — PIP"
    // merely MENTION the World Bank and were being mis-claimed by a substring
    // match, then failing the WB fetch as fake codes (OWID.GINI / OWID.PHYSICIANS
    // / OWID.HOSPITAL.BEDS → ~92 spurious "API offline" flags + wasted retries).
    if (ind.source && !/^world bank/i.test(ind.source)) continue;
    const code = indicatorIdToWbCode(ind.id);
    indicatorCodes.push(code);
    const bundle = await getIndicator(code);
    recordMeta(code, bundle);
    const countrySeries =
      iso3 === "LATAM" ? bundle.data.get("LCN") : bundle.data.get(iso3);

    if (countrySeries && countrySeries.latest_value != null) {
      const clean = dropTrailingNulls(countrySeries.series);
      const prevValue = ind.value;
      ind.series = clean;
      ind.value = countrySeries.latest_value;
      ind.delta_pct = deltaPct(clean);
      ind.vintage_year = countrySeries.latest_year;
      ind.source = WGI_CODES.has(code)
        ? "World Bank: Worldwide Governance Indicators"
        : "World Bank Open Data";
      ind.source_url = wbIndicatorUrl(code, isoToIso2(iso3));
      ind.label = WB_TITLE[code]?.es ?? ind.label;
      ind.unit = ind.unit || WB_TITLE[code]?.unit;
      // Year suffix follows the series tip, not a citation left behind when
      // vintage_year moved. GDP per capita then takes the prior-year delta
      // the Diagnóstico prints; every other indicator keeps the 3-year mean.
      ind.citation_id = `${wbCodeToCitationStem(code)}-${iso3.toLowerCase()}-${clean[clean.length - 1]?.year ?? countrySeries.latest_year}`;
      Object.assign(ind, alignWbIndicatorFields(ind));
      ind.coverage = "primary";
      // Refresh benchmarks live (audit-2026-05-21).
      const bench = ind.benchmark ?? {};
      const oed = bundle.data.get("OED");
      const wld = bundle.data.get("WLD");
      const peerVals: number[] = [];
      let peerVintage: number | null = null;
      for (const p of SEA_PEERS_ISO3) {
        const s = bundle.data.get(p);
        if (s?.latest_value != null) {
          peerVals.push(s.latest_value);
          if (peerVintage == null || (s.latest_year ?? 0) > peerVintage) peerVintage = s.latest_year ?? peerVintage;
        }
      }
      // Vintages are written only when present: `benchmark` is Record<string, number>,
      // and assigning a null latest_year silently produced `"oecd_vintage": null`
      // cells that read as "no vintage" downstream.
      if (oed?.latest_value != null) { bench.oecd = oed.latest_value; if (oed.latest_year != null) bench.oecd_vintage = oed.latest_year; }
      if (wld?.latest_value != null) { bench.world = wld.latest_value; if (wld.latest_year != null) bench.world_vintage = wld.latest_year; }
      if (peerVals.length) { bench.sea_peers = peerVals.reduce((a, b) => a + b, 0) / peerVals.length; if (peerVintage != null) bench.sea_peers_vintage = peerVintage; }
      ind.benchmark = bench;
      primarySources.push(ind.citation_id);
      if (
        primaryLatestYear == null ||
        (countrySeries.latest_year ?? 0) > primaryLatestYear
      )
        primaryLatestYear = countrySeries.latest_year;
      if (
        prevValue != null &&
        Number.isFinite(prevValue) &&
        Math.abs((countrySeries.latest_value - prevValue) / (prevValue || 1)) > 0.1
      ) {
        materialDelta += 1;
      }
    } else {
      // keep existing value but mark coverage as partial. A series whose tip
      // already moved still retargets its wb citation and the GDP delta.
      ind.coverage = ind.value == null ? "missing" : "partial";
      if (!ind.citation_id) ind.citation_id = `${wbCodeToCitationStem(code)}-${iso3.toLowerCase()}`;
      Object.assign(ind, alignWbIndicatorFields(ind));
      NEEDS_DATA.push({
        file: fileName,
        parameter: paramSlug,
        geo: iso3,
        reason: `indicator ${code}: no live value (kept existing; WB ${bundle.ok ? "no obs" : "API offline"})`,
      });
    }
  }

  // 2. Refresh heatmap (25 countries) for the parameter's primary heatmap indicator
  const heatmapCode = HEATMAP_INDICATOR[paramSlug];
  let heatmapBundle: IndicatorBundle | null = null;
  if (heatmapCode) {
    heatmapBundle = await getIndicator(heatmapCode);
    recordMeta(heatmapCode, heatmapBundle);
    const newHeatmap: Array<{ geography_id: string; value: number | null; citation_id: string; year?: number | null }> = [];
    for (const c of ISO3_COUNTRIES) {
      const s = heatmapBundle.data.get(c);
      newHeatmap.push({
        geography_id: c,
        value: s?.latest_value ?? null,
        citation_id: `${wbCodeToCitationStem(heatmapCode)}-${c.toLowerCase()}${s?.latest_year ? "-" + s.latest_year : ""}`,
        year: s?.latest_year ?? null,
      });
    }
    payload.heatmap = newHeatmap;
  }

  // 3. Refresh comparison row from heatmap data
  if (heatmapBundle && heatmapBundle.ok) {
    const code = heatmapCode!;
    const countryVal = heatmapBundle.data.get(iso3 === "LATAM" ? "LCN" : iso3);
    const wld = heatmapBundle.data.get("WLD");
    const oecd = heatmapBundle.data.get("OED");
    const zj = heatmapBundle.data.get("LCN");
    // Country values across 25 LATAM countries → mean / best / worst
    const countryVals: Array<{ iso: string; v: number; y: number | null }> = [];
    for (const c of ISO3_COUNTRIES) {
      const s = heatmapBundle.data.get(c);
      if (s?.latest_value != null) countryVals.push({ iso: c, v: s.latest_value, y: s.latest_year });
    }
    countryVals.sort((a, b) => b.v - a.v);
    const goodDir = (indicators[0]?.good_direction ?? "up") as string;
    const best = goodDir === "down" ? countryVals[countryVals.length - 1] : countryVals[0];
    const worst = goodDir === "down" ? countryVals[0] : countryVals[countryVals.length - 1];
    const latam_mean =
      zj?.latest_value ??
      (countryVals.length ? countryVals.reduce((a, b) => a + b.v, 0) / countryVals.length : null);
    const subregion = SUBREGION[iso3];
    const subregionVals = subregion
      ? countryVals.filter((c) => SUBREGION[c.iso] === subregion).map((c) => c.v)
      : [];
    const subregion_mean =
      subregionVals.length > 0 ? subregionVals.reduce((a, b) => a + b, 0) / subregionVals.length : null;
    const stem = wbCodeToCitationStem(code);

    const cmp: CellPayload["comparison"] = [
      {
        geography_id: iso3,
        label: iso3 === "LATAM" ? "LATAM (promedio)" : COUNTRY_LABEL[iso3] ?? iso3,
        value: countryVal?.latest_value ?? null,
        citation_id: `${stem}-${iso3.toLowerCase()}${countryVal?.latest_year ? "-" + countryVal.latest_year : ""}`,
      },
      {
        geography_id: "LATAM",
        label: "LATAM (promedio)",
        value: latam_mean,
        citation_id: `${stem}-latam-mean`,
      },
    ];
    if (subregion && subregion_mean != null) {
      cmp.push({
        geography_id: subregion,
        label: subregion,
        value: subregion_mean,
        citation_id: `${stem}-subregion-${slug(subregion)}`,
      });
    }
    cmp.push({
      geography_id: "OECD",
      label: "OCDE (referencia)",
      value: oecd?.latest_value ?? null,
      citation_id: `${stem}-oecd`,
    });
    cmp.push({
      geography_id: "WORLD",
      label: "Mundo",
      value: wld?.latest_value ?? null,
      citation_id: `${stem}-world`,
    });
    if (best) {
      cmp.push({
        geography_id: best.iso,
        label: `Mejor regional · ${COUNTRY_LABEL[best.iso] ?? best.iso}`,
        value: best.v,
        citation_id: `${stem}-${best.iso.toLowerCase()}${best.y ? "-" + best.y : ""}`,
      });
    }
    if (worst) {
      cmp.push({
        geography_id: worst.iso,
        label: `Peor regional · ${COUNTRY_LABEL[worst.iso] ?? worst.iso}`,
        value: worst.v,
        citation_id: `${stem}-${worst.iso.toLowerCase()}${worst.y ? "-" + worst.y : ""}`,
      });
    }
    payload.comparison = cmp;
  } else if (heatmapCode) {
    NEEDS_DATA.push({
      file: fileName,
      parameter: paramSlug,
      geo: iso3,
      reason: `heatmap indicator ${heatmapCode}: API returned no data (kept existing benchmarks)`,
    });
  }

  // 4. trends.primary from first indicator series
  if (indicators[0]?.series?.length) {
    payload.trends = {
      ...(payload.trends ?? {}),
      primary: indicators[0].series,
      events: payload.trends?.events ?? [],
      primary_citation_id: indicators[0].citation_id,
    };
  }

  // 5. Rebuild citations[] with real URLs + titles
  const newCitations: CitationRec[] = [];
  const seenCiteIds = new Set<string>();
  const pushCite = (c: CitationRec) => {
    if (seenCiteIds.has(c.id)) return;
    seenCiteIds.add(c.id);
    newCitations.push(c);
  };

  for (const ind of indicators) {
    if (ind.source && !/world bank/i.test(ind.source)) continue; // foreign-source: see ingest-multisource.ts
    const code = indicatorIdToWbCode(ind.id);
    const meta = WB_TITLE[code];
    pushCite({
      id: ind.citation_id,
      source: "World Bank Open Data",
      title: meta
        ? `${meta.es} (${meta.en}) · ${iso3 === "LATAM" ? "Latin America & Caribbean" : COUNTRY_LABEL[iso3] ?? iso3}${ind.vintage_year ? `, ${ind.vintage_year}` : ""}`
        : `${code} · ${iso3}`,
      url: wbIndicatorUrl(code, isoToIso2(iso3)),
      retrieved_at: REFRESH_AT,
      year: ind.vintage_year ?? null,
    });
  }
  if (heatmapCode && heatmapBundle?.ok) {
    const stem = wbCodeToCitationStem(heatmapCode);
    const meta = WB_TITLE[heatmapCode];
    for (const row of payload.heatmap) {
      pushCite({
        id: row.citation_id,
        source: "World Bank Open Data",
        title: meta
          ? `${meta.es} · ${COUNTRY_LABEL[row.geography_id] ?? row.geography_id}${row.year ? `, ${row.year}` : ""}`
          : `${heatmapCode} · ${row.geography_id}`,
        url: wbIndicatorUrl(heatmapCode, isoToIso2(row.geography_id)),
        retrieved_at: REFRESH_AT,
        year: row.year ?? null,
      });
    }
    pushCite({
      id: `${stem}-latam-mean`,
      source: "World Bank (derived)",
      title: `LATAM mean of ${meta?.es ?? heatmapCode} (Futuros mean over 25 countries)`,
      url: wbIndicatorUrl(heatmapCode, "ZJ"),
      retrieved_at: REFRESH_AT,
    });
    pushCite({
      id: `${stem}-oecd`,
      source: "World Bank Open Data (OECD aggregate)",
      title: `${meta?.es ?? heatmapCode} (OECD aggregate)`,
      url: wbIndicatorUrl(heatmapCode, "OE"),
      retrieved_at: REFRESH_AT,
    });
    pushCite({
      id: `${stem}-world`,
      source: "World Bank Open Data (World aggregate)",
      title: `${meta?.es ?? heatmapCode} (World aggregate)`,
      url: wbIndicatorUrl(heatmapCode, "1W"),
      retrieved_at: REFRESH_AT,
    });
  }
  // Preserve curated + gap-wave citations, and every other non-WB citation
  // already on the cell. Multisource / observatory adapters mint prefixes that
  // are not always in GAP_PREFIX_RULES yet (cepal-, gfw-, gem-, eia-, …); a
  // WB refresh must not delete them. Superseded `wb-*-YYYY` ids are omitted
  // because the loop above already pushed the live WB citation ids.
  for (const c of payload.citations ?? []) {
    const id = c.id ?? "";
    if (shouldPreserveCitation(id) || !/^wb-/i.test(id)) {
      pushCite({ ...c, retrieved_at: c.retrieved_at ?? REFRESH_AT });
    }
  }
  payload.citations = newCitations;

  // 6. Evidence score
  const recencyMonths =
    indicators.length > 0
      ? Math.min(
          ...indicators
            .filter((i) => i.series?.length)
            .map((i) => monthsSinceLatestObservation(i.series, new Date(REFRESH_AT))),
        )
      : Number.POSITIVE_INFINITY;
  const simulated = primarySources.length === 0;
  const evidence = scoreEvidence({
    primary_sources: primarySources.length,
    recency_months: Number.isFinite(recencyMonths) ? recencyMonths : 9999,
    agreement: 1.0, // single-source for now (no cross-source disagreement detection yet)
    simulated,
  });
  payload.evidence_badge = evidence;
  cell.evidence_badge = evidence;

  // 7. Refresh timestamps
  payload.last_refreshed = REFRESH_AT;
  cell.last_refreshed = REFRESH_AT;
  cell.generated_at = REFRESH_AT;
  payload.generated_at = REFRESH_AT;

  // 8. coverage flag
  if (simulated) {
    payload.coverage = "simulated";
    NEEDS_DATA.push({
      file: fileName,
      parameter: paramSlug,
      geo: iso3,
      reason: "no primary indicators returned data (WGI offline or LATAM aggregate)",
    });
  } else if (indicators.some((i) => i.coverage !== "primary")) {
    payload.coverage = "partial";
  } else {
    payload.coverage = "full";
  }

  // Compact JSON — parameter-cache cells on main are single-line; pretty-print
  // turns every refresh into a 10k-line formatting diff that conflicts with
  // every other pcache lane (ingest-multisource writes compact too).
  await fs.writeFile(filePath, JSON.stringify(cell) + "\n");
}

function isoToIso2(iso3: string): string | undefined {
  const map: Record<string, string> = {
    ARG: "AR", BLZ: "BZ", BOL: "BO", BRA: "BR", CHL: "CL", COL: "CO", CRI: "CR",
    CUB: "CU", DOM: "DO", ECU: "EC", GTM: "GT", GUY: "GY", HND: "HN", HTI: "HT",
    JAM: "JM", MEX: "MX", NIC: "NI", PAN: "PA", PER: "PE", PRY: "PY", SLV: "SV",
    SUR: "SR", TTO: "TT", URY: "UY", VEN: "VE", LATAM: "ZJ",
  };
  return map[iso3];
}

function slug(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// ─── Frontier indicators refresh ─────────────────────────────────────────
async function refreshFrontier(): Promise<void> {
  // Since 2026-08-23 every frontier value is read out of parameter-cache with its
  // citation (scripts/bake-frontier-indicators.ts); there is no synthesised row left
  // to grade. This pass only recomputes evidence_badge. It NEVER re-fetches values,
  // so it must NOT bump last_refreshed: that would signal a freshness the data does
  // not have. last_refreshed stays at the date the value was actually obtained
  // (backfilled from the bake's generated_at when absent).
  //
  // A `status: "no-source"` row has no value, so it gets no badge at all. Scoring it
  // would stamp `simulated: true` onto a row that makes no claim, and
  // scripts/check-frontier-provenance.ts fails the build on exactly that.
  const files = await fs.readdir(FRONTIER);
  for (const f of files) {
    if (!f.endsWith(".json") || f.startsWith("_")) continue;
    const fp = path.join(FRONTIER, f);
    const raw = await fs.readFile(fp, "utf8");
    let doc: any;
    try { doc = JSON.parse(raw); } catch { continue; }
    const inds = doc.indicators ?? [];
    let citedCount = 0, noSourceCount = 0, uncitedCount = 0;
    for (const ind of inds) {
      if (ind.status === "no-source" || ind.value === null || ind.value === undefined) {
        delete ind.evidence_badge;
        noSourceCount++;
        continue;
      }
      const cited = ind.provenance === "cited" && !!ind.citation_id;
      if (!cited) uncitedCount++;
      const asOf = String(ind.as_of ?? "");
      // estimate recency months
      const asOfYear = parseInt((asOf.match(/^(\d{4})/) ?? [, "0"])[1], 10);
      const asOfMonths = asOfYear ? (REFRESH_DATE_MS - new Date(asOfYear, 6, 1).getTime()) / (1000 * 60 * 60 * 24 * 30.44) : 9999;
      ind.evidence_badge = scoreEvidence({
        primary_sources: cited ? 1 : 0,
        recency_months: asOfMonths,
        agreement: 1.0,
        simulated: false,
      });
      // Preserve the value's real retrieval date; only backfill when missing.
      ind.last_refreshed = ind.last_refreshed ?? doc.generated_at ?? ind.as_of;
      if (cited) citedCount++;
    }
    // doc-level evidence
    doc.evidence_badge = {
      grade: citedCount >= 5 ? "B" : citedCount >= 2 ? "C" : "D",
      score: citedCount / (citedCount + uncitedCount || 1),
      primary_sources: citedCount,
      cited_count: citedCount,
      uncited_count: uncitedCount,
      no_source_count: noSourceCount,
    };
    doc.last_refreshed = doc.last_refreshed ?? doc.generated_at;
    // An uncited value must never ship. Flag it loudly rather than grading it down.
    if (uncitedCount > 0) {
      NEEDS_DATA.push({
        file: `frontier-indicators/${f}`,
        parameter: "frontier-tech",
        geo: doc.iso3 ?? f.replace(".json", ""),
        reason: `${uncitedCount} indicator(s) carry a value with no citation: re-run bake-frontier-indicators.ts`,
      });
    }
    // A no-source row is an honest gap in the open-source universe, not a defect
    // in this bake. Recorded once per country so the gap stays visible.
    if (noSourceCount > 0) {
      NEEDS_DATA.push({
        file: `frontier-indicators/${f}`,
        parameter: "frontier-tech",
        geo: doc.iso3 ?? f.replace(".json", ""),
        reason: `${noSourceCount} frontier indicator(s) have no source for this country (value withheld, never estimated)`,
      });
    }
    await fs.writeFile(fp, JSON.stringify(doc, null, 2) + "\n");
  }
}

const EM_DASH = "\u2014";
const CITATION_SHARDS = path.join(ROOT, "public", "data", "citations");

function citationTitle(title: string): string {
  return title.replaceAll(` ${EM_DASH} `, " · ").replaceAll(EM_DASH, " · ");
}

/** Insert missing citation records into the pretty-printed catalog without rewriting the rest. */
function insertCatalogRecords(raw: string, records: CitationRec[]): { text: string; added: string[] } {
  const have = new Set([...raw.matchAll(/"id": "([^"]+)"/g)].map((m) => m[1]!));
  const pending = records
    .filter((r) => r.id && !have.has(r.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  const added: string[] = [];
  let text = raw.endsWith("\n") ? raw : `${raw}\n`;
  for (const rec of pending) {
    const block = JSON.stringify(
      {
        id: rec.id,
        source: rec.source,
        title: citationTitle(rec.title),
        ...(rec.url ? { url: rec.url } : {}),
        retrieved_at: rec.retrieved_at,
        ...(rec.year != null ? { year: rec.year } : {}),
      },
      null,
      2,
    )
      .split("\n")
      .map((line) => `  ${line}`)
      .join("\n");
    const ids = [...text.matchAll(/"id": "([^"]+)"/g)];
    let insertAt = -1;
    for (const m of ids) {
      if (m[1]! > rec.id && m.index != null) {
        const objStart = text.lastIndexOf("\n  {", m.index);
        if (objStart >= 0) insertAt = objStart + 1;
        break;
      }
    }
    if (insertAt < 0) {
      const close = text.lastIndexOf("\n]");
      if (close < 0) throw new Error("citations.json has no closing array");
      const head = text.slice(0, close).replace(/}\s*$/, "},");
      text = `${head}\n${block}\n]\n`;
    } else {
      text = `${text.slice(0, insertAt)}${block},\n${text.slice(insertAt)}`;
    }
    added.push(rec.id);
    have.add(rec.id);
  }
  return { text, added };
}

/**
 * Retarget wb-* citation ids to the max finite series year and recompute
 * ny_gdp_pcap_cd.delta_pct from the prior observation. Reads the cells already
 * on disk. Does not fetch and does not touch retrieved_at on existing records.
 */
async function alignCachedWbIndicators(onlyTerms: string[]): Promise<void> {
  const files = (await fs.readdir(PCACHE))
    .filter((f) => f.endsWith(".json"))
    .filter((f) => onlyTerms.length === 0 || onlyTerms.some((t) => f.toLowerCase().includes(t)))
    .sort();
  console.log(`[refresh] --align-cached files=${files.length}`);
  const toCatalog: CitationRec[] = [];
  let cellsWritten = 0;
  let citesMoved = 0;
  let deltasMoved = 0;

  for (const f of files) {
    const fp = path.join(PCACHE, f);
    const cell = JSON.parse(await fs.readFile(fp, "utf8")) as CellFile;
    const indicators = cell.payload?.indicators;
    if (!Array.isArray(indicators)) continue;
    const idMap = new Map<string, string>();
    let changed = false;
    for (const ind of indicators) {
      if (!isWbSeriesCitation(ind.citation_id) && ind.id !== "ny_gdp_pcap_cd") continue;
      const beforeCite = ind.citation_id;
      const beforeDelta = ind.delta_pct;
      const beforeVintage = ind.vintage_year;
      const aligned = alignWbIndicatorFields(ind);
      if (
        aligned.citation_id === beforeCite &&
        aligned.delta_pct === beforeDelta &&
        aligned.vintage_year === beforeVintage
      ) {
        continue;
      }
      if (aligned.citation_id !== beforeCite) {
        idMap.set(beforeCite, aligned.citation_id);
        citesMoved++;
      }
      if (aligned.delta_pct !== beforeDelta) deltasMoved++;
      ind.citation_id = aligned.citation_id;
      ind.vintage_year = aligned.vintage_year;
      ind.delta_pct = aligned.delta_pct;
      changed = true;
    }
    if (idMap.size) {
      const retarget = (rows: Array<{ citation_id?: string }> | undefined) => {
        if (!Array.isArray(rows)) return;
        for (const row of rows) {
          const next = row.citation_id ? idMap.get(row.citation_id) : undefined;
          if (next) row.citation_id = next;
        }
      };
      retarget(cell.payload.comparison);
      retarget(cell.payload.heatmap);
      const primary = cell.payload.trends?.primary_citation_id;
      if (primary && idMap.has(primary)) cell.payload.trends.primary_citation_id = idMap.get(primary)!;
      const cellCites: CitationRec[] = Array.isArray(cell.payload.citations) ? cell.payload.citations : [];
      const have = new Set(cellCites.map((c) => c.id));
      for (const newId of idMap.values()) {
        const existing = cellCites.find((c) => c.id === newId);
        if (existing) {
          toCatalog.push(existing);
          continue;
        }
        const oldId = [...idMap.entries()].find(([, v]) => v === newId)?.[0];
        const old = oldId ? cellCites.find((c) => c.id === oldId) : undefined;
        if (!old || have.has(newId)) continue;
        const year = Number(newId.slice(-4));
        const created: CitationRec = {
          ...old,
          id: newId,
          title: citationTitle(old.title).replace(String(old.year ?? ""), String(year)),
          year,
        };
        cellCites.push(created);
        have.add(newId);
        toCatalog.push(created);
      }
      cell.payload.citations = cellCites;
    }
    if (!changed) continue;
    await fs.writeFile(fp, JSON.stringify(cell) + "\n");
    cellsWritten++;
  }

  if (toCatalog.length) {
    const raw = await fs.readFile(CITATIONS_OUT, "utf8");
    const { text, added } = insertCatalogRecords(raw, toCatalog);
    if (added.length) {
      await fs.writeFile(CITATIONS_OUT, text);
      await addShardRecords(added, toCatalog);
      console.log(`[refresh] citations.json +${added.length}: ${added.join(", ")}`);
    } else {
      console.log("[refresh] citations.json already held every tip-year id");
    }
  }
  console.log(
    `[refresh] align-cached cells=${cellsWritten} citations_retargeted=${citesMoved} deltas=${deltasMoved}`,
  );
}

async function addShardRecords(addedIds: string[], records: CitationRec[]): Promise<void> {
  const byId = new Map(records.map((r) => [r.id, r]));
  const indexPath = path.join(CITATION_SHARDS, "_index.json");
  let index: {
    total_records?: number;
    sharded_records?: number;
    per_country?: Record<string, number>;
  } = {};
  try {
    index = JSON.parse(await fs.readFile(indexPath, "utf8"));
  } catch {
    index = {};
  }
  const per = index.per_country ?? {};
  let sharded = 0;
  for (const id of addedIds) {
    const rec = byId.get(id);
    if (!rec) continue;
    const iso = id.match(/-([a-z]{3})-\d{4}$/)?.[1]?.toUpperCase();
    if (!iso || !ISO3_COUNTRIES.includes(iso)) continue;
    const shardPath = path.join(CITATION_SHARDS, `${iso}.json`);
    let shard: CitationRec[] = [];
    try {
      shard = JSON.parse(await fs.readFile(shardPath, "utf8")) as CitationRec[];
    } catch {
      shard = [];
    }
    if (shard.some((c) => c.id === id)) continue;
    shard.push({
      id: rec.id,
      source: rec.source,
      title: citationTitle(rec.title),
      ...(rec.url ? { url: rec.url } : {}),
      retrieved_at: rec.retrieved_at,
      ...(rec.year != null ? { year: rec.year } : {}),
    });
    shard.sort((a, b) => a.id.localeCompare(b.id));
    await fs.writeFile(shardPath, JSON.stringify(shard));
    per[iso] = (per[iso] ?? 0) + 1;
    sharded++;
  }
  if (sharded > 0) {
    index.per_country = per;
    index.total_records = (index.total_records ?? 0) + addedIds.length;
    index.sharded_records = (index.sharded_records ?? 0) + sharded;
    await fs.writeFile(indexPath, JSON.stringify(index, null, 2) + "\n");
  }
}

// ─── Main ────────────────────────────────────────────────────────────────
async function main() {
  console.log("[refresh] start", REFRESH_AT);
  await fs.mkdir(path.dirname(NEEDS_OUT), { recursive: true });

  // `--only=<substr>` (comma-list) limits parameter-cache files by filename
  // (pillar slug or `__ISO` fragment). `--skip-frontier` leaves frontier-
  // indicators alone so a narrow pillar refresh does not rewrite that lane.
  const onlyArg = process.argv.find((a) => a.startsWith("--only="));
  const onlyTerms = onlyArg
    ? onlyArg.slice("--only=".length).toLowerCase().split(",").filter(Boolean)
    : [];
  const skipFrontier = process.argv.includes("--skip-frontier");
  if (process.argv.includes("--align-cached")) {
    await alignCachedWbIndicators(onlyTerms);
    return;
  }

  // 1. Refresh parameter-cache (260 cells, or `--only` subset)
  const files = (await fs.readdir(PCACHE))
    .filter((f) => f.endsWith(".json"))
    .filter((f) =>
      onlyTerms.length === 0 ||
      onlyTerms.some((t) => f.toLowerCase().includes(t)),
    )
    .sort();
  if (onlyTerms.length) {
    console.log(
      `[refresh] --only=${onlyTerms.join(",")} → ${files.length} file(s)`,
    );
  }
  console.log(`[refresh] processing ${files.length} parameter-cache files`);
  let n = 0;
  for (const f of files) {
    try {
      await refreshCell(path.join(PCACHE, f));
      n++;
      if (n % 20 === 0) console.log(`[refresh] ${n}/${files.length}`);
    } catch (e) {
      console.error(`[refresh] ${f} failed:`, (e as Error).message);
      NEEDS_DATA.push({
        file: f,
        parameter: f.split("__")[0],
        geo: f.split("__")[1]?.replace(".json", "") ?? "?",
        reason: `refresh threw: ${(e as Error).message}`,
      });
    }
  }
  console.log(`[refresh] done parameter-cache (${n}/${files.length})`);

  // 1b. Upsert World Bank citation rows from refreshed cells into the global
  // citations.json catalog. Cells carry the new `wb-*-YYYY` ids; without this
  // merge, check-parameter-cache-citations fails on orphans (the catalog still
  // held the prior year suffix).
  let catalog: CitationRec[] = [];
  try {
    catalog = JSON.parse(await fs.readFile(CITATIONS_OUT, "utf8")) as CitationRec[];
  } catch {
    catalog = [];
  }
  const byId = new Map(catalog.map((c) => [c.id, c]));
  let citesAdded = 0;
  for (const f of files) {
    try {
      const cell = JSON.parse(await fs.readFile(path.join(PCACHE, f), "utf8")) as CellFile;
      for (const c of cell.payload?.citations ?? []) {
        if (!c?.id || !/^wb-/i.test(c.id)) continue;
        if (!byId.has(c.id)) {
          byId.set(c.id, c);
          citesAdded++;
        }
      }
    } catch {
      /* cell already logged above if unreadable */
    }
  }
  if (citesAdded > 0) {
    const merged = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
    await fs.writeFile(CITATIONS_OUT, JSON.stringify(merged, null, 2) + "\n");
    console.log(`[refresh] citations.json +${citesAdded} (now ${merged.length})`);
  }

  // 2. Refresh frontier-indicators
  if (skipFrontier) {
    console.log("[refresh] skip frontier-indicators (--skip-frontier)");
  } else {
    await refreshFrontier();
    console.log("[refresh] done frontier-indicators");
  }

  // 3. Write refresh-meta.json — MERGE into the existing file, never overwrite
  // it whole. The file is shared with scripts/ingest-all.ts, which owns the
  // `sources` ledger that /metodologia §5 renders; a wholesale write here
  // destroyed that block on 2026-07-02 and blanked the transparency table.
  let existingMeta: Record<string, unknown> = {};
  try {
    existingMeta = JSON.parse(await fs.readFile(META_OUT, "utf8"));
  } catch {
    /* first run: no existing file */
  }
  // Per-indicator rows merge too, not just the top level: scripts/recheck-wb-freshness.ts
  // adds fields this writer does not compute (source_frontier_year,
  // source_countries_with_data). A wholesale replace of the `indicators` block
  // silently dropped them on every refresh.
  const existingIndicators = (existingMeta.indicators ?? {}) as Record<string, Record<string, unknown>>;
  const mergedIndicators: Record<string, unknown> = {};
  for (const [code, row] of Object.entries(REFRESH_META)) {
    mergedIndicators[code] = { ...(existingIndicators[code] ?? {}), ...row };
  }
  const mergedMeta: Record<string, unknown> = {
    ...existingMeta,
    generated_at: REFRESH_AT,
    total_indicators: Object.keys(REFRESH_META).length,
    indicators: mergedIndicators,
  };
  // Schema guard: this writer may only replace generated_at/total_indicators/
  // indicators. If a key that existed before (e.g. `sources`) would be dropped,
  // abort instead of shipping a destructive write.
  for (const key of Object.keys(existingMeta)) {
    if (!(key in mergedMeta)) {
      throw new Error(`[refresh] refusing to write ${META_OUT}: would drop existing key "${key}"`);
    }
  }
  await fs.writeFile(META_OUT, JSON.stringify(mergedMeta, null, 2) + "\n");
  console.log(`[refresh] wrote ${META_OUT} (merged; preserved keys: ${Object.keys(existingMeta).filter((k) => !["generated_at", "total_indicators", "indicators"].includes(k)).join(", ") || "none"})`);

  // 4. Write NEEDS_DATA_A.md
  const grouped = new Map<string, CellNeedsEntry[]>();
  for (const e of NEEDS_DATA) {
    const k = e.parameter;
    grouped.set(k, [...(grouped.get(k) ?? []), e]);
  }
  let md = `# NEEDS_DATA: Stream A residue\n\nGenerated: ${REFRESH_AT}\nTotal flagged: ${NEEDS_DATA.length}\n\n`;
  md += `Cells listed below either (a) lack a live World Bank value for the latest cycle, (b) depend on retired WGI endpoints (VA.EST / RL.EST), or (c) name a frontier-tech indicator that no open source publishes for that country (the value is withheld, never estimated).\n\n`;
  for (const [param, entries] of [...grouped.entries()].sort()) {
    md += `## ${param} (${entries.length})\n\n`;
    md += "| File | Geo | Reason |\n|---|---|---|\n";
    for (const e of entries) md += `| ${e.file} | ${e.geo} | ${e.reason} |\n`;
    md += "\n";
  }
  await fs.writeFile(NEEDS_OUT, md);
  console.log(`[refresh] wrote ${NEEDS_OUT} (${NEEDS_DATA.length} entries)`);

  // 5. Summary
  const indicatorCount = Object.keys(REFRESH_META).length;
  const indicatorsLive = Object.values(REFRESH_META).filter((m) => m.countries_with_data > 0).length;
  console.log(`[refresh] summary: ${indicatorCount} indicators exercised, ${indicatorsLive} returning data`);
  console.log(`[refresh] cells flagged: ${NEEDS_DATA.length}`);
}

main().catch((e) => {
  console.error("[refresh] fatal:", e);
  process.exit(1);
});
