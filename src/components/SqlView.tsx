/**
 * SqlView — the optional "SQL mode" of /explorar (SOW Phase 1.4). A power-user
 * console that runs real SQL, entirely in the browser, over the SAME long-format
 * observations the workbench charts use (every cited metric × country × year).
 *
 * DuckDB-WASM is heavy (~35 MB wasm) and boots from same-origin bundles under
 * /vendor/duckdb/ (mirrored out of node_modules by scripts/vendor-duckdb.ts;
 * sovereignty posture: no third-party CDN on the primary path). jsDelivr is
 * kept only as an explicit second candidate when the same-origin boot fails.
 * The module stays lazy-loaded (only when the SQL tab opens) and the engine is
 * instantiated defensively: if every candidate fails (offline, blocked worker,
 * unsupported browser) it degrades to a clear message and never breaks the
 * rest of the workbench. Read-only: a single `observations` table, no writes.
 *
 * NOTE: the in-browser DuckDB runtime can't be exercised in CI (green build ≠
 * engine instantiates), so this path warrants a live smoke-test after deploy.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Lang } from "@/i18n/I18nProvider";
import { useT } from "@/i18n/I18nProvider";
import { duckDbBundleCandidates, duckDbWorkerScript } from "@/lib/duckdb-bundles";
import type { DuckDbBundleSet } from "@/lib/duckdb-bundles";

interface Cell { v: number; y: number; c: string; s: [number, number][] }
interface MetricMeta { id: string; label: string; unit: string; dir: string; cat: string; source: string; coverage: number }
interface Dataset { generated_at: string; countries: string[]; metrics: MetricMeta[]; data: Record<string, Record<string, Cell>>; note: string }

interface Row {
  metric_id: string; metric_label: string; country: string; year: number;
  value: number; unit: string; category: string; direction: string; citation: string;
}

/** Flatten the nested {metric:{iso:{...series}}} payload to one row per
 *  (metric, country, year). The citation is the cell's source reference (the
 *  metric×country deep-link), shared across that cell's years. */
function flatten(ds: Dataset): Row[] {
  const metaById = new Map(ds.metrics.map((m) => [m.id, m]));
  const rows: Row[] = [];
  for (const [mid, byCountry] of Object.entries(ds.data)) {
    const meta = metaById.get(mid);
    for (const [iso, cell] of Object.entries(byCountry)) {
      for (const [year, value] of cell.s ?? []) {
        if (!Number.isFinite(value)) continue;
        rows.push({
          metric_id: mid, metric_label: meta?.label ?? mid, country: iso,
          year, value, unit: meta?.unit ?? "", category: meta?.cat ?? "",
          direction: meta?.dir ?? "", citation: cell.c,
        });
      }
    }
  }
  return rows;
}

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Boot one bundle set end to end: select the variant for this browser, spin
 *  the worker, instantiate the wasm, load the rows. Throws on any failure so
 *  initDb can try the next candidate; the worker is torn down on failure so a
 *  fallback boot never leaks it. */
