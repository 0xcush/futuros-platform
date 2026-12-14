import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useT } from "@/i18n/I18nProvider";

const REPORT_QUEUE_KEY = "futuros.inconsistency.queue.v1";

interface Report {
  target: {
    value: string;
    unit?: string;
    geography?: string;
    citationId: string;
    year?: number;
    label?: string;
  };
  note: string;
  reported_at: string;
}

function readQueue(): Report[] {
  try {
    const raw = localStorage.getItem(REPORT_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as Report[]) : [];
  } catch {
    return [];
  }
}

function clearQueue() {
  localStorage.removeItem(REPORT_QUEUE_KEY);
}

function exportJson(reports: Report[]) {
  const blob = new Blob([JSON.stringify(reports, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `futuros-inconsistencies-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function InconsistenciesAdminPage() {
  const t = useT();
  const [reports, setReports] = useState<Report[]>([]);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    setReports(readQueue());
  }, []);

  return (
    <main className="min-h-[100svh] bg-bg text-ink px-6 md:px-10 py-10">
      <div className="max-w-4xl mx-auto">
        <nav className="kicker mb-6 flex items-baseline gap-2">
          <Link to="/atlas" className="text-ink-mute hover:text-ink">{t("routes-admin-inconsistencies.nav_atlas")}</Link>
          <span className="text-ink-dim">/</span>
          <Link to="/metodologia" className="text-ink-mute hover:text-ink">{t("routes-admin-inconsistencies.nav_methodology")}</Link>
          <span className="text-ink-dim">/</span>
          <span className="text-ink">{t("routes-admin-inconsistencies.nav_inconsistencies")}</span>
        </nav>

        <header className="mb-8">
          <h1 className="text-2xl md:text-3xl font-medium tracking-tight mb-2">
            {t("routes-admin-inconsistencies.title")}
          </h1>
          <p className="text-sm text-ink-mute leading-relaxed max-w-2xl">
            {t("routes-admin-inconsistencies.intro_before")}<span className="font-mono text-cite">localStorage</span>{t("routes-admin-inconsistencies.intro_after")}
          </p>
        </header>

        <div className="flex items-baseline gap-3 mb-6">
          <span className="font-mono text-xs text-ink-mute">
            {t(reports.length === 1 ? "routes-admin-inconsistencies.queue_count_one" : "routes-admin-inconsistencies.queue_count_other", { count: reports.length })}
          </span>
          <div className="ml-auto flex items-baseline gap-3">
            <button
              type="button"
              onClick={() => exportJson(reports)}
              disabled={reports.length === 0}
              className="text-xs font-mono px-3 py-1.5 border border-line text-ink hover:border-accent disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {t("routes-admin-inconsistencies.export_json")}
            </button>
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                disabled={reports.length === 0}
                className="text-xs font-mono px-3 py-1.5 border border-line text-ink-mute hover:text-bad hover:border-bad disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {t("routes-admin-inconsistencies.clear_queue")}
              </button>
            ) : (
              <span className="text-xs font-mono">
                <button
                  type="button"
                  onClick={() => {
                    clearQueue();
                    setReports([]);
                    setConfirmClear(false);
                  }}
                  className="px-3 py-1.5 border border-bad text-bad hover:bg-bad-soft"
                >
                  {t("routes-admin-inconsistencies.confirm_clear")}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="ml-2 px-3 py-1.5 border border-line text-ink-mute hover:text-ink"
                >
                  {t("routes-admin-inconsistencies.cancel")}
                </button>
              </span>
            )}
          </div>
        </div>

        {reports.length === 0 ? (
          <div className="panel-soft p-6 text-center text-sm text-ink-mute">
            {t("routes-admin-inconsistencies.empty_state")}
          </div>
        ) : (
          <ul className="space-y-3">
            {[...reports].reverse().map((r, i) => (
              <li key={`${r.reported_at}-${i}`} className="panel-soft p-4">
                <header className="flex items-baseline justify-between mb-2 flex-wrap gap-2">
                  <div className="font-mono text-[11px] text-cite">{r.target.citationId}</div>
                  <div className="font-mono text-[10px] text-ink-dim">
                    {new Date(r.reported_at).toISOString().replace("T", " ").slice(0, 19)}
                  </div>
                </header>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs mb-3">
                  <Cell k={t("routes-admin-inconsistencies.cell_value")} v={r.target.value} />
                  {r.target.unit && <Cell k={t("routes-admin-inconsistencies.cell_unit")} v={r.target.unit} />}
                  {r.target.geography && <Cell k={t("routes-admin-inconsistencies.cell_geo")} v={r.target.geography} />}
                  {r.target.year != null && <Cell k={t("routes-admin-inconsistencies.cell_year")} v={String(r.target.year)} />}
                  {r.target.label && <Cell k={t("routes-admin-inconsistencies.cell_label")} v={r.target.label} />}
                </div>
                <p className="text-xs text-ink-mute leading-relaxed border-l-2 border-line pl-3 italic">
                  {r.note}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}

function Cell({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <div className="kicker text-ink-dim mb-0.5">{k}</div>
      <div className="font-mono text-ink truncate" title={v}>{v}</div>
    </div>
  );
}
