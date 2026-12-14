/**
 * bake-triangulation.ts — cross-source agreement & disagreement detection.
 *
 * A serious data platform shouldn't hide that sources disagree — it should
 * surface it. Where >=2 independent sources measure the SAME metric for the SAME
 * country (e.g. maternal mortality from CEPAL vs OWID, life expectancy from WB
 * vs OWID), this compares their values and flags the spread.
 *
 * SAME-YEAR RULE (2026-07-23). Comparing each source's LATEST value regardless
 * of year measured vintage gaps, not disagreement: 39 of 48 records then
 * classified "discrepancia" compared values from different years. Flagship case:
 * El Salvador homicides, WB 7.9 (2022) vs UNSDG 3.3 (2024) — the same UNODC
 * series, 82% "apart", when the sources agree and the rate simply fell. So every
 * comparison is now aligned on the LATEST YEAR BOTH SOURCES ACTUALLY REPORT
 * (each indicator ships its own year-by-year series), and only that same-year
 * spread can be called a discrepancy:
 *
 *   concuerdan          — same-year values within 2%  (agreement boosts confidence)
 *   discrepancia-menor  — same-year 2-10% apart       (method differences)
 *   discrepancia        — same-year >10% apart        (materially different — investigate)
 *   brecha-de-vintage   — the sources share NO year, so no comparison is possible;
 *                         the spread between their latest values measures elapsed
 *                         time, not disagreement, and is reported as such
 *
 * `vintage_gap: true` additionally marks records whose LATEST values look >10%
 * apart while their same-year values do not — the exact class of row that used
 * to be published as a discrepancy.
 *
 * Reads the already-cited indicators in public/data/parameter-cache/*.json
 * (no new fetching, no new sources). Groups by (country x normalised metric
 * label) — NOT by unit, because sources write the same unit differently
 * ("/100k" vs "/100k nac."). A scale-comparability gate (max/min <= 3) filters
 * genuine unit/metric mismatches so only like-for-like comparisons are ranked.
 * Every value keeps its original citation_id so the SourceTrace deep-link still
 * resolves. Output: public/data/triangulation/_index.json
 *
 * Usage: bun run scripts/bake-triangulation.ts
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PC_DIR = path.join(ROOT, "public", "data", "parameter-cache");
const OUT_DIR = path.join(ROOT, "public", "data", "triangulation");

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
function sourcePrefix(cid: string): string {
  return (cid || "").split("-")[0].toLowerCase() || "?";
}
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Curated concept map: different sources label the SAME metric differently
 * ("Mortalidad materna" vs "Razón de mortalidad materna"), which would hide the
 * cross-source comparison behind a label mismatch. Each entry unifies verified
 * synonym labels under one canonical concept + display label. CONSERVATIVE by
 * design — only label pairs confirmed to be the same metric are listed; the
 * scale-comparability gate (max/min <= 3) is a second guard against false
 * merges. Discovered from a label-overlap scan across all 25 countries.
 */
