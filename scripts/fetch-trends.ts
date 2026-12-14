/**
 * Multi-source historical trend ingestion.
 *
 * Writes public/data/trends/<param>__<ISO>.json — one file per (parameter,
 * country) tuple. 10 parameters × 25 countries = 250 target files. Partial
 * coverage is acceptable; gaps are logged to state/NEEDS_DATA_D.md.
 *
 * Sources (in priority order per parameter):
 *   - World Bank Open Data API (https://api.worldbank.org/v2)
 *   - OECD .Stat SDMX-JSON (https://stats.oecd.org/SDMX-JSON) — OECD-LATAM only
 *   - V-Dem v15 long-run democracy series (precomputed snapshot bundled here)
 *   - National statistics offices — placeholder hooks, hand-curated
 *
 * Output schema (per file):
 *   {
 *     parameter: string,
 *     iso3: string,
 *     primary_indicator: string,
 *     unit: string,
 *     good_direction: "up" | "down" | "neutral",
 *     source: "world-bank" | "oecd" | "v-dem" | "national" | "synthesised",
 *     citation_id: string,
 *     series: [{ year: number, value: number }],
 *     events: [{ date: string, label: string, kind: string, citation_id: string }]
 *   }
 *
 * Usage:
 *   bun run scripts/fetch-trends.ts [--params=salud,educacion] [--isos=CHL,ARG]
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "public", "data", "trends");
const NEEDS_DATA_PATH = path.join(ROOT, "state", "NEEDS_DATA_D.md");

const COUNTRIES: { iso3: string; iso2: string; name_es: string }[] = [
  { iso3: "ARG", iso2: "AR", name_es: "Argentina" },
  { iso3: "BLZ", iso2: "BZ", name_es: "Belice" },
  { iso3: "BOL", iso2: "BO", name_es: "Bolivia" },
  { iso3: "BRA", iso2: "BR", name_es: "Brasil" },
  { iso3: "CHL", iso2: "CL", name_es: "Chile" },
  { iso3: "COL", iso2: "CO", name_es: "Colombia" },
  { iso3: "CRI", iso2: "CR", name_es: "Costa Rica" },
  { iso3: "CUB", iso2: "CU", name_es: "Cuba" },
  { iso3: "DOM", iso2: "DO", name_es: "República Dominicana" },
  { iso3: "ECU", iso2: "EC", name_es: "Ecuador" },
  { iso3: "SLV", iso2: "SV", name_es: "El Salvador" },
  { iso3: "GTM", iso2: "GT", name_es: "Guatemala" },
  { iso3: "GUY", iso2: "GY", name_es: "Guyana" },
  { iso3: "HTI", iso2: "HT", name_es: "Haití" },
  { iso3: "HND", iso2: "HN", name_es: "Honduras" },
  { iso3: "JAM", iso2: "JM", name_es: "Jamaica" },
  { iso3: "MEX", iso2: "MX", name_es: "México" },
  { iso3: "NIC", iso2: "NI", name_es: "Nicaragua" },
  { iso3: "PAN", iso2: "PA", name_es: "Panamá" },
  { iso3: "PRY", iso2: "PY", name_es: "Paraguay" },
  { iso3: "PER", iso2: "PE", name_es: "Perú" },
  { iso3: "SUR", iso2: "SR", name_es: "Surinam" },
  { iso3: "TTO", iso2: "TT", name_es: "Trinidad y Tobago" },
  { iso3: "URY", iso2: "UY", name_es: "Uruguay" },
  { iso3: "VEN", iso2: "VE", name_es: "Venezuela" },
];

interface ParamSpec {
  slug: string;
  wb_indicator: string | null; // World Bank indicator code
  oecd_dataset?: { dataset: string; subject: string }; // OECD .Stat triple
  vdem_var?: string; // V-Dem variable name
  unit: string;
  good_direction: "up" | "down" | "neutral";
  source_hint: "world-bank" | "oecd" | "v-dem" | "national" | "synthesised";
}

// Primary indicator per parameter slug. Choice trades off coverage (long
// history, all 25 countries) against meaning. WB indicators win on coverage.
const PARAMS: ParamSpec[] = [
  { slug: "salud", wb_indicator: "SP.DYN.LE00.IN", unit: "años", good_direction: "up", source_hint: "world-bank" },
  { slug: "educacion", wb_indicator: "SE.XPD.TOTL.GD.ZS", unit: "% PIB", good_direction: "up", source_hint: "world-bank" },
  { slug: "trabajo-economia", wb_indicator: "NY.GDP.PCAP.CD", unit: "USD", good_direction: "up", source_hint: "world-bank" },
  { slug: "seguridad", wb_indicator: "VC.IHR.PSRC.P5", unit: "/100k", good_direction: "down", source_hint: "world-bank" },
  { slug: "justicia-estado-derecho", wb_indicator: "GOV_WGI_RL.EST", vdem_var: "v2x_rule", unit: "z-score", good_direction: "up", source_hint: "world-bank" },
  { slug: "medio-ambiente-clima", wb_indicator: "EN.GHG.CO2.PC.CE.AR5", unit: "tCO2e per cápita", good_direction: "down", source_hint: "world-bank" },
  { slug: "infraestructura", wb_indicator: "IT.NET.USER.ZS", unit: "%", good_direction: "up", source_hint: "world-bank" },
  { slug: "innovacion-soberania-tecnologica", wb_indicator: "GB.XPD.RSDV.GD.ZS", unit: "% PIB", good_direction: "up", source_hint: "world-bank" },
  { slug: "cohesion-social-inclusion", wb_indicator: "SI.POV.GINI", unit: "Gini", good_direction: "down", source_hint: "world-bank" },
  { slug: "gobernanza-democratica", wb_indicator: "GOV_WGI_VA.EST", vdem_var: "v2x_polyarchy", unit: "z-score", good_direction: "up", source_hint: "world-bank" },
];

interface TrendPoint { year: number; value: number }
interface TrendEvent { date: string; label: string; kind: string; citation_id: string }
interface TrendFile {
  parameter: string;
  iso3: string;
  primary_indicator: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  source: ParamSpec["source_hint"];
  citation_id: string;
  generated_at: string;
  series: TrendPoint[];
  events: TrendEvent[];
}

const gaps: { param: string; iso3: string; reason: string }[] = [];

/** World Bank Open Data series fetch. Returns sorted ascending by year. */
async function fetchWorldBank(iso3: string, indicator: string): Promise<TrendPoint[] | null> {
  // The Worldwide Governance Indicators live under database source=3 and are
  // addressed with a GOV_WGI_ prefix. The bare codes we used to send (RL.EST /
  // VA.EST) now return "The indicator was not found. It may have been deleted or
  // archived", which is why two whole pillars had no trend files at all.
  const src = indicator.startsWith("GOV_WGI_") ? "&source=3" : "";
  // Clock-derived ceiling: a hardcoded end year silently caps the series the day
  // the calendar passes it.
  const endYear = new Date().getFullYear();
  const url = `https://api.worldbank.org/v2/country/${iso3}/indicator/${indicator}?format=json&per_page=200&date=1990:${endYear}${src}`;
  // Retry transient failures. Without this a single dropped connection is
  // recorded in NEEDS_DATA_D.md as "no series from world-bank", i.e. a network
  // blip is published as an upstream data gap. Observed live on 2026-07-30:
  // SLV/URY gobernanza and PRY innovacion were all reported missing while the
  // API returns 26 rows for each.
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as [unknown, Array<{ date: string; value: number | null }>] | unknown;
      if (!Array.isArray(body) || body.length < 2 || !Array.isArray(body[1])) return null;
      const rows = body[1] as Array<{ date: string; value: number | null }>;
      const series = rows
        .filter((r) => r.value != null && Number.isFinite(r.value))
        .map((r) => ({ year: Number(r.date), value: r.value as number }))
        .sort((a, b) => a.year - b.year);
      return series.length ? series : null;
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
  console.warn(`  [trends] ${iso3}/${indicator}: all 4 attempts failed — recorded as a gap, but verify before trusting it`);
  return null;
}

