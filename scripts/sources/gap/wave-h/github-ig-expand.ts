/**
 * github-ig-expand.ts · GitHub Innovation Graph, the six datasets the core
 * `adapterGitHub` (scripts/sources/adapters.ts) does not ingest.
 *
 * Upstream: https://github.com/github/innovationgraph (CC0-1.0), quarterly
 * CSVs under data/. The core adapter already ships developers.csv and
 * git_pushes.csv (ids github_developers / github_git_pushes). This module adds:
 *
 *   organizations.csv          → github_organizations            (count)
 *   repositories.csv           → github_repositories             (count)
 *   economy_collaborators.csv  → github_collab_intra_latam_share (% of weight)
 *                              → github_collab_us_share          (% of weight)
 *   languages.csv              → github_python_pushers           (unique pushers)
 *   licenses.csv               → github_mit_license_pushers      (unique pushers)
 *
 * topics.csv is deliberately NOT shipped: GitHub suppresses any cell under 100
 * developers, so for 2026-Q1 only 9 LAC economies publish any topic and the AI
 * topics (machine-learning, llm) reach about 4. That is under the 8-country
 * floor for every single topic (checked 2026-09-30).
 *
 * Year convention (same as the core adapter): the value for a year is the
 * LATEST quarter published for that year, so the current year is a partial
 * (Q1 2026 at the time of writing). Collaboration shares always use numerator
 * and denominator from the same (year, quarter).
 *
 * Collaboration shares: denominator = total REPORTED outbound weight of the
 * economy in that quarter, excluding the "EU" aggregate destination (EU member
 * states are also reported individually, so keeping it would double count) and
 * any self-pair. Pairs under GitHub's 100-developer reporting threshold are not
 * published, so the share is "of reported collaboration weight", never of all;
 * a quarter with fewer than MIN_COLLAB_PAIRS reported destinations is a gap.
 *
 * Honesty: nothing imputed; a country with fewer than 2 years is dropped; an
 * indicator with fewer than 8 countries is skipped with a warning; fetch
 * failure returns [] for that dataset.
 */
import {
  fetchText,
  ISO2_TO_ISO3,
  ISO3_COUNTRIES,
  ISO3_TO_ISO2,
  parseCsv,
  toSeries,
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
} from "../../lib";

export const IG_RAW_BASE = "https://raw.githubusercontent.com/github/innovationgraph/main/data";
export const IG_SITE = "https://innovationgraph.github.com";
const PILLAR = "innovacion-soberania-tecnologica";
const MIN_COUNTRIES = 8;
/**
 * A collaboration share is only meaningful over enough reported partners. With
 * the 100-developer threshold, 2026-Q1 Suriname reports ONE pair (US, so 100%)
 * and Haiti one (NG, so 0% US). Below this many reported destinations the
 * country-year is a gap, never a share.
 */
export const MIN_COLLAB_PAIRS = 8;

const LAC = new Set<string>(ISO3_COUNTRIES);

/** Per-economy page on the Innovation Graph site (ISO2, same form as the GITHUB url_template). */
export function igEconomyUrl(iso3: string): string {
  const iso2 = ISO3_TO_ISO2[iso3];
  return iso2 ? `${IG_SITE}/economies/${iso2}` : `${IG_RAW_BASE}/developers.csv`;
}

type Row = Record<string, string>;
/** iso3 → year → { quarter, value } keeping the latest quarter per year. */
type QuarterMap = Map<string, Map<number, { q: number; v: number }>>;

function iso3Of(iso2: string | undefined): string | null {
  if (!iso2) return null;
  const iso3 = ISO2_TO_ISO3[iso2.toUpperCase()];
  return iso3 && LAC.has(iso3) ? iso3 : null;
}

