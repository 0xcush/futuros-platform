/**
 * Head-to-head matrix: Alianza Futuros vs Stargate-bilateral / BRI / EU AI Act.
 * Filas = ejes de comparación; columnas = alternativas. Celdas = score 0-3 o tag.
 */

import { useEffect, useState, type ReactElement } from "react";
import type { CounterNarrativeBundle } from "./types";
import { ScrollableX } from "@/components/ui/ScrollableX";
import { useT } from "@/i18n/I18nProvider";

interface CounterNarrativeMatrixProps {
  className?: string;
}

function renderCell(
  value: number | string | undefined,
  t: ReturnType<typeof useT>,
): ReactElement {
  if (value === undefined || value === null || value === "") {
    return <span className="text-[var(--ink-3)]">—</span>;
  }
  if (typeof value === "number") {
    const max = 3;
    return (
      <span
        className="inline-flex items-center gap-1"
        title={t("components-governance-CounterNarrativeMatrix.cell_score_tooltip", {
          value,
          max,
        })}
      >
        {Array.from({ length: max }).map((_, i) => (
          <span
            key={i}
            className="inline-block w-2.5 h-2.5"
            style={{
              background: i < value ? "var(--accent)" : "var(--hairline)",
              opacity: i < value ? 0.85 : 0.4,
            }}
          />
        ))}
      </span>
    );
  }
  // string tag — color by content
  const v = String(value).toLowerCase();
  let color = "var(--ink-2)";
  if (v.includes("yes") || v === "binding" || v === "treaty") color = "var(--accent)";
  else if (v === "no" || v === "none" || v === "voluntary") color = "var(--bad)";
  else if (v === "conditional" || v === "contract") color = "var(--warn)";
  return (
    <span
      className="font-mono text-[10px] uppercase tracking-wider"
      style={{ color }}
    >
      {value}
    </span>
  );
}

export function CounterNarrativeMatrix({ className = "" }: CounterNarrativeMatrixProps) {
  const t = useT();
  const [bundle, setBundle] = useState<CounterNarrativeBundle | null>(null);

  useEffect(() => {
    void fetch("/data/governance/counter-narrative.json")
      .then((r) => r.json())
      .then(setBundle)
      .catch(() => setBundle(null));
  }, []);

  if (!bundle) {
    return (
      <div
        className={`bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-6 ${className}`}
      >
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
          {t("components-governance-CounterNarrativeMatrix.loading")}
        </p>
      </div>
    );
  }

  return (
    <section
      className={`bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-6 ${className}`}
    >
      <header className="flex items-baseline justify-between mb-4 flex-wrap gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--accent)]">
          {t("components-governance-CounterNarrativeMatrix.eyebrow")}
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
          {t("components-governance-CounterNarrativeMatrix.header_counts", {
            offers: bundle.alternatives.length,
            axes: bundle.axes.length,
          })}
        </span>
      </header>

      <h3 className="text-[20px] leading-tight text-[var(--ink)] mb-2">
        {t("components-governance-CounterNarrativeMatrix.heading")}
      </h3>
      <p className="text-[13px] leading-6 text-[var(--ink-2)] mb-5 max-w-3xl">
        {t("components-governance-CounterNarrativeMatrix.intro")}
      </p>

      <ScrollableX bleed>
        <table className="w-full min-w-[640px] text-[12px]" cellSpacing={0}>
          <thead>
            <tr>
              <th className="text-left font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)] py-2 pl-2 pr-4 border-b border-[var(--hairline)]">
                {t("components-governance-CounterNarrativeMatrix.col_axis")}
              </th>
              {bundle.alternatives.map((a) => (
                <th
                  key={a.id}
                  className={`text-left py-2 px-3 border-b border-[var(--hairline)] font-mono text-[10px] uppercase tracking-[0.18em] ${
                    a.id === "alianza" ? "text-[var(--accent)]" : "text-[var(--ink-3)]"
                  }`}
                >
                  {a.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {bundle.axes.map((axis, idx) => (
              <tr
                key={axis.id}
                className={idx % 2 === 0 ? "bg-[var(--paper-2)]/30" : ""}
              >
                <td className="py-2.5 pl-2 pr-4 align-top">
                  <div className="text-[var(--ink)] text-[13px] leading-snug">{axis.label}</div>
                  {axis.hint && (
                    <div className="font-mono text-[10px] text-[var(--ink-3)] mt-0.5">{axis.hint}</div>
                  )}
                </td>
                {bundle.alternatives.map((a) => {
                  const cell = bundle.summary_scores?.[a.id]?.[axis.id];
                  return (
                    <td
                      key={a.id}
                      className={`py-2.5 px-3 align-top ${
                        a.id === "alianza" ? "border-l border-[var(--accent)]/40" : ""
                      }`}
                    >
                      {renderCell(cell, t)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollableX>

      <div className="grid md:grid-cols-2 gap-4 mt-6">
        <div className="border border-[var(--hairline)] rounded-[2px] p-4 bg-[var(--paper-2)]/40">
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)] mb-2">
            {t("components-governance-CounterNarrativeMatrix.dominates_title")}
          </div>
          <ul className="text-[12px] leading-6 text-[var(--ink-2)] space-y-1">
            {bundle.alianza_dominates_on?.map((d, i) => (
              <li key={i} className="flex gap-2">
                <span className="text-[var(--accent)] font-mono">+</span>
                <span>{d}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="border border-[var(--hairline)] rounded-[2px] p-4 bg-[var(--paper-2)]/40">
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--bad)] mb-2">
            {t("components-governance-CounterNarrativeMatrix.cannot_match_title")}
          </div>
          <ul className="text-[12px] leading-6 text-[var(--ink-2)] space-y-1">
            {bundle.alianza_cannot_match?.map((d, i) => (
              <li key={i} className="flex gap-2">
                <span className="text-[var(--bad)] font-mono">−</span>
                <span>{d}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <p className="mt-4 text-[12px] leading-6 text-[var(--ink-3)]">
        {t("components-governance-CounterNarrativeMatrix.full_document")}{" "}
        <code className="font-mono text-[var(--ink-2)]">
          outputs/counter-narrative/gobernanza-vs-alternatives.es.md
        </code>{" "}
        · <code className="font-mono text-[var(--ink-2)]">.en.md</code>.
      </p>
    </section>
  );
}