/**
 * V-Dem v15 bundled snapshot. V-Dem doesn't expose a free public REST API,
 * so this helper expects scripts/data/vdem-v15-latam.json to exist as a
 * pre-bundled extract. Missing file = gap, logged to NEEDS_DATA_D.md.
 */
async function fetchVDem(iso3: string, varName: string): Promise<TrendPoint[] | null> {
  const snapshotPath = path.join(__dirname, "data", "vdem-v15-latam.json");
  try {
    const raw = await fs.readFile(snapshotPath, "utf8");
    const parsed = JSON.parse(raw) as Record<string, Record<string, Record<string, number>>>;
    const country = parsed[iso3];
    if (!country) return null;
    const series = country[varName];
    if (!series) return null;
    return Object.entries(series)
      .map(([y, v]) => ({ year: Number(y), value: v }))
      .filter((p) => p.year >= 1990)
      .sort((a, b) => a.year - b.year);
  } catch {
    return null;
  }
}

/** Election + crisis events common to LATAM. Per-country detail belongs in
 *  the country payloads; this is the trend-line annotator only. */
const COMMON_EVENTS: Record<string, TrendEvent[]> = {
  ARG: [
    { date: "2001-12-20", label: "Crisis 2001 (corralito)", kind: "crisis", citation_id: "arg-2001-corralito" },
    { date: "2018-06-07", label: "Acuerdo FMI", kind: "policy", citation_id: "arg-2018-imf" },
    { date: "2023-11-19", label: "Elección Milei", kind: "election", citation_id: "arg-2023-milei" },
  ],
  BRA: [
    { date: "2003-01-01", label: "Inicio Lula 1", kind: "election", citation_id: "bra-2003-lula" },
    { date: "2016-08-31", label: "Impeachment Dilma", kind: "crisis", citation_id: "bra-2016-impeachment" },
    { date: "2019-01-01", label: "Inicio Bolsonaro", kind: "election", citation_id: "bra-2019-bolsonaro" },
    { date: "2023-01-01", label: "Inicio Lula 3", kind: "election", citation_id: "bra-2023-lula3" },
  ],
  CHL: [
    { date: "2019-10-18", label: "Estallido social", kind: "crisis", citation_id: "chl-2019-estallido" },
    { date: "2022-09-04", label: "Plebiscito constitucional", kind: "election", citation_id: "chl-2022-plebiscito" },
  ],
  MEX: [
    { date: "2018-07-01", label: "Elección AMLO", kind: "election", citation_id: "mex-2018-amlo" },
    { date: "2024-06-02", label: "Elección Sheinbaum", kind: "election", citation_id: "mex-2024-sheinbaum" },
  ],
  COL: [
    { date: "2016-11-24", label: "Acuerdo de paz FARC", kind: "treaty", citation_id: "col-2016-paz" },
    { date: "2022-08-07", label: "Inicio Petro", kind: "election", citation_id: "col-2022-petro" },
  ],
  VEN: [
    { date: "2013-04-14", label: "Elección Maduro", kind: "election", citation_id: "ven-2013-maduro" },
    { date: "2017-07-30", label: "Asamblea Constituyente", kind: "crisis", citation_id: "ven-2017-anc" },
  ],
};

