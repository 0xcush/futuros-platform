import type { CSSProperties } from "react";
import { Traced } from "@/components/Traced";
import { CiteRef } from "@/components/citations/CiteRef";
import { useLang, useT } from "@/i18n/I18nProvider";
import { statusVar, type SectorSummary, type ServiceStatus, type ServiceStatusEntry } from "./services";

/**
 * One sector of the restoration board: a stacked status bar, a freshness chip,
 * and the per-asset detail rows (airport by airport, corridor by corridor).
 *
 * Status colors are data-status tokens (`--good`/`--warn`/`--bad`), never the
 * accent; `sin_datos` renders on the neutral hairline scale because it makes
 * no claim. Every figure (pct, counts) rides through `<Traced/>`; rows whose
 * fact is qualitative carry a bare `<CiteRef/>` to the same record.
 */
export function SectorCard({
  summary,
  entries,
}: {
  summary: SectorSummary;
  entries: ServiceStatusEntry[];
}) {
  const t = useT();
  return (
    <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3">
      <div className="flex items-baseline justify-between gap-2">
        <div className="kicker">{t(`colombia-n.sector.${summary.sector}`)}</div>
        <FreshnessChip asOf={summary.latestAsOf} />
      </div>

      <StatusBar summary={summary} />

      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
        {(["restaurado", "parcial", "critico", "sin_datos"] as const)
          .filter((s) => summary.counts[s] > 0)
          .map((s) => (
            <span key={s} className="font-mono text-[10px]" style={statusStyle(s)}>
              {summary.counts[s]} {t(`colombia-n.status.${s}`)}
            </span>
          ))}
      </div>

      <div className="mt-2 border-t border-[var(--hairline-2)]">
        {entries.map((e) => (
          <AssetRow key={e.id} entry={e} />
        ))}
      </div>
    </div>
  );
}

function statusStyle(status: ServiceStatus): CSSProperties {
  const v = statusVar(status);
  return { color: v ? `var(${v})` : "var(--ink-3)" };
}

/** Stacked 4px bar: sourced statuses in their tokens, sin_datos as neutral track. */
function StatusBar({ summary }: { summary: SectorSummary }) {
  if (summary.total === 0) return null;
  const seg = (n: number) => `${(n / summary.total) * 100}%`;
  return (
    <div className="mt-2 h-1 w-full flex rounded-[2px] overflow-hidden bg-[var(--hairline)]">
      {(["restaurado", "parcial", "critico"] as const).map((s) => {
        const n = summary.counts[s];
        if (n === 0) return null;
        return (
          <div key={s} className="h-full" style={{ width: seg(n), background: `var(${statusVar(s)})` }} />
        );
      })}
      {/* sin_datos: the remaining hairline track — absence rendered as absence */}
    </div>
  );
}

function FreshnessChip({ asOf }: { asOf: string | null }) {
  const t = useT();
  return (
    <span className="font-mono text-[10px] text-[var(--ink-3)] border border-[var(--hairline)] rounded-[2px] px-1.5 py-0.5 whitespace-nowrap">
      {asOf ? `${t("colombia-n.asof")} ${asOf}` : t("colombia-n.asofNone")}
    </span>
  );
}

function AssetRow({ entry }: { entry: ServiceStatusEntry }) {
  const t = useT();
  const { lang } = useLang();
  const cite = entry.citations[0];
  const fmt = (n: number) =>
    n.toLocaleString(lang === "en" ? "en-US" : lang === "pt" ? "pt-BR" : "es-CO", {
      maximumFractionDigits: 1,
    });

  return (
    <div className="border-b border-[var(--hairline-2)] last:border-b-0 py-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] text-[var(--ink)] truncate">
          {entry.name}
          {entry.icao && (
            <span className="font-mono text-[10px] text-[var(--ink-3)] ml-1.5">{entry.icao}</span>
          )}
        </span>
        <span className="flex items-baseline gap-2 shrink-0">
          {entry.pct != null && cite && (
            <Traced
              display={`${fmt(entry.pct)} % ${t(`colombia-n.pctkind.${entry.pct_kind ?? "restaurado"}`)}`}
              cite={cite}
              strict
              className="font-mono text-[10px] text-[var(--ink-2)]"
            />
          )}
          {entry.stat_value != null && cite && (
            <Traced
              display={`${fmt(entry.stat_value)} ${entry.stat_label_es ?? ""}`.trim()}
              cite={cite}
              strict
              className="font-mono text-[10px] text-[var(--ink-2)]"
            />
          )}
          {entry.pct == null && entry.stat_value == null && entry.citations[0] ? (
            <CiteRef id={entry.citations[0]} ids={entry.citations} strict>
              <span className="font-mono text-[10px]" style={statusStyle(entry.status)}>
                {t(`colombia-n.status.${entry.status}`)}
              </span>
            </CiteRef>
          ) : (
            <span className="font-mono text-[10px]" style={statusStyle(entry.status)}>
              {t(`colombia-n.status.${entry.status}`)}
            </span>
          )}
        </span>
      </div>
      <div className="mt-0.5 flex items-baseline gap-2">
        {entry.as_of && (
          <span className="font-mono text-[9px] text-[var(--ink-3)] shrink-0">{entry.as_of}</span>
        )}
        <p className="text-[10px] leading-relaxed text-[var(--ink-3)]">{entry.note_es}</p>
      </div>
    </div>
  );
}
