import { useEffect, useMemo, useState } from "react";
import { GovernanceNav } from "@/components/governance/GovernanceNav";
import { TopNav } from "@/components/TopNav";
import { useLang, useT } from "@/i18n/I18nProvider";
import { TransparencyStat } from "@/components/governance/TransparencyStat";
import type { AIRunsBundle } from "@/components/governance/types";

export function GovernanceTransparenciaPage() {
  const t = useT();
  const { lang } = useLang();
  const [data, setData] = useState<AIRunsBundle | null>(null);
  const [agentFilter, setAgentFilter] = useState<string | "all">("all");

  useEffect(() => {
    void fetch("/data/ai-runs.json")
      .then((r) => r.json())
      .then(setData);
  }, []);

  const filteredRuns = useMemo(() => {
    if (!data) return [];
    if (agentFilter === "all") return data.runs;
    return data.runs.filter((r) => r.agent === agentFilter);
  }, [data, agentFilter]);

  if (!data) {
    return (
      <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
        <TopNav crumb={`${t("nav.governance")} · ${t("routes-governance-transparencia.crumb_suffix")}`} />
        <GovernanceNav />
        <main className="max-w-[1400px] mx-auto px-6 py-8">
          <div className="skeleton h-12 mb-6" />
          <div className="skeleton h-32 mb-4" />
          <div className="skeleton h-64" />
        </main>
      </div>
    );
  }

  const s = data.summary;

  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav crumb={`${t("nav.governance")} · ${t("routes-governance-transparencia.crumb_suffix")}`} />
      <GovernanceNav />

      <main className="max-w-[1400px] mx-auto px-6 py-8 pb-24 md:pb-12 w-full">
        <header className="mb-8 max-w-3xl">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3">
            {t("routes-governance-transparencia.eyebrow")}
          </p>
          <h1 className="text-[24px] md:text-[28px] leading-tight text-[var(--ink)] mb-3">
            {t("routes-governance-transparencia.title")}
          </h1>
          <p className="text-[14px] leading-7 text-[var(--ink-2)]">
            {t("routes-governance-transparencia.intro")}
          </p>
        </header>

        <div
          className="mb-8 border border-[var(--warn)]/50 bg-[var(--warn-soft)]/30 rounded-[2px] p-4 max-w-3xl"
          role="note"
        >
          <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--warn)] mb-1.5">
            {t("routes-governance-transparencia.demo_banner_title")}
          </div>
          <p className="text-[13px] leading-6 text-[var(--ink-2)]">
            {t("routes-governance-transparencia.demo_banner_body")}
          </p>
        </div>

        <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
          <TransparencyStat
            label={t("routes-governance-transparencia.stat_calls_label", { days: s.window_days })}
            value={s.total_calls.toLocaleString(lang)}
            hint={t("routes-governance-transparencia.stat_calls_hint", { count: s.active_agents })}
          />
          <TransparencyStat
            label={t("routes-governance-transparencia.stat_spend_label", { days: s.window_days })}
            value={`$${s.total_spend_usd.toFixed(2)}`}
            hint={t("routes-governance-transparencia.stat_spend_hint")}
          />
          <TransparencyStat
            label={t("routes-governance-transparencia.stat_latency_label")}
            value={`${(s.avg_latency_ms / 1000).toFixed(2)} s`}
            hint={t("routes-governance-transparencia.stat_latency_hint", { v: (s.p95_latency_ms / 1000).toFixed(1) })}
          />
          <TransparencyStat
            label={t("routes-governance-transparencia.stat_prompts_label")}
            value={String(s.prompts_versioned)}
            hint={t("routes-governance-transparencia.stat_prompts_hint")}
          />
        </section>

        <section className="grid md:grid-cols-2 gap-4 mb-10">
          <article className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-5">
            <header className="flex items-center justify-between mb-4">
              <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)]">
                {t("routes-governance-transparencia.models_mix_heading")}
              </h2>
              <span className="font-mono text-[10px] tracking-wider text-[var(--ink-3)]">
                opus · sonnet · haiku
              </span>
            </header>
            <ul className="space-y-3">
              {s.models_used.map((m) => (
                <li key={m.model}>
                  <div className="flex justify-between items-baseline mb-1">
                    <span className="font-mono text-[12px] text-[var(--ink)]">{m.model}</span>
                    <span className="font-mono text-[11px] text-[var(--ink-2)] tabular-nums">
                      {m.calls.toLocaleString(lang)} · {(m.share * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-1.5 bg-[var(--hairline)] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)]"
                      style={{ width: `${(m.share * 100).toFixed(1)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </article>

          <article className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-5">
            <header className="flex items-center justify-between mb-4">
              <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)]">
                {t("routes-governance-transparencia.citation_gate_heading")}
              </h2>
              <span className="font-mono text-[10px] tracking-wider text-[var(--ink-3)]">
                truth-infra
              </span>
            </header>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-1">
                  {t("routes-governance-transparencia.gate_passed")}
                </div>
                <div className="text-[28px] tabular-nums text-[var(--accent)]">
                  {s.ci_truth_gate_passes_30d}
                </div>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-1">
                  {t("routes-governance-transparencia.gate_blocked")}
                </div>
                <div className="text-[28px] tabular-nums text-[var(--bad)]">
                  {s.ci_truth_gate_failures_30d}
                </div>
              </div>
            </div>
            <p className="text-[12px] text-[var(--ink-2)] mt-4 leading-6">
              {t("routes-governance-transparencia.gate_desc")}
            </p>
          </article>
        </section>

        <section className="mb-10">
          <header className="flex items-center justify-between mb-4">
            <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)]">
              {t("routes-governance-transparencia.agents_active_heading")}
            </h2>
          </header>
          <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[var(--paper-2)]/60 border-b border-[var(--hairline)]">
                <tr className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
                  <th className="px-3 py-2.5">{t("routes-governance-transparencia.col_agent")}</th>
                  <th className="px-3 py-2.5">{t("routes-governance-transparencia.col_model")}</th>
                  <th className="px-3 py-2.5 text-right">{t("routes-governance-transparencia.col_calls_7d")}</th>
                  <th className="px-3 py-2.5 text-right">{t("routes-governance-transparencia.col_p95_latency")}</th>
                  <th className="px-3 py-2.5 text-right">{t("routes-governance-transparencia.col_drifts")}</th>
                  <th className="px-3 py-2.5"></th>
                </tr>
              </thead>
              <tbody>
                {data.agents.map((a) => (
                  <tr key={a.name} className="border-b border-[var(--hairline-2)]">
                    <td className="px-3 py-2 font-mono text-[12px] text-[var(--ink)]">{a.name}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-[var(--ink-2)]">{a.model}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-[var(--ink)] text-right tabular-nums">
                      {a.calls_7d.toLocaleString(lang)}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-[var(--ink-2)] text-right tabular-nums">
                      {(a.p95_latency_ms / 1000).toFixed(2)} s
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-right tabular-nums">
                      <span className={a.drift_events > 0 ? "text-[var(--warn)]" : "text-[var(--ink-3)]"}>
                        {a.drift_events}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        onClick={() => setAgentFilter(a.name)}
                        className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent)] hover:text-[var(--accent-2)]"
                      >
                        {t("routes-governance-transparencia.see_runs")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mb-10">
          <header className="flex items-center justify-between mb-4">
            <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)]">
              {t("routes-governance-transparencia.recent_calls_heading")}
              {agentFilter !== "all" && (
                <span className="text-[var(--ink-2)] normal-case ml-2">· {t("routes-governance-transparencia.filtered_by", { agent: agentFilter })}</span>
              )}
            </h2>
            {agentFilter !== "all" && (
              <button
                onClick={() => setAgentFilter("all")}
                className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] hover:text-[var(--ink)] border border-[var(--hairline)] rounded px-2 py-1"
              >
                {t("routes-governance-transparencia.clear_filter")}
              </button>
            )}
          </header>
          <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] overflow-x-auto max-h-[480px] overflow-y-auto scroll-thin">
            <table className="w-full text-left">
              <thead className="bg-[var(--paper-2)]/80 border-b border-[var(--hairline)] sticky top-0">
                <tr className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
                  <th className="px-3 py-2.5">{t("routes-governance-transparencia.col_timestamp")}</th>
                  <th className="px-3 py-2.5">{t("routes-governance-transparencia.col_model")}</th>
                  <th className="px-3 py-2.5">{t("routes-governance-transparencia.col_agent")}</th>
                  <th className="px-3 py-2.5">{t("routes-governance-transparencia.col_surface")}</th>
                  <th className="px-3 py-2.5">{t("routes-governance-transparencia.col_trigger")}</th>
                  <th className="px-3 py-2.5 text-right">{t("routes-governance-transparencia.col_latency")}</th>
                  <th className="px-3 py-2.5 text-right">USD</th>
                  <th className="px-3 py-2.5 hidden xl:table-cell">prompt#</th>
                  <th className="px-3 py-2.5 hidden xl:table-cell">output#</th>
                </tr>
              </thead>
              <tbody>
                {filteredRuns.slice(0, 80).map((r) => (
                  <tr key={r.id} className="border-b border-[var(--hairline-2)] hover:bg-[var(--paper-2)]/40">
                    <td className="px-3 py-1.5 font-mono text-[10px] text-[var(--ink-2)] whitespace-nowrap">
                      {r.ts.replace("T", " ").replace("Z", "")}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[10px] text-[var(--ink)]">{r.model}</td>
                    <td className="px-3 py-1.5 font-mono text-[10px] text-[var(--ink-2)]">{r.agent}</td>
                    <td className="px-3 py-1.5 font-mono text-[10px] text-[var(--ink-2)] max-w-[200px] truncate">
                      {r.surface}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[10px] text-[var(--ink-3)]">{r.trigger}</td>
                    <td className="px-3 py-1.5 font-mono text-[10px] text-[var(--ink-2)] text-right tabular-nums">
                      {r.latency_ms} ms
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[10px] text-[var(--ink-2)] text-right tabular-nums">
                      {r.cost_usd.toFixed(3)}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[10px] text-[var(--ink-3)] hidden xl:table-cell">
                      {r.prompt_hash}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[10px] text-[var(--ink-3)] hidden xl:table-cell">
                      {r.output_hash}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mb-10">
          <header className="flex items-center justify-between mb-4">
            <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)]">
              {t("routes-governance-transparencia.drift_log_heading")}
            </h2>
            <span className="font-mono text-[10px] tracking-wider text-[var(--ink-3)]">
              {t("routes-governance-transparencia.drift_log_range", { count: data.drift_events.length })}
            </span>
          </header>
          <ul className="space-y-3">
            {data.drift_events.map((d) => {
              const sevColor =
                d.severity === "high"
                  ? "border-[var(--bad)]/40 bg-[var(--bad-soft)]/40"
                  : d.severity === "medium"
                    ? "border-[var(--warn)]/40 bg-[var(--warn-soft)]/40"
                    : "border-[var(--hairline)] bg-[var(--paper)]";
              const sevText =
                d.severity === "high"
                  ? "text-[var(--bad)]"
                  : d.severity === "medium"
                    ? "text-[var(--warn)]"
                    : "text-[var(--ink-3)]";
              return (
                <li key={d.id} className={`${sevColor} border rounded-[2px] p-4`}>
                  <header className="flex items-start justify-between gap-4 mb-2">
                    <div className="flex items-center gap-2">
                      <span className={`font-mono text-[10px] uppercase tracking-[0.18em] ${sevText}`}>
                        ● {d.severity}
                      </span>
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                        {d.id} · {d.kind}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] tracking-wider text-[var(--ink-3)]">
                      {d.detected_at.replace("T", " ").replace("Z", "")}
                    </span>
                  </header>
                  <div className="grid md:grid-cols-3 gap-3 mb-3">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-0.5">
                        {t("routes-governance-transparencia.col_agent")}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--ink)]">{d.agent}</div>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-0.5">
                        {t("routes-governance-transparencia.drift_model_change")}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--ink)]">
                        {d.model_before} → {d.model_after}
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-0.5">
                        {t("routes-governance-transparencia.drift_prompt")}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--ink)]">{d.prompt_hash}</div>
                    </div>
                  </div>
                  <p className="text-[13px] leading-6 text-[var(--ink)] mb-2">{d.summary}</p>
                  <p className="text-[12px] leading-6 text-[var(--ink-2)]">
                    <strong className="text-[var(--ink)]">{t("routes-governance-transparencia.drift_resolution")} </strong>
                    {d.resolution}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>

        <section id="audit" className="mb-10 grid md:grid-cols-1 gap-4">
          <article className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-5">
            <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3">
              {t("routes-governance-transparencia.opensource_heading")}
            </h2>
            <p className="text-[13px] leading-6 text-[var(--ink-2)]">
              {t("routes-governance-transparencia.opensource_note")}
            </p>
          </article>
        </section>
      </main>
    </div>
  );
}