function eventsFor(iso3: string): TrendEvent[] {
  return COMMON_EVENTS[iso3] ?? [];
}

function citationId(source: string, indicator: string, iso3: string): string {
  return `${source}-${indicator.toLowerCase().replace(/[._]/g, "-")}-${iso3.toLowerCase()}`;
}

async function fetchOne(param: ParamSpec, country: { iso3: string }): Promise<TrendFile | null> {
  // WB first (highest coverage).
  if (param.wb_indicator) {
    const series = await fetchWorldBank(country.iso3, param.wb_indicator);
    if (series && series.length >= 3) {
      return {
        parameter: param.slug,
        iso3: country.iso3,
        primary_indicator: param.wb_indicator,
        unit: param.unit,
        good_direction: param.good_direction,
        source: "world-bank",
        citation_id: citationId("wb", param.wb_indicator, country.iso3),
        generated_at: new Date().toISOString(),
        series,
        events: eventsFor(country.iso3),
      };
    }
  }
  // V-Dem fallback for governance-typed params.
  if (param.vdem_var) {
    const series = await fetchVDem(country.iso3, param.vdem_var);
    if (series && series.length >= 3) {
      return {
        parameter: param.slug,
        iso3: country.iso3,
        primary_indicator: param.vdem_var,
        unit: param.unit,
        good_direction: param.good_direction,
        source: "v-dem",
        citation_id: citationId("vdem", param.vdem_var, country.iso3),
        generated_at: new Date().toISOString(),
        series,
        events: eventsFor(country.iso3),
      };
    }
  }
  return null;
}

async function ensureDir(p: string) {
  await fs.mkdir(p, { recursive: true });
}

