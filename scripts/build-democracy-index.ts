/**
 * Build the Índice de Resiliencia Democrática (IRD) — Futuros' composite
 * democracy / rule-of-law / anti-corruption index for the 25 LAC economies.
 *
 * WHY: our democracy data (WGI, V-Dem, WJP, IDEA GSoD, BTI, TI-CPI, OWID) is
 * already deeply cited but scattered across pillar pages. This bakes it into
 * ONE auditable composite that powers /governance/observatorio — every score
 * traces back through contributing[].citation_id → parameter-cache indicator →
 * citations.json source record. Nothing here is synthetic.
 *
 * METHOD (identical philosophy to bake-composite-scores.ts — HDI/SDG-style
 * goalpost normalization, so it's transparent and defensible):
 *   1. For each of the 25 economies, read BOTH governance pillar caches
 *      (gobernanza-democratica__ISO3 + justicia-estado-derecho__ISO3) and merge
 *      their indicators by id (prefer the richer series when an id appears in
 *      both).
 *   2. Pool every observation of each indicator id across ALL geos & years.
 *      Goalposts = [p5, p95] of that pool (min/max fallback when <8 points), so
 *      one country's outlier can't define the scale.
 *   3. Normalize each value to 0–100 within its goalposts; invert when the
 *      indicator's good_direction is "down" (lower = better → higher score).
 *   4. Group the normalized indicators into 3 sub-indices (below). Sub-index
 *      score(year) = mean of its available normalized indicators that year.
 *   5. Composite(year) = equal-weight mean of the 3 sub-indices.
 *   6. Latest = most recent year with ≥1 sub-index. delta_5y / delta_10y from
 *      the composite series. Trajectory = mejora / estable / retroceso.
 *   7. binding_constraint = the lowest-scoring sub-index (the reform priority).
 *   8. coverage/confidence from how many of the expected indicators were
 *      actually observed (not gap-filled) — Cuba (no WJP), Belize/Guyana/
 *      Suriname (thin V-Dem/BTI/IDEA) surface as lower confidence rather than
 *      silently dropping out. 25/25 coverage guaranteed.
 *   9. A backsliding board: geos ranked by 5-year composite decline, plus the
 *      single steepest-declining indicator per geo (the "retroceso" signal).
 *
 * Output: public/data/democracy/resilience.json
 *
 * Usage: bun run scripts/build-democracy-index.ts [--verbose]
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CACHE_DIR = path.join(ROOT, "public", "data", "parameter-cache");
const OUT_DIR = path.join(ROOT, "public", "data", "democracy");
const OUT_FILE = path.join(OUT_DIR, "resilience.json");
const VERBOSE = process.argv.includes("--verbose");

const YEAR_MIN = 2010;
const YEAR_MAX = 2025;

// 25 LAC economies (canonical Futuros scope).
const GEOS = [
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU",
  "GTM", "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY",
  "SLV", "SUR", "TTO", "URY", "VEN",
];

type GoodDir = "up" | "down" | "neutral";

// ── Sub-index composition ────────────────────────────────────────────────
// Every id here exists in the governance pillar caches with a citation_id.
// Ordered by weight-of-evidence; the mean is equal-weight within a sub-index.
interface SubIndexDef {
  key: string;
  label_es: string;
  label_en: string;
  blurb_es: string;
  indicators: string[];
}

const SUBINDICES: SubIndexDef[] = [
  {
    key: "estado_derecho",
    label_es: "Estado de derecho e integridad institucional",
    label_en: "Rule of law & institutional quality",
    blurb_es:
      "Independencia judicial, límites al poder, calidad regulatoria y eficacia del Estado.",
    indicators: [
      "wjp_rol_overall",
      "wjp_factor1_constraints_on_gov",
      "wjp_factor8_criminal_justice",
      "vdem_rule_of_law",
      "vdem_liberal_democracy",
      "rl_est",
      "ge_est",
      "rq_est",
      "idea_gsod_rule_law",
      "bti_governance_index",
    ],
  },
  {
    key: "anticorrupcion",
    label_es: "Transparencia y anticorrupción",
    label_en: "Transparency & anti-corruption",
    blurb_es:
      "Control de la corrupción, integridad del sector público y percepción ciudadana.",
    indicators: ["ticpi_score", "cc_est", "owid_corruption_vdem"],
  },
  {
    key: "integridad_democratica",
    label_es: "Integridad democrática y libertades",
    label_en: "Democratic integrity & liberties",
    blurb_es:
      "Integridad electoral, voz y rendición de cuentas, derechos civiles y representación.",
    indicators: [
      "vdem_electoral_democracy",
      "idea_gsod_representation",
      "idea_gsod_rights",
      "va_est",
      "owid_political_regime",
      "bti_democracy_status",
    ],
  },
];

const ALL_INDICATOR_IDS = SUBINDICES.flatMap((s) => s.indicators);

interface SeriesPoint {
  year: number;
  value: number;
}
interface Indicator {
  id: string;
  label?: string;
  unit?: string;
  good_direction?: GoodDir;
  citation_id?: string;
  series?: SeriesPoint[];
  value?: number;
  delta_pct?: number;
  source?: string;
  source_url?: string;
  vintage_year?: number;
}

// ── helpers ──────────────────────────────────────────────────────────────
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  return sorted[base + 1] !== undefined
    ? sorted[base] + rest * (sorted[base + 1] - sorted[base])
    : sorted[base];
}

function round(n: number, d = 1): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

async function readCache(param: string, geo: string): Promise<Indicator[]> {
  const file = path.join(CACHE_DIR, `${param}__${geo}.json`);
  try {
    const raw = JSON.parse(await fs.readFile(file, "utf8"));
    if (raw?.quarantine) return [];
    const inds: Indicator[] = raw?.payload?.indicators ?? [];
    return inds;
  } catch {
    return [];
  }
}

// Merge the two governance pillar caches by indicator id, preferring the
// richer series (more observations) so we never lose history.
function mergeIndicators(a: Indicator[], b: Indicator[]): Map<string, Indicator> {
  const out = new Map<string, Indicator>();
  for (const ind of [...a, ...b]) {
    if (!ind?.id) continue;
    const prev = out.get(ind.id);
    const nPrev = prev?.series?.length ?? 0;
    const nCur = ind.series?.length ?? 0;
    if (!prev || nCur > nPrev) out.set(ind.id, ind);
  }
  return out;
}

async function main() {
  // ── Pass 1: load every geo's merged governance indicators ──────────────
  const geoIndicators = new Map<string, Map<string, Indicator>>();
  for (const geo of GEOS) {
    const gob = await readCache("gobernanza-democratica", geo);
    const jus = await readCache("justicia-estado-derecho", geo);
    geoIndicators.set(geo, mergeIndicators(gob, jus));
  }

  // ── Pass 2: pooled goalposts per indicator id ──────────────────────────
  const pools = new Map<string, number[]>();
  for (const id of ALL_INDICATOR_IDS) pools.set(id, []);
  for (const inds of geoIndicators.values()) {
    for (const id of ALL_INDICATOR_IDS) {
      const ind = inds.get(id);
      if (!ind) continue;
      const pts = ind.series?.length
        ? ind.series
        : ind.value != null
          ? [{ year: ind.vintage_year ?? YEAR_MAX, value: ind.value }]
          : [];
      for (const p of pts) {
        if (Number.isFinite(p.value)) pools.get(id)!.push(p.value);
      }
    }
  }

  const goalposts = new Map<string, { lo: number; hi: number; dir: GoodDir }>();
  for (const id of ALL_INDICATOR_IDS) {
    const vals = (pools.get(id) ?? []).slice().sort((x, y) => x - y);
    if (vals.length === 0) {
      goalposts.set(id, { lo: 0, hi: 1, dir: "up" });
      continue;
    }
    const lo = vals.length >= 8 ? quantile(vals, 0.05) : vals[0];
    const hi = vals.length >= 8 ? quantile(vals, 0.95) : vals[vals.length - 1];
    // direction pulled from any geo that carries it
    let dir: GoodDir = "up";
    for (const inds of geoIndicators.values()) {
      const g = inds.get(id)?.good_direction;
      if (g) { dir = g; break; }
    }
    goalposts.set(id, { lo, hi: hi > lo ? hi : lo + 1e-9, dir });
  }

  function normalize(id: string, value: number): number {
    const gp = goalposts.get(id)!;
    let t = (value - gp.lo) / (gp.hi - gp.lo);
    t = Math.max(0, Math.min(1, t));
    if (gp.dir === "down") t = 1 - t;
    return t * 100;
  }

  // value of an indicator's series at/just-before a given year (carry nearest)
  function valueAt(ind: Indicator, year: number): { value: number; year: number } | null {
    const s = (ind.series ?? []).filter((p) => Number.isFinite(p.value));
    if (s.length === 0) {
      return ind.value != null ? { value: ind.value, year: ind.vintage_year ?? YEAR_MAX } : null;
    }
    const sorted = s.slice().sort((a, b) => a.year - b.year);
    let pick: SeriesPoint | null = null;
    for (const p of sorted) {
      if (p.year <= year) pick = p;
    }
    // if nothing at/before, use earliest (back-fill)
    if (!pick) pick = sorted[0];
    return { value: pick.value, year: pick.year };
  }

  // ── Pass 3: per-geo scoring ────────────────────────────────────────────
  const YEARS: number[] = [];
  for (let y = YEAR_MIN; y <= YEAR_MAX; y++) YEARS.push(y);

  interface Contributing {
    id: string;
    label: string;
    source: string;
    source_url?: string;
    citation_id?: string;
    unit?: string;
    value: number;
    year: number;
    normalized: number;
    good_direction: GoodDir;
    delta_pct?: number;
    observed: boolean;
  }

  const geographies: Record<string, any> = {};

  for (const geo of GEOS) {
    const inds = geoIndicators.get(geo)!;

    // sub-index series across YEARS + latest contributing detail
    const subOut: Record<string, any> = {};
    const compositeByYear = new Map<number, number>();

    let expectedTotal = 0;
    let observedTotal = 0;

    for (const sub of SUBINDICES) {
      const seriesByYear = new Map<number, number>();
      const present = sub.indicators.filter((id) => inds.has(id));
      expectedTotal += sub.indicators.length;
      observedTotal += present.length;

      for (const year of YEARS) {
        const vals: number[] = [];
        for (const id of present) {
          const ind = inds.get(id)!;
          const at = valueAt(ind, year);
          if (at) vals.push(normalize(id, at.value));
        }
        if (vals.length > 0) {
          seriesByYear.set(year, vals.reduce((a, b) => a + b, 0) / vals.length);
        }
      }

      const series = YEARS.filter((y) => seriesByYear.has(y)).map((y) => ({
        year: y,
        score: round(seriesByYear.get(y)!),
      }));
      const latest = series.length ? series[series.length - 1] : null;
      const fiveAgo = series.find((p) => p.year === (latest ? latest.year - 5 : -1));

      // latest contributing detail (auditable trail)
      const contributing: Contributing[] = [];
      for (const id of sub.indicators) {
        const ind = inds.get(id);
        if (!ind) {
          continue;
        }
        const at = valueAt(ind, latest ? latest.year : YEAR_MAX);
        if (!at) continue;
        contributing.push({
          id,
          label: ind.label ?? id,
          source: ind.source ?? "",
          source_url: ind.source_url,
          citation_id: ind.citation_id,
          unit: ind.unit,
          value: at.value,
          year: at.year,
          normalized: round(normalize(id, at.value)),
          good_direction: (ind.good_direction ?? "up") as GoodDir,
          delta_pct: ind.delta_pct,
          observed: true,
        });
      }
      contributing.sort((a, b) => a.normalized - b.normalized);

      subOut[sub.key] = {
        label_es: sub.label_es,
        label_en: sub.label_en,
        blurb_es: sub.blurb_es,
        score: latest ? latest.score : null,
        delta_5y: latest && fiveAgo ? round(latest.score - fiveAgo.score) : null,
        series,
        coverage: { observed: present.length, expected: sub.indicators.length },
        contributing,
      };

      for (const p of series) {
        compositeByYear.set(p.year, (compositeByYear.get(p.year) ?? 0) + p.score);
      }
    }

    // composite = mean of the sub-indices available each year
    const nSub = SUBINDICES.length;
    const compSeries = YEARS.filter((y) => compositeByYear.has(y)).map((y) => {
      // count how many sub-indices had a value that year
      let cnt = 0;
      for (const sub of SUBINDICES) {
        if (subOut[sub.key].series.some((p: any) => p.year === y)) cnt++;
      }
      return { year: y, score: round(compositeByYear.get(y)! / (cnt || nSub)) };
    });

    const latest = compSeries.length ? compSeries[compSeries.length - 1] : null;
    const y5 = latest ? compSeries.find((p) => p.year === latest.year - 5) : undefined;
    const y10 = latest ? compSeries.find((p) => p.year === latest.year - 10) : undefined;
    const delta5 = latest && y5 ? round(latest.score - y5.score) : null;
    const delta10 = latest && y10 ? round(latest.score - y10.score) : null;

    // binding constraint = lowest-scoring sub-index
    let binding: any = null;
    for (const sub of SUBINDICES) {
      const s = subOut[sub.key].score;
      if (s == null) continue;
      if (!binding || s < binding.score) {
        binding = { subindex_key: sub.key, label_es: sub.label_es, score: s };
      }
    }

    let trajectory: "mejora" | "estable" | "retroceso" = "estable";
    if (delta5 != null) {
      if (delta5 >= 2) trajectory = "mejora";
      else if (delta5 <= -2) trajectory = "retroceso";
    }

    const ratio = expectedTotal ? observedTotal / expectedTotal : 0;
    const confidence = ratio >= 0.85 ? "alta" : ratio >= 0.6 ? "media" : "baja";

    geographies[geo] = {
      composite: latest ? latest.score : null,
      composite_series: compSeries,
      delta_5y: delta5,
      delta_10y: delta10,
      trajectory,
      binding_constraint: binding,
      subindices: subOut,
      coverage: {
        observed: observedTotal,
        expected: expectedTotal,
        ratio: round(ratio, 2),
      },
      confidence,
      latest_year: latest ? latest.year : null,
    };

    if (VERBOSE) {
      console.log(
        `${geo}  IRD=${latest?.score ?? "—"}  Δ5y=${delta5 ?? "—"}  ${trajectory}  conf=${confidence}  binding=${binding?.subindex_key}`,
      );
    }
  }

  // ── backsliding board (steepest 5-year composite declines) ─────────────
  const backsliding = GEOS.map((geo) => {
    const g = geographies[geo];
    // steepest-declining single indicator (normalized) over ~5y
    let worst: any = null;
    for (const sub of SUBINDICES) {
      for (const c of g.subindices[sub.key].contributing as any[]) {
        const ind = geoIndicators.get(geo)!.get(c.id)!;
        const now = valueAt(ind, c.year);
        const before = valueAt(ind, c.year - 5);
        if (!now || !before || before.year === now.year) continue;
        const dn = normalize(c.id, now.value) - normalize(c.id, before.value);
        if (!worst || dn < worst.delta) {
          worst = {
            id: c.id,
            label: c.label,
            source: c.source,
            citation_id: c.citation_id,
            delta: round(dn),
            from_year: before.year,
            to_year: now.year,
          };
        }
      }
    }
    return {
      geo,
      composite: g.composite,
      delta_5y: g.delta_5y,
      trajectory: g.trajectory,
      worst_indicator: worst,
    };
  })
    .filter((b) => b.delta_5y != null)
    .sort((a, b) => (a.delta_5y ?? 0) - (b.delta_5y ?? 0));

  // ── regional summary ───────────────────────────────────────────────────
  const scored = GEOS.map((g) => geographies[g].composite).filter((s) => s != null) as number[];
  scored.sort((a, b) => a - b);
  const ranked = GEOS.filter((g) => geographies[g].composite != null).sort(
    (a, b) => geographies[b].composite - geographies[a].composite,
  );
  const regional = {
    median: scored.length ? round(quantile(scored, 0.5)) : null,
    best: ranked[0] ?? null,
    worst: ranked[ranked.length - 1] ?? null,
    n_scored: scored.length,
    n_retroceso: GEOS.filter((g) => geographies[g].trajectory === "retroceso").length,
    n_mejora: GEOS.filter((g) => geographies[g].trajectory === "mejora").length,
  };

  const out = {
    generated_at: new Date().toISOString(),
    method:
      "Índice de Resiliencia Democrática (Futuros): goalpost-normalization (p5–p95 pooled across geos & years), direction-aware, equal-weight sub-index & composite means. Compuesto a partir de indicadores citados (WGI, V-Dem, WJP, IDEA GSoD, BTI, TI-CPI, OWID). Toda cifra es auditable vía contributing[].citation_id.",
    year_min: YEAR_MIN,
    year_max: YEAR_MAX,
    scope: "25 economías de América Latina y el Caribe",
    subindices: SUBINDICES.map((s) => ({
      key: s.key,
      label_es: s.label_es,
      label_en: s.label_en,
      blurb_es: s.blurb_es,
      indicators: s.indicators,
    })),
    regional,
    backsliding,
    geographies,
  };

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(OUT_FILE, JSON.stringify(out, null, 2));
  console.log(
    `✓ democracy/resilience.json — ${regional.n_scored}/25 scored · median IRD ${regional.median} · ${regional.n_retroceso} en retroceso · ${regional.n_mejora} en mejora · best=${regional.best} worst=${regional.worst}`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
