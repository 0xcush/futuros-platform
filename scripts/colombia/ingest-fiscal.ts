/**
 * ingest-fiscal.ts — the macro-fiscal frame around the emergency declaration.
 *
 * Article 215 was invoked partly on the argument that ordinary fiscal
 * machinery could not carry the reconstruction. Whether that holds is a
 * question about debt, revenue and growth, and those series come from the World
 * Bank API the repo already depends on elsewhere (`scripts/recheck-wb-freshness.ts`).
 *
 * ## The one thing that must never be lost in the handoff to UI
 *
 * These are **annual national accounts with roughly an eighteen-month lag**.
 * The most recent observation predates the earthquake by a year or more. They
 * frame the state's capacity to borrow; they say nothing about the emergency's
 * cost and cannot move in response to it. Every series carries a `note_es`
 * saying so, so the caveat travels with the number rather than living only in
 * a document nobody opens.
 *
 * Indicators with no data for Colombia are dropped, never zero-filled — a
 * missing fiscal balance is a gap in the World Bank's coverage of Colombia,
 * and drawing it as zero would invent a balanced budget.
 *
 * Run: `bun run scripts/colombia/ingest-fiscal.ts [--refresh] [--restamp]`
 */

import type { FiscalPoint, FiscalSeries } from "../../src/lib/colombia-real-data";
import { fetchJson, upsertCitations, writeBaked, type IngestOutcome } from "./lib/ingest-lib";

/**
 * The series to attempt, with the plain-Spanish reading each one supports.
 *
 * Wider than strictly needed: the World Bank's coverage of Colombian fiscal
 * indicators is patchy and version-dependent, so the list is a set of
 * candidates and whatever answers gets baked.
 */
const INDICATORS: Array<{ code: string; unit: string; note_es: string }> = [
  {
    code: "GC.DOD.TOTL.GD.ZS",
    unit: "% del PIB",
    note_es:
      "Deuda del gobierno central. Es la medida directa del margen de endeudamiento con que el Estado llega a la reconstrucción. Serie anual con rezago: el último dato es anterior al sismo.",
  },
  {
    code: "GC.REV.XGRT.GD.ZS",
    unit: "% del PIB",
    note_es:
      "Ingresos del gobierno excluidas donaciones. Denominador de cualquier afirmación sobre capacidad tributaria frente al gasto de emergencia. Serie anual con rezago.",
  },
  {
    code: "GC.NLD.TOTL.GD.ZS",
    unit: "% del PIB",
    note_es:
      "Préstamo neto / endeudamiento neto del gobierno central: el balance fiscal. Serie anual con rezago; no refleja el gasto del sismo.",
  },
  {
    code: "NY.GDP.MKTP.CD",
    unit: "US$ corrientes",
    note_es:
      "PIB a precios corrientes. Sirve para dimensionar el costo de la reconstrucción como fracción de la economía. Serie anual con rezago.",
  },
  {
    code: "NY.GDP.MKTP.KD.ZG",
    unit: "% anual",
    note_es:
      "Crecimiento real del PIB. Contexto de la reactivación económica anunciada; el efecto del sismo no puede aparecer todavía en esta serie.",
  },
  {
    code: "FP.CPI.TOTL.ZG",
    unit: "% anual",
    note_es:
      "Inflación al consumidor. Relevante para los alivios de servicios públicos y arriendo. Serie anual con rezago.",
  },
];

interface WbMeta {
  page: number;
  total: number;
  lastupdated?: string;
}

interface WbRow {
  indicator: { id: string; value: string };
  date: string;
  value: number | null;
}

async function main(): Promise<void> {
  console.log("[fiscal] World Bank · Colombia");
  const endpoints: string[] = [];
  const series: FiscalSeries[] = [];
  const missing: string[] = [];
  let lastUpdated = "";

  for (const ind of INDICATORS) {
    const url =
      `https://api.worldbank.org/v2/country/COL/indicator/${ind.code}` +
      `?format=json&date=2000:${new Date().getUTCFullYear()}&per_page=500`;
    endpoints.push(url);

    const res = await fetchJson<[WbMeta, WbRow[] | null]>(url, { label: `wb:${ind.code}` });
    if (!res.ok) {
      missing.push(`${ind.code} (sin respuesta)`);
      continue;
    }

    const [meta, rows] = res.data;
    if (meta?.lastupdated) lastUpdated = meta.lastupdated;

    const points: FiscalPoint[] = (rows ?? [])
      .filter((r): r is WbRow & { value: number } => r.value !== null)
      .map((r) => ({ year: Number(r.date), value: r.value }))
      .sort((a, b) => a.year - b.year);

    if (points.length === 0) {
      // A gap in World Bank coverage, not a zero. Recorded and skipped.
      missing.push(`${ind.code} (sin datos para Colombia)`);
      continue;
    }

    const latest = points[points.length - 1];
    series.push({
      indicator_code: ind.code,
      indicator_name: (rows ?? [])[0]?.indicator.value ?? ind.code,
      unit: ind.unit,
      points,
      latest_year: latest.year,
      latest_value: latest.value,
      note_es: ind.note_es,
    });
  }

  const status: IngestOutcome["status"] = series.length > 0 ? "live" : "unavailable";
  const newestYear = series.reduce((max, s) => Math.max(max, s.latest_year ?? 0), 0);

  const outcome: IngestOutcome = {
    status,
    endpoints,
    retrieved_at: new Date().toISOString(),
    note:
      `${series.length} series del Banco Mundial para Colombia` +
      (lastUpdated ? `, actualización de la fuente ${lastUpdated}` : "") +
      `. El dato más reciente de cualquier serie es de ${newestYear || "n/d"}, ` +
      "es decir anterior al sismo: son contexto fiscal, nunca medida del impacto. " +
      (missing.length ? `Sin datos: ${missing.join(", ")} — se omiten, no se rellenan con ceros.` : ""),
  };

  await writeBaked("fiscal.json", "series", series, {
    source_note:
      "Series macro-fiscales de Colombia desde la API abierta del Banco Mundial (sin credenciales). Cuentas nacionales anuales con rezago de ~18 meses: enmarcan la capacidad de endeudamiento del Estado, no el costo del sismo. Los años sin observación se omiten; nunca se interpolan.",
    citations: ["col-worldbank-fiscal"],
    ingest: outcome,
  });

  await upsertCitations([
    {
      id: "col-worldbank-fiscal",
      source: "Banco Mundial · World Bank Open Data",
      title: "Indicadores macro-fiscales de Colombia (World Development Indicators)",
      url: "https://data.worldbank.org/country/colombia",
      year: 2026,
      retrieved_at: new Date().toISOString().slice(0, 10),
      license: "CC BY 4.0 · World Bank Open Data",
      covers: ["real/fiscal.json"],
      note:
        `Series ${series.map((s) => s.indicator_code).join(", ")}` +
        (lastUpdated ? `, última actualización de la fuente ${lastUpdated}.` : ".") +
        " Anuales y rezagadas: no pueden reflejar el sismo del 10 de agosto de 2026.",
    },
  ]);

  for (const s of series) {
    console.log(`  ${s.indicator_code}: ${s.latest_year} = ${s.latest_value?.toFixed(2)} ${s.unit}`);
  }
}

await main();