async function bootBundle(
  duckdb: any,
  bundles: DuckDbBundleSet,
  rows: Row[],
): Promise<{ db: any; conn: any }> {
  const bundle = await duckdb.selectBundle(bundles);
  if (!bundle.mainWorker) throw new Error("DuckDB worker bundle unavailable");
  // One boot path for both candidates: wrap the worker URL in a Blob shim (the
  // canonical duckdb-wasm pattern). Blob workers have no usable base URL, which
  // is why every candidate URL is absolute.
  const workerUrl = URL.createObjectURL(
    new Blob([duckDbWorkerScript(bundle.mainWorker)], { type: "text/javascript" }),
  );
  const worker = new Worker(workerUrl);
  // A worker whose script fails to load (missing vendor dir, unreachable CDN)
  // never answers the instantiate message; surface that as a rejection instead
  // of hanging forever so the fallback candidate actually gets its turn.
  let failWorker: (e: Error) => void = () => {};
  const workerFailed = new Promise<never>((_, reject) => { failWorker = reject; });
  workerFailed.catch(() => {}); // pre-handled; only the race below consumes it
  worker.addEventListener(
    "error",
    (ev) => failWorker(new Error(ev.message || "DuckDB worker failed to load")),
    { once: true },
  );
  const db = new duckdb.AsyncDuckDB(new duckdb.ConsoleLogger(duckdb.LogLevel.ERROR), worker);
  try {
    await Promise.race([db.instantiate(bundle.mainModule, bundle.pthreadWorker), workerFailed]);
  } catch (e) {
    worker.terminate();
    throw e;
  } finally {
    URL.revokeObjectURL(workerUrl);
  }
  const conn = await db.connect();
  await db.registerFileText("observations.json", JSON.stringify(rows));
  await conn.query("CREATE TABLE observations AS SELECT * FROM read_json_auto('observations.json')");
  return { db, conn };
}