const CONCEPT_MAP: Record<string, { concept: string; label: string }> = {
  "gasto en salud del pib": { concept: "health_exp_gdp", label: "Gasto en salud (% PIB)" },
  "gasto en salud pib": { concept: "health_exp_gdp", label: "Gasto en salud (% PIB)" },
  "gasto en educacion pib": { concept: "edu_exp_gdp", label: "Gasto en educación (% PIB)" },
  "gasto publico en educacion pib unesco": { concept: "edu_exp_gdp", label: "Gasto en educación (% PIB)" },
  "personas que usan internet": { concept: "internet_users", label: "Usuarios de internet (%)" },
  "usuarios de internet": { concept: "internet_users", label: "Usuarios de internet (%)" },
  "emisiones co per capita": { concept: "co2_per_capita", label: "Emisiones CO₂ per cápita" },
  "emisiones de co per capita": { concept: "co2_per_capita", label: "Emisiones CO₂ per cápita" },
  "mujeres en el parlamento nacional": { concept: "women_parliament", label: "Mujeres en el parlamento (%)" },
  "mujeres en parlamento": { concept: "women_parliament", label: "Mujeres en el parlamento (%)" },
  "desempleo total": { concept: "unemployment", label: "Desempleo (%)" },
  "tasa de desempleo 15": { concept: "unemployment", label: "Desempleo (%)" },
  "homicidios intencionales unodc": { concept: "homicide_rate", label: "Homicidios (/100k)" },
  "tasa de homicidios": { concept: "homicide_rate", label: "Homicidios (/100k)" },
  "mortalidad materna": { concept: "maternal_mortality", label: "Mortalidad materna (/100k)" },
  "razon de mortalidad materna": { concept: "maternal_mortality", label: "Mortalidad materna (/100k)" },
  // Wave F — NSO vs CEPALSTAT (and UIS vs CEPAL) same-metric pairs only.
  // Conservative: national-line poverty is NOT merged with CEPAL's own
  // poverty line; those denominators differ.
  "tasa bruta de matricula en educacion terciaria": { concept: "tertiary_ger", label: "Matrícula terciaria bruta (%)" },
  "tasa bruta de matricula en educacion terciaria unesco uis": { concept: "tertiary_ger", label: "Matrícula terciaria bruta (%)" },
  "gasto en investigacion y desarrollo pib": { concept: "rd_exp_gdp", label: "Gasto en I+D (% PIB)" },
  "crecimiento pib anual": { concept: "gdp_growth", label: "Crecimiento del PIB (%)" },
  "crecimiento del pib real var": { concept: "gdp_growth", label: "Crecimiento del PIB (%)" },
  "crecimiento del pib real": { concept: "gdp_growth", label: "Crecimiento del PIB (%)" },
  "coeficiente de gini": { concept: "gini", label: "Coeficiente de Gini" },
  "coeficiente de gini ingreso": { concept: "gini", label: "Coeficiente de Gini" },
  "tasa de desocupacion": { concept: "unemployment", label: "Desempleo (%)" },
  "tasa de desempleo abierto nacional": { concept: "unemployment", label: "Desempleo (%)" },
  "inflacion interanual ipc diciembre": { concept: "cpi_dec", label: "Inflación interanual (IPC, diciembre)" },
};

interface IndRef {
  source: string;
  /** The source's own headline (latest) value. */
  value: number;
  unit: string;
  citation_id: string;
  vintage_year: number | null;
  /** year → value, from the indicator's own published series. Used to align
   *  sources on a year they BOTH report before any spread is computed. */
  series: Map<number, number>;
}

