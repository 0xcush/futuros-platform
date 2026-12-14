/**
 * bake-markets-index.ts — the data spine for /mercados (Business Intelligence
 * investment screener).
 *
 * Futuros already bakes ~30–48 cited indicators per (pillar, country) cell. This
 * script does NOT fetch anything new: it CURATES the subset that investment &
 * business decision leaders actually screen on (growth, macro stability, the
 * external sector, the labor market, the institutional climate, infrastructure,
 * innovation) into ONE compact, cross-country-comparable index that a single
 * screener UI can load and rank/filter/normalize entirely client-side.
 *
 * Output: public/data/markets/screener-index.json
 *   { generated_at, categories[], indicators[], countries[], data{iso:{id:{v,y,c,s}}} }
 *   where each cell carries the latest value `v`, its year `y`, the citation id
 *   `c` (resolves through citations.json → the existing SourceTrace drawer), and
 *   a trimmed series `s` ([year,value][]) powering sparklines, the COMP-style
 *   index-to-100 trajectory, and the honest "as of year ≤ Y" selector (so an IMF
 *   WEO projection year is never silently shown as the current value).
 *
 * Every value is the exact figure the parameter-cache renders — no recompute, no
 * synthesis. An indicator with < MIN_COVERAGE countries is dropped (a column
 * must be comparable to belong in a screener).
 *
 * Run: bun run scripts/bake-markets-index.ts
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PCACHE = path.join(ROOT, "public", "data", "parameter-cache");
const OUT_DIR = path.join(ROOT, "public", "data", "markets");
const OUT = path.join(OUT_DIR, "screener-index.json");

const MIN_COVERAGE = 15; // a column must cover ≥15 of 25 countries to be comparable
const SERIES_YEARS = 16; // trim each series to the last N points

type Lang = "es" | "en" | "pt";
type Dir = "up" | "down" | "neutral";

interface Cat {
  key: string;
  label: Record<Lang, string>;
}

const CATEGORIES: Cat[] = [
  { key: "growth", label: { es: "Crecimiento y tamaño", en: "Growth & size", pt: "Crescimento e tamanho" } },
  { key: "macro", label: { es: "Estabilidad macro", en: "Macro stability", pt: "Estabilidade macro" } },
  { key: "external", label: { es: "Sector externo e inversión", en: "External sector & investment", pt: "Setor externo e investimento" } },
  { key: "labor", label: { es: "Mercado laboral", en: "Labor market", pt: "Mercado de trabalho" } },
  { key: "institutions", label: { es: "Clima institucional", en: "Institutional climate", pt: "Clima institucional" } },
  { key: "infra", label: { es: "Infraestructura y digital", en: "Infrastructure & digital", pt: "Infraestrutura e digital" } },
  { key: "innovation", label: { es: "Innovación", en: "Innovation", pt: "Inovação" } },
];

interface Spec {
  id: string;
  cat: string;
  dec: number;
  head?: boolean; // shown by default in the table
  label: Record<Lang, string>; // concise column header
}

// Curated investment panel. ids are the stable parameter-cache indicator ids
// (verified high-coverage). Trilingual short labels are authored here because
// the cell payloads only carry the Spanish `label`.
const PANEL: Spec[] = [
  // ── Growth & size ──
  { id: "imf_gdp_growth", cat: "growth", dec: 1, head: true, label: { es: "Crecimiento PIB", en: "GDP growth", pt: "Crescimento PIB" } },
  { id: "ny_gdp_pcap_cd", cat: "growth", dec: 0, head: true, label: { es: "PIB per cápita", en: "GDP per capita", pt: "PIB per capita" } },
  { id: "imf_weo_total_investment", cat: "growth", dec: 1, label: { es: "Inversión total", en: "Total investment", pt: "Investimento total" } },
  // ── Macro stability ──
  { id: "imf_weo_inflation", cat: "macro", dec: 1, head: true, label: { es: "Inflación", en: "Inflation", pt: "Inflação" } },
  { id: "imf_weo_govt_debt", cat: "macro", dec: 1, head: true, label: { es: "Deuda pública", en: "Public debt", pt: "Dívida pública" } },
  { id: "imf_weo_fiscal_balance", cat: "macro", dec: 1, head: true, label: { es: "Resultado fiscal", en: "Fiscal balance", pt: "Resultado fiscal" } },
  { id: "imf_current_account", cat: "macro", dec: 1, label: { es: "Cuenta corriente", en: "Current account", pt: "Conta corrente" } },
  { id: "cepal_deuda_externa", cat: "macro", dec: 1, label: { es: "Deuda externa", en: "External debt", pt: "Dívida externa" } },
  // ── External sector & investment ──
  { id: "unctad_fdi_inward_stock", cat: "external", dec: 1, head: true, label: { es: "Stock IED", en: "FDI stock", pt: "Estoque IED" } },
  { id: "owid_tax_revenue", cat: "external", dec: 1, label: { es: "Ingresos tributarios", en: "Tax revenue", pt: "Receita tributária" } },
  { id: "unctad_container_port_teu", cat: "external", dec: 0, label: { es: "Tráfico portuario", en: "Port traffic", pt: "Tráfego portuário" } },
  // ── Labor market ──
  { id: "sl_uem_totl_zs", cat: "labor", dec: 1, head: true, label: { es: "Desempleo", en: "Unemployment", pt: "Desemprego" } },
  { id: "ilo_labour_participation", cat: "labor", dec: 1, label: { es: "Participación laboral", en: "Labor participation", pt: "Participação laboral" } },
  { id: "ilo_informal_rate", cat: "labor", dec: 1, label: { es: "Empleo informal", en: "Informal employment", pt: "Emprego informal" } },
  { id: "unsdg_labour_productivity", cat: "labor", dec: 1, label: { es: "Productividad laboral", en: "Labor productivity", pt: "Produtividade laboral" } },
  { id: "si_pov_gini", cat: "labor", dec: 1, label: { es: "Gini (desigualdad)", en: "Gini (inequality)", pt: "Gini (desigualdade)" } },
  // ── Institutional climate ──
  { id: "rl_est", cat: "institutions", dec: 2, head: true, label: { es: "Estado de derecho", en: "Rule of law", pt: "Estado de direito" } },
  { id: "rq_est", cat: "institutions", dec: 2, label: { es: "Calidad regulatoria", en: "Regulatory quality", pt: "Qualidade regulatória" } },
  { id: "ge_est", cat: "institutions", dec: 2, label: { es: "Efectividad de gobierno", en: "Govt effectiveness", pt: "Efetividade do governo" } },
  { id: "cc_est", cat: "institutions", dec: 2, label: { es: "Control de corrupción", en: "Control of corruption", pt: "Controle da corrupção" } },
  { id: "ticpi_score", cat: "institutions", dec: 0, label: { es: "Índice de corrupción (CPI)", en: "Corruption index (CPI)", pt: "Índice de corrupção (CPI)" } },
  { id: "pv_est", cat: "institutions", dec: 2, label: { es: "Estabilidad política", en: "Political stability", pt: "Estabilidade política" } },
  // ── Infrastructure & digital ──
  { id: "eg_elc_accs_zs", cat: "infra", dec: 1, label: { es: "Acceso a electricidad", en: "Electricity access", pt: "Acesso à eletricidade" } },
  { id: "it_net_user_zs", cat: "infra", dec: 1, head: true, label: { es: "Usuarios de Internet", en: "Internet users", pt: "Usuários de Internet" } },
  { id: "it_net_bbnd_p2", cat: "infra", dec: 1, label: { es: "Banda ancha fija", en: "Fixed broadband", pt: "Banda larga fixa" } },
  { id: "ember_renewables_pct_generation", cat: "infra", dec: 1, label: { es: "Renovables (generación)", en: "Renewables (generation)", pt: "Renováveis (geração)" } },
  // ── Innovation ──
  { id: "gb_xpd_rsdv_gd_zs", cat: "innovation", dec: 2, label: { es: "Gasto en I+D", en: "R&D spending", pt: "Gasto em P&D" } },
  { id: "github_developers", cat: "innovation", dec: 0, label: { es: "Desarrolladores (GitHub)", en: "Developers (GitHub)", pt: "Desenvolvedores (GitHub)" } },
  { id: "tx_val_tech_mf_zs", cat: "innovation", dec: 1, label: { es: "Exportaciones alta tecnología", en: "High-tech exports", pt: "Exportações de alta tecnologia" } },
];

interface SeriesPoint { year: number; value: number | null }
interface CellOut { v: number; y: number; c: string; s: [number, number][] }

export async function bakeMarketsIndex() {
  const wanted = new Map(PANEL.map((p) => [p.id, p]));
  const files = (await fs.readdir(PCACHE)).filter((f) => f.endsWith(".json"));

  // meta captured once per indicator id (first cell that carries it)
  const meta = new Map<string, { unit: string; good_direction: Dir; source: string }>();
  // data[iso][id] = CellOut
  const data: Record<string, Record<string, CellOut>> = {};
  const coverage = new Map<string, Set<string>>();

  for (const f of files) {
    const base = f.replace(/\.json$/, "");
    const us = base.lastIndexOf("__");
    if (us < 0) continue;
    const iso = base.slice(us + 2);
    if (iso === "LATAM") continue; // aggregate excluded — screener ranks countries

    let cell: any;
    try {
      cell = JSON.parse(await fs.readFile(path.join(PCACHE, f), "utf8"));
    } catch {
      continue;
    }
    const inds: any[] = cell?.payload?.indicators ?? [];
    for (const ind of inds) {
      const spec = wanted.get(ind.id);
      if (!spec) continue;
      if (data[iso]?.[ind.id]) continue; // already captured from another pillar
      const series: SeriesPoint[] = Array.isArray(ind.series) ? ind.series : [];
      const clean = series.filter((p) => p && p.value != null && Number.isFinite(p.value)) as { year: number; value: number }[];
      if (clean.length < 2) continue;
      const latest = clean[clean.length - 1];
      const trimmed = clean.slice(-SERIES_YEARS).map((p) => [p.year, round(p.value, spec.dec)] as [number, number]);
      (data[iso] ||= {})[ind.id] = {
        v: round(latest.value, spec.dec),
        y: latest.year,
        c: ind.citation_id,
        s: trimmed,
      };
      if (!meta.has(ind.id)) {
        meta.set(ind.id, { unit: ind.unit ?? "", good_direction: (ind.good_direction as Dir) ?? "neutral", source: ind.source ?? "" });
      }
      let cov = coverage.get(ind.id);
      if (!cov) coverage.set(ind.id, (cov = new Set()));
      cov.add(iso);
    }
  }

  // assemble indicator list (drop low-coverage), preserve PANEL order
  const indicators = PANEL.filter((p) => (coverage.get(p.id)?.size ?? 0) >= MIN_COVERAGE).map((p) => {
    const m = meta.get(p.id)!;
    return {
      id: p.id,
      category: p.cat,
      label: p.label,
      unit: m.unit,
      good_direction: m.good_direction,
      source: m.source,
      decimals: p.dec,
      headline: !!p.head,
      coverage: coverage.get(p.id)!.size,
    };
  });
  const keepIds = new Set(indicators.map((i) => i.id));

  const countries = Object.keys(data).sort();
  // prune any captured ids that fell below coverage
  for (const iso of countries) {
    for (const id of Object.keys(data[iso])) if (!keepIds.has(id)) delete data[iso][id];
  }

  const out = {
    generated_at: new Date().toISOString().slice(0, 10),
    note: "Curated investment panel — every value is the exact latest figure from the cited parameter-cache. IMF WEO series include projection years; the screener defaults to actuals via the as-of-year selector.",
    categories: CATEGORIES,
    indicators,
    countries,
    data,
  };

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(OUT, JSON.stringify(out) + "\n");
  const dropped = PANEL.filter((p) => !keepIds.has(p.id)).map((p) => p.id);
  console.log(`[markets] ${indicators.length}/${PANEL.length} indicators · ${countries.length} countries → ${path.relative(ROOT, OUT)}`);
  if (dropped.length) console.log(`[markets] dropped (coverage < ${MIN_COVERAGE}): ${dropped.join(", ")}`);
}

function round(v: number, dec: number): number {
  const f = Math.pow(10, dec);
  return Math.round(v * f) / f;
}

if (import.meta.main) {
  bakeMarketsIndex().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