function num(s: string | undefined): number | null {
  if (s == null || s.trim() === "") return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

/** Latest (year, quarter) → value per LAC economy for a single-value CSV. */
export function quarterValues(rows: Row[], valueField: string, isoField = "iso2_code"): QuarterMap {
  const out: QuarterMap = new Map();
  for (const r of rows) {
    const iso3 = iso3Of(r[isoField]);
    if (!iso3) continue;
    const year = parseInt(r.year, 10);
    const q = parseInt(r.quarter, 10);
    const v = num(r[valueField]);
    if (!Number.isFinite(year) || !Number.isFinite(q) || v == null) continue;
    const m = out.get(iso3) ?? new Map();
    const prev = m.get(year);
    if (!prev || q > prev.q) m.set(year, { q, v });
    out.set(iso3, m);
  }
  return out;
}

/** Collapse a QuarterMap into ascending series, dropping countries < minPoints. */
export function toByCountry(qm: QuarterMap, minPoints = 2): Map<string, SeriesPoint[]> {
  const byCountry = new Map<string, SeriesPoint[]>();
  for (const [iso3, m] of qm) {
    const series = toSeries([...m.entries()].map(([year, x]) => ({ year, value: x.v })));
    if (series.length >= minPoints) byCountry.set(iso3, series);
  }
  return byCountry;
}

/** Count series (organizations.csv, repositories.csv). */
export function countSeries(rows: Row[], valueField: string): Map<string, SeriesPoint[]> {
  return toByCountry(quarterValues(rows, valueField));
}

function round(v: number, dp = 2): number {
  const f = 10 ** dp;
  return Math.round(v * f) / f;
}

/**
 * Collaboration shares from economy_collaborators.csv. For each LAC source
 * economy and its latest quarter per year: total = sum of reported outbound
 * weight (destination != "EU", destination != source). Returns the % of that
 * total going to other Futuros LAC economies and to the US.
 */
export function collabShares(rows: Row[]): {
  intraLatam: Map<string, SeriesPoint[]>;
  us: Map<string, SeriesPoint[]>;
} {
  // iso3 → "year|quarter" → sums
  const acc = new Map<string, Map<string, { total: number; latam: number; us: number; pairs: number }>>();
  for (const r of rows) {
    const src = iso3Of(r.source);
    if (!src) continue;
    const dst = (r.destination ?? "").toUpperCase();
    if (!dst || dst === "EU" || dst === (r.source ?? "").toUpperCase()) continue;
    const w = num(r.weight);
    const year = parseInt(r.year, 10);
    const q = parseInt(r.quarter, 10);
    if (w == null || w < 0 || !Number.isFinite(year) || !Number.isFinite(q)) continue;
    const key = `${year}|${q}`;
    const m = acc.get(src) ?? new Map();
    const cell = m.get(key) ?? { total: 0, latam: 0, us: 0, pairs: 0 };
    cell.total += w;
    cell.pairs += 1;
    const dst3 = ISO2_TO_ISO3[dst];
    if (dst3 && LAC.has(dst3)) cell.latam += w;
    if (dst === "US") cell.us += w;
    m.set(key, cell);
    acc.set(src, m);
  }
  const latamQ: QuarterMap = new Map();
  const usQ: QuarterMap = new Map();
  for (const [iso3, m] of acc) {
    const lm = new Map<number, { q: number; v: number }>();
    const um = new Map<number, { q: number; v: number }>();
    // Latest quarter per year first; a thin latest quarter makes the YEAR a gap
    // (no fallback to an earlier quarter, so every point is the same vintage rule).
    const latestQ = new Map<number, number>();
    for (const key of m.keys()) {
      const [ys, qs] = key.split("|");
      const year = Number(ys);
      const q = Number(qs);
      if ((latestQ.get(year) ?? -1) < q) latestQ.set(year, q);
    }
    for (const [year, q] of latestQ) {
      const c = m.get(`${year}|${q}`)!;
      if (c.total <= 0 || c.pairs < MIN_COLLAB_PAIRS) continue;
      lm.set(year, { q, v: round((c.latam / c.total) * 100) });
      um.set(year, { q, v: round((c.us / c.total) * 100) });
    }
    latamQ.set(iso3, lm);
    usQ.set(iso3, um);
  }
  return { intraLatam: toByCountry(latamQ), us: toByCountry(usQ) };
}

/**
 * Unique pushers to repositories matching `match` (languages.csv, licenses.csv),
 * latest quarter per year. One row per (economy, category, quarter) upstream;
 * a suppressed (<100 pushers) cell simply has no row and stays a gap.
 *
 * Deliberately a COUNT, not a share: developers.csv is cumulative developer
 * ACCOUNTS (including inactive ones) as of quarter end, so dividing a
 * quarterly-active pusher count by it would mix a flow with a stock and trend
 * down mechanically as the account base grows.
 */
export function pusherCount(rows: Row[], match: (r: Row) => boolean): Map<string, SeriesPoint[]> {
  return toByCountry(quarterValues(rows.filter(match), "num_pushers"));
}

type SpecBase = Omit<IndicatorSpec, "pillars" | "source_key" | "source_name" | "source_url">;

function spec(s: SpecBase): IndicatorSpec {
  return {
    ...s,
    pillars: [PILLAR],
    source_key: "GITHUB",
    source_name: "GitHub Innovation Graph",
    source_url: igEconomyUrl,
  };
}

export const IG_SPECS = {
  organizations: spec({
    id: "github_organizations",
    label_es: "Organizaciones en GitHub",
    label_en: "Organizations on GitHub",
    unit: "organizaciones",
    good_direction: "up",
    citation_prefix: "github-orgs",
  }),
  repositories: spec({
    id: "github_repositories",
    label_es: "Repositorios en GitHub",
    label_en: "Repositories on GitHub",
    unit: "repositorios",
    good_direction: "up",
    citation_prefix: "github-repos",
  }),
  collabLatam: spec({
    id: "github_collab_intra_latam_share",
    label_es: "Colaboración intra-LATAM (% del peso de colaboración transfronteriza reportado en GitHub)",
    label_en: "Intra-LATAM collaboration (% of reported cross-border GitHub collaboration weight)",
    unit: "%",
    good_direction: "neutral",
    citation_prefix: "github-collab-latam",
  }),
  collabUs: spec({
    id: "github_collab_us_share",
    label_es: "Colaboración con EE.UU. (% del peso de colaboración transfronteriza reportado en GitHub)",
    label_en: "Collaboration with the US (% of reported cross-border GitHub collaboration weight)",
    unit: "%",
    good_direction: "neutral",
    citation_prefix: "github-collab-us",
  }),
  python: spec({
    id: "github_python_pushers",
    label_es: "Desarrolladores que hicieron push a repositorios Python en el trimestre (GitHub)",
    label_en: "Developers who pushed to Python repositories in the quarter (GitHub)",
    unit: "personas",
    good_direction: "up",
    citation_prefix: "github-lang-python",
  }),
  mit: spec({
    id: "github_mit_license_pushers",
    label_es: "Desarrolladores que hicieron push a repositorios con licencia abierta MIT en el trimestre (GitHub)",
    label_en: "Developers who pushed to MIT-licensed open-source repositories in the quarter (GitHub)",
    unit: "personas",
    good_direction: "up",
    citation_prefix: "github-lic-mit",
  }),
} satisfies Record<string, IndicatorSpec>;

async function rowsOf(file: string): Promise<Row[] | null> {
  const txt = await fetchText(`${IG_RAW_BASE}/${file}`, { retries: 2, timeoutMs: 60_000 });
  if (!txt) {
    console.warn(`[github-ig-expand] fetch failed: ${file}`);
    return null;
  }
  return parseCsv(txt) as Row[];
}

function push(out: IndicatorData[], s: IndicatorSpec, byCountry: Map<string, SeriesPoint[]>) {
  if (byCountry.size < MIN_COUNTRIES) {
    console.warn(`[github-ig-expand] ${s.id}: ${byCountry.size} countries < ${MIN_COUNTRIES}, skipped`);
    return;
  }
  out.push({ spec: s, byCountry });
}

export const adapterGitHubIgExpand: Adapter = {
  name: "GitHub Innovation Graph (expanded datasets)",
  run: async () => {
    const out: IndicatorData[] = [];
    const [orgs, repos, collab, langs, lics] = await Promise.all([
      rowsOf("organizations.csv"),
      rowsOf("repositories.csv"),
      rowsOf("economy_collaborators.csv"),
      rowsOf("languages.csv"),
      rowsOf("licenses.csv"),
    ]);
    if (orgs) push(out, IG_SPECS.organizations, countSeries(orgs, "organizations"));
    if (repos) push(out, IG_SPECS.repositories, countSeries(repos, "repositories"));
    if (collab) {
      const { intraLatam, us } = collabShares(collab);
      push(out, IG_SPECS.collabLatam, intraLatam);
      push(out, IG_SPECS.collabUs, us);
    }
    if (langs) push(out, IG_SPECS.python, pusherCount(langs, (r) => r.language === "Python"));
    if (lics) push(out, IG_SPECS.mit, pusherCount(lics, (r) => r.spdx_license === "MIT"));
    return out;
  },
};