async function main() {
  let files: string[] = [];
  try { files = (await fs.readdir(PC_DIR)).filter((f) => f.endsWith(".json")); }
  catch { console.error("no parameter-cache dir"); process.exit(1); }

  const groups = new Map<string, {
    iso: string; parameter: string; label: string; bySource: Map<string, IndRef>;
  }>();

  for (const f of files) {
    let d: any;
    try { d = JSON.parse(await fs.readFile(path.join(PC_DIR, f), "utf8")); } catch { continue; }
    const p = d.payload ?? {};
    const iso = p.geography_id || d.geography_iso;
    if (!iso || typeof iso !== "string" || iso.length !== 3) continue; // country-level only
    const param = p.parameter || d.parameter_slug || "";
    for (const ind of p.indicators ?? []) {
      const v = Number(ind.value);
      if (!Number.isFinite(v)) continue;
      const label = String(ind.label || "");
      const unit = String(ind.unit || "");
      const nlab = norm(label);
      if (!nlab) continue;
      const src = sourcePrefix(ind.citation_id);
      if (src === "?") continue;
      // Unify verified synonym labels under one canonical concept so the same
      // metric reported by different sources is compared, not split by wording.
      const mapped = CONCEPT_MAP[nlab];
      const conceptKey = mapped?.concept ?? nlab;
      const displayLabel = mapped?.label ?? label;
      const key = [iso, conceptKey].join("|");
      let g = groups.get(key);
      if (!g) { g = { iso, parameter: param, label: displayLabel, bySource: new Map() }; groups.set(key, g); }
      const prev = g.bySource.get(src);
      const vy = Number(ind.vintage_year) || null;
      if (!prev || (vy && (!prev.vintage_year || vy > prev.vintage_year))) {
        // The indicator's own series is what makes a same-year comparison
        // possible. The headline value is folded in at its vintage year so a
        // series-less indicator still contributes exactly one dated point.
        const series = new Map<number, number>();
        for (const pt of ind.series ?? []) {
          const y = Number(pt?.year), pv = Number(pt?.value);
          if (Number.isFinite(y) && Number.isFinite(pv)) series.set(y, pv);
        }
        if (vy && !series.has(vy)) series.set(vy, v);
        g.bySource.set(src, { source: src, value: v, unit, citation_id: String(ind.citation_id || ""), vintage_year: vy, series });
      }
    }
  }

  /** (max-min)/|mean| in %, or null when the set is not scale-comparable. */
  function spread(vals: number[]): { pct: number; mean: number } | null {
    const min = Math.min(...vals), max = Math.max(...vals);
    // scale-comparability gate: values >3x apart are almost certainly a unit or
    // metric mismatch (e.g. % vs per-1000), not a real disagreement.
    if (!(min > 0) || max / min > 3) return null;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    return { pct: r2(((max - min) / (Math.abs(mean) || 1)) * 100), mean };
  }

  const records: any[] = [];
  let excludedScale = 0;
  for (const g of groups.values()) {
    if (g.bySource.size < 2) continue; // need >=2 distinct sources
    const refs = [...g.bySource.values()];

    // ── align on the LATEST year at least two of these sources report ──
    const yearCount = new Map<number, number>();
    for (const r of refs) for (const y of r.series.keys()) yearCount.set(y, (yearCount.get(y) ?? 0) + 1);
    const shared = [...yearCount.entries()].filter(([, n]) => n >= 2).map(([y]) => y);
    const comparisonYear = shared.length ? Math.max(...shared) : null;

    const aligned = comparisonYear == null
      ? []
      : refs.filter((r) => r.series.has(comparisonYear));

    // Spread between the sources' own latest values — the number the old bake
    // published. Kept so a vintage gap is visible instead of being erased.
    const latestSp = spread(refs.map((r) => r.value));
    const latestYears = refs.map((r) => r.vintage_year).filter((y): y is number => !!y);
    const vintageSpanYears = latestYears.length >= 2 ? Math.max(...latestYears) - Math.min(...latestYears) : 0;

    let classification: string;
    let spreadPct: number | null;
    let mean: number;
    let compared: IndRef[];

    if (comparisonYear != null && aligned.length >= 2) {
      const sp = spread(aligned.map((r) => r.series.get(comparisonYear)!));
      if (!sp) { excludedScale++; continue; }
      spreadPct = sp.pct;
      mean = sp.mean;
      compared = aligned;
      classification = sp.pct < 2 ? "concuerdan" : sp.pct <= 10 ? "discrepancia-menor" : "discrepancia";
    } else {
      // No year in common: the sources cannot be said to disagree at all.
      if (!latestSp) { excludedScale++; continue; }
      spreadPct = null;
      mean = latestSp.mean;
      compared = refs;
      classification = "brecha-de-vintage";
    }

    const units = new Set(refs.map((r) => norm(r.unit)));
    records.push({
      geography_iso: g.iso,
      country_name: COUNTRY_ES[g.iso] ?? g.iso,
      parameter: g.parameter,
      metric_label: g.label,
      n_sources: compared.length,
      /** Year every compared value is read at. null ⇒ no shared year exists. */
      comparison_year: comparisonYear,
      /** Same-year spread. THIS is the disagreement measure. null when unaligned. */
      spread_pct: spreadPct,
      /** Spread between each source's own latest value, whatever its year. */
      latest_spread_pct: latestSp ? latestSp.pct : null,
      /** Years between the oldest and newest of those latest values. */
      vintage_span_years: vintageSpanYears,
      /** true ⇒ the latest values look >10% apart but the same-year values do
       *  not: the gap is elapsed time, not source disagreement. */
      vintage_gap: !!latestSp && latestSp.pct > 10 && spreadPct != null && spreadPct <= 10,
      classification,
      mean: r2(mean),
      unit_mismatch: units.size > 1,
      sources: compared
        .map((r) => ({
          source: r.source.toUpperCase(),
          // value AT comparison_year (so the row is like-for-like); when no
          // shared year exists this is the source's own latest value.
          value: r2(comparisonYear != null ? r.series.get(comparisonYear)! : r.value),
          unit: r.unit,
          citation_id: r.citation_id,
          vintage_year: comparisonYear ?? r.vintage_year,
          latest_value: r2(r.value),
          latest_year: r.vintage_year,
        }))
        .sort((a, b) => b.value - a.value),
    });
  }
  // Comparable rows first (largest genuine disagreement on top), then the rows
  // that have no shared year at all.
  records.sort((a, b) =>
    (a.spread_pct == null ? 1 : 0) - (b.spread_pct == null ? 1 : 0) ||
    (b.spread_pct ?? b.latest_spread_pct ?? 0) - (a.spread_pct ?? a.latest_spread_pct ?? 0));

  const counts = {
    total: records.length,
    discrepancia: records.filter((r) => r.classification === "discrepancia").length,
    menor: records.filter((r) => r.classification === "discrepancia-menor").length,
    concuerdan: records.filter((r) => r.classification === "concuerdan").length,
    /** No year in common — not comparable, so never counted as disagreement. */
    brecha_vintage: records.filter((r) => r.classification === "brecha-de-vintage").length,
    /** Comparable rows whose apparent gap is vintage, not disagreement. */
    vintage_gap_flagged: records.filter((r) => r.vintage_gap).length,
    excluded_scale: excludedScale,
  };

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(path.join(OUT_DIR, "_index.json"), JSON.stringify({
    generated_at: new Date().toISOString(),
    method: "same-year-alignment-v2",
    description_es: "Métricas medidas por >=2 fuentes independientes para el mismo país. Cada comparación se hace en el último año que ambas fuentes publican de verdad (spread = (máx-mín)/media de ese año); comparar el último dato de cada fuente sin alinear el año mide el paso del tiempo, no el desacuerdo. Las filas sin ningún año en común quedan como 'brecha de vintage' y nunca cuentan como discrepancia. Se excluyen pares con escalas >3x (probable diferencia de unidad).",
    description_en: "Metrics measured by >=2 independent sources for the same country. Every comparison is made in the latest year both sources actually publish (spread = (max-min)/mean for that year); comparing each source's latest value without aligning the year measures elapsed time, not disagreement. Rows with no year in common are labelled a vintage gap and never counted as a discrepancy. Pairs more than 3x apart in scale are excluded (likely unit mismatch).",
    description_pt: "Métricas medidas por >=2 fontes independentes para o mesmo país. Cada comparação é feita no último ano que ambas as fontes realmente publicam (spread = (máx-mín)/média desse ano); comparar o último dado de cada fonte sem alinhar o ano mede a passagem do tempo, não a discordância. As linhas sem nenhum ano em comum ficam como 'lacuna de vintage' e nunca contam como discrepância. Excluem-se pares com escalas >3x (provável diferença de unidade).",
    counts,
    records,
  }, null, 2) + "\n");

  console.log(`[triangulation] ${counts.total} comparable multi-source metrics: ${counts.discrepancia} discrepancia (>10% same-year), ${counts.menor} menor (2-10%), ${counts.concuerdan} concuerdan (<2%), ${counts.brecha_vintage} vintage-gap (no shared year); ${counts.vintage_gap_flagged} rows whose LATEST values look >10% apart but agree same-year; ${excludedScale} excluded (scale >3x)`);
  console.log("[triangulation] top same-year disagreements:");
  for (const r of records.filter((x) => x.spread_pct != null).slice(0, 8)) {
    console.log(`  ${r.geography_iso} ${r.metric_label.slice(0, 30).padEnd(30)} @${r.comparison_year} ${r.spread_pct}%  ${r.sources.map((s: any) => `${s.source}=${s.value}`).join(" vs ")}`);
  }
}

main().catch((e) => { console.error("[triangulation] fatal:", e); process.exit(1); });