async function initDb(rows: Row[]): Promise<{ db: any; conn: any }> {
  const duckdb = await import("@duckdb/duckdb-wasm");
  // Same-origin /vendor/duckdb/ first; jsDelivr only as the explicit fallback.
  const candidates = duckDbBundleCandidates(window.location.origin, duckdb.getJsDelivrBundles());
  const errors: string[] = [];
  for (const { label, bundles } of candidates) {
    try {
      return await bootBundle(duckdb, bundles, rows);
    } catch (e) {
      errors.push(`${label}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  throw new Error(errors.join(" | "));
}

const EXAMPLES: { labelKey: string; sql: string }[] = [
  { labelKey: "components-SqlView.example_forests_top10", sql: "SELECT country, value AS forest_pct, year\nFROM observations\nWHERE metric_id = 'ag_lnd_frst_zs' AND year = 2022\nORDER BY forest_pct DESC\nLIMIT 10;" },
  { labelKey: "components-SqlView.example_metrics_by_category", sql: "SELECT category, COUNT(DISTINCT metric_id) AS metrics, COUNT(DISTINCT country) AS countries\nFROM observations\nGROUP BY category\nORDER BY metrics DESC;" },
  { labelKey: "components-SqlView.example_country_series", sql: "SELECT metric_label, year, value, unit\nFROM observations\nWHERE country = 'BRA' AND metric_id = 'ag_lnd_frst_zs'\nORDER BY year;" },
  { labelKey: "components-SqlView.example_coverage_by_year", sql: "SELECT year, COUNT(*) AS observations, COUNT(DISTINCT country) AS countries\nFROM observations\nGROUP BY year\nORDER BY year DESC\nLIMIT 15;" },
];

function fmt(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(3).replace(/\.?0+$/, "");
  return String(v);
}

export function SqlView({ ds, lang }: { ds: Dataset; lang: Lang }) {
  const t = useT();
  const rows = useMemo(() => flatten(ds), [ds]);
  const connRef = useRef<any>(null);
  const dbRef = useRef<any>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [initError, setInitError] = useState("");
  const [sql, setSql] = useState(EXAMPLES[0].sql);
  const [result, setResult] = useState<{ cols: string[]; rows: unknown[][] } | null>(null);
  const [queryError, setQueryError] = useState("");
  const [running, setRunning] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { db, conn } = await initDb(rows);
        if (cancelled) { await conn.close?.().catch(() => {}); await db.terminate?.().catch(() => {}); return; }
        dbRef.current = db; connRef.current = conn; setStatus("ready");
      } catch (e) {
        if (!cancelled) { setInitError(e instanceof Error ? e.message : String(e)); setStatus("error"); }
      }
    })();
    return () => {
      cancelled = true;
      const c = connRef.current, d = dbRef.current;
      connRef.current = null; dbRef.current = null;
      c?.close?.().catch(() => {}); d?.terminate?.().catch(() => {});
    };
  }, [rows]);

  const run = async () => {
    if (!connRef.current || running) return;
    setRunning(true); setQueryError("");
    try {
      const res = await connRef.current.query(sql);
      const cols: string[] = res.schema.fields.map((f: any) => f.name);
      const out: unknown[][] = res.toArray().map((r: any) => cols.map((c) => r[c]));
      setResult({ cols, rows: out.slice(0, 1000) });
    } catch (e) {
      setQueryError(e instanceof Error ? e.message : String(e)); setResult(null);
    } finally { setRunning(false); }
  };

  const exportCsv = () => {
    if (!result) return;
    const esc = (v: unknown) => { const x = fmt(v); return /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
    const csv = [result.cols.join(","), ...result.rows.map((r) => r.map(esc).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = "futuros-sql.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  if (status === "error") {
    return (
      <div className="py-6 text-sm">
        <p className="opacity-80 mb-1">{t("components-SqlView.unavailable")}</p>
        <code className="text-xs opacity-60 break-all">{initError}</code>
      </div>
    );
  }

  return (
    <div className="text-sm">
      <p className="kicker text-xs opacity-60 mb-2">{t("components-SqlView.intro")}</p>
      <p className="kicker text-[11px] opacity-45 mb-3">
        {t("components-SqlView.schema")}: <code className="text-[var(--color-accent)]">observations</code> · {t("components-SqlView.cols")}:{" "}
        <code className="opacity-70">metric_id, metric_label, country, year, value, unit, category, direction, citation</code> · {rows.length.toLocaleString(lang)} {t("components-SqlView.rows_word")}
      </p>

      <div className="flex flex-wrap gap-1.5 mb-2">
        {EXAMPLES.map((ex) => (
          <button key={ex.labelKey} onClick={() => setSql(ex.sql)}
            className="text-[11px] px-2 py-0.5 rounded border border-[var(--hairline)] opacity-70 hover:opacity-100">
            {t(ex.labelKey)}
          </button>
        ))}
      </div>

      <textarea
        value={sql} onChange={(e) => setSql(e.target.value)}
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); run(); } }}
        spellCheck={false} rows={6}
        className="w-full bg-transparent border border-[var(--hairline)] rounded p-2.5 font-mono text-xs outline-none focus:border-[var(--color-accent)] resize-y"
      />

      <div className="flex items-center gap-2 mt-2 mb-3">
        <button onClick={run} disabled={status !== "ready" || running}
          className="text-xs px-3 py-1 rounded bg-[var(--color-accent)]/15 border border-[var(--color-accent)]/40 text-[var(--color-accent)] disabled:opacity-40">
          {status !== "ready" ? t("components-SqlView.loading") : running ? t("components-SqlView.running") : t("components-SqlView.run")}
        </button>
        {result && <button onClick={exportCsv} className="text-xs px-2.5 py-1 rounded border border-[var(--hairline)] opacity-80 hover:opacity-100">↓ {t("components-SqlView.export")}</button>}
        {result && <span className="kicker text-[11px] opacity-50 ml-auto">{result.rows.length} {t("components-SqlView.rows_shown")}</span>}
      </div>

      {queryError && <p className="text-xs text-[var(--color-bad,#b3251f)] mb-3 font-mono break-all">{queryError}</p>}

      {result && (
        result.rows.length === 0 ? <p className="kicker opacity-60 py-4">{t("components-SqlView.no_rows")}</p> : (
          <div className="overflow-x-auto -mx-6 px-6">
            <table className="text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--hairline)] text-left">
                  {result.cols.map((c) => <th key={c} className="py-1.5 px-2 font-semibold font-mono whitespace-nowrap">{c}</th>)}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r, i) => (
                  <tr key={i} className="border-b border-[var(--hairline)]/40">
                    {r.map((v, j) => <td key={j} className="py-1 px-2 font-mono tabular-nums whitespace-nowrap opacity-80">{fmt(v)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  );
}