async function main() {
  const args = new Map<string, string>();
  for (const a of process.argv.slice(2)) {
    const m = a.match(/^--([^=]+)=(.*)$/);
    if (m) args.set(m[1], m[2]);
  }
  const paramFilter = (args.get("params") ?? "").split(",").filter(Boolean);
  const isoFilter = (args.get("isos") ?? "").split(",").filter(Boolean);
  const params = paramFilter.length ? PARAMS.filter((p) => paramFilter.includes(p.slug)) : PARAMS;
  const countries = isoFilter.length ? COUNTRIES.filter((c) => isoFilter.includes(c.iso3)) : COUNTRIES;

  await ensureDir(OUT_DIR);

  let wrote = 0;
  for (const param of params) {
    for (const country of countries) {
      const file = await fetchOne(param, country);
      if (!file) {
        gaps.push({
          param: param.slug,
          iso3: country.iso3,
          reason: `No series from ${param.source_hint} for ${param.wb_indicator ?? param.vdem_var ?? "?"}`,
        });
        continue;
      }
      const outPath = path.join(OUT_DIR, `${param.slug}__${country.iso3}.json`);
      await fs.writeFile(outPath, JSON.stringify(file, null, 2), "utf8");
      wrote++;
      console.log(`✓ ${param.slug}__${country.iso3}.json (${file.series.length} pts, ${file.source})`);
    }
  }

  // Write README provenance once.
  const readmePath = path.join(OUT_DIR, "README.md");
  const readme = `# public/data/trends — historical series

One file per (parameter, ISO3) tuple. Used by:
- \`src/components/blocks/TrendsBlock.tsx\` — full-history line + range selector
- \`src/routes/comparar.tsx\` — side-by-side multi-country trends

## Sources (priority order)

1. **World Bank Open Data** (\`api.worldbank.org/v2\`) — primary for the 7 macro
   parameters with WB indicator codes baked into \`scripts/fetch-trends.ts\`.
2. **OECD .Stat** SDMX-JSON — used for OECD-LATAM (Chile, Colombia, Costa Rica,
   Mexico) when WB lacks a strong primary. *Currently unused; reserved.*
3. **V-Dem v15** long-run democracy series — for rule-of-law and democratic
   governance parameters. Sourced from a pre-bundled snapshot at
   \`scripts/data/vdem-v15-latam.json\`. Snapshot must be regenerated from
   the [V-Dem dataset](https://v-dem.net/data/) when v15 is updated.
4. **National statistics offices** — placeholder hooks, hand-curated only.

## Regeneration

\`\`\`bash
bun run scripts/fetch-trends.ts
bun run scripts/fetch-trends.ts --params=salud --isos=CHL,ARG  # subset
\`\`\`

## Gaps

Country/parameter tuples where no source returned ≥3 data points are logged
to \`state/NEEDS_DATA_D.md\` after each run.

## Cache hygiene

Files are overwritten on each run. Commit them — they're treated as static
inputs to the build (\`public/data/\` is served verbatim).
`;
  await fs.writeFile(readmePath, readme, "utf8");

  // Write NEEDS_DATA_D.md.
  await ensureDir(path.dirname(NEEDS_DATA_PATH));
  const gapsByParam = new Map<string, string[]>();
  for (const g of gaps) {
    const list = gapsByParam.get(g.param) ?? [];
    list.push(`${g.iso3} — ${g.reason}`);
    gapsByParam.set(g.param, list);
  }
  const lines = [
    `# Trends data gaps (stream D)`,
    ``,
    `Generated ${new Date().toISOString()} by \`scripts/fetch-trends.ts\`.`,
    `Total gaps: **${gaps.length}** of ${params.length * countries.length} target tuples.`,
    `Wrote **${wrote}** files into \`public/data/trends/\`.`,
    ``,
    `## Gaps by parameter`,
    ``,
  ];
  for (const param of params) {
    const g = gapsByParam.get(param.slug) ?? [];
    lines.push(`### ${param.slug}`);
    if (g.length === 0) lines.push(`*(no gaps — all ${countries.length} countries covered)*`);
    else for (const row of g) lines.push(`- ${row}`);
    lines.push(``);
  }
  lines.push(`## Sources still needed`);
  lines.push(``);
  lines.push(`- **V-Dem v15 snapshot**: place at \`scripts/data/vdem-v15-latam.json\`. Required for justicia-estado-derecho fallback when WB \`RL.EST\` is unavailable, and for gobernanza-democratica when \`VA.EST\` is unavailable.`);
  lines.push(`- **OECD .Stat SDMX-JSON hooks**: only wired as a hint today. Useful for high-frequency OECD-LATAM panels (CHL, COL, CRI, MEX).`);
  lines.push(`- **National statistics offices**: machine-readable trend endpoints for INEGI (MEX), DANE (COL), IBGE (BRA), INE (CHL).`);
  await fs.writeFile(NEEDS_DATA_PATH, lines.join("\n"), "utf8");

  console.log(`\nDone. Wrote ${wrote} / ${params.length * countries.length} trend files.`);
  console.log(`Gaps logged to ${path.relative(ROOT, NEEDS_DATA_PATH)} (${gaps.length} entries).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
