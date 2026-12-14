import { useEffect, useState } from "react";
import { Traced } from "@/components/Traced";
import { scoreTone } from "@/lib/democracy-index";
import { useT } from "@/i18n/I18nProvider";

interface PFContext { label_es: string; value: number }
interface PFGeo {
  score: number | null;
  rank: number | null;
  rank_evolution: number | null;
  score_evolution: number | null;
  year: number;
  source_url: string;
  contexts: Record<string, PFContext>;
}
interface PFData {
  contexts: { key: string; label_es: string }[];
  geographies: Record<string, PFGeo>;
}

let _pf: PFData | null = null;

export function PressFreedomPanel({ iso }: { iso: string }) {
  const t = useT();
  const [pf, setPf] = useState<PFData | null>(_pf);
  useEffect(() => {
    if (_pf) { setPf(_pf); return; }
    fetch("/data/democracy/press-freedom.json")
      .then((r) => r.json())
      .then((d: PFData) => { _pf = d; setPf(d); })
      .catch(() => setPf(null));
  }, []);
  const g = pf?.geographies[iso];
  const evo = g?.rank_evolution ?? null;
  return (
    <div className="mt-4 border border-[var(--hairline)] rounded-lg p-4">
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--cite)]">
          {t("components-democracy-PressFreedom.header_label")}
        </span>
        {g && (
          <a href={g.source_url} target="_blank" rel="noopener noreferrer" className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent)] hover:underline">
            {t("components-democracy-PressFreedom.rsf_year_link", { year: g.year })} ↗
          </a>
        )}
      </div>
      <p className="text-[11px] text-[var(--ink-3)] mb-3 max-w-2xl">
        {t("components-democracy-PressFreedom.intro")}
      </p>
      {!pf ? (
        <div className="text-[var(--ink-3)] text-[12px] animate-pulse">{t("components-democracy-PressFreedom.loading")}</div>
      ) : !g ? (
        <div className="text-[12px] text-[var(--ink-3)]">{t("components-democracy-PressFreedom.no_data")}</div>
      ) : (
        <div className="flex flex-col md:flex-row md:items-center gap-5">
          <div className="shrink-0">
            <div className="text-3xl font-extralight tabular-nums" style={{ color: scoreTone(g.score) }}>
              <Traced value={g.score ?? 0} geography={iso} year={g.year} cite={`rsf-score-${iso.toLowerCase()}-${g.year}`} label={t("components-democracy-PressFreedom.score_label")} />
            </div>
            <div className="font-mono text-[10px] text-[var(--ink-3)]">
              {g.rank ? t("components-democracy-PressFreedom.world_rank", { rank: g.rank }) : ""}
              {/* rank_evolution = rank_prev − rank: positive = climbed toward #1 (improvement). */}
              {evo != null && evo !== 0 && (
                <span style={{ color: evo > 0 ? "var(--good)" : "var(--bad)" }}>
                  {" "}{evo > 0 ? "▲" : "▼"} {Math.abs(evo)} {t("components-democracy-PressFreedom.vs_year", { year: g.year - 1 })}
                </span>
              )}
            </div>
          </div>
          <div className="flex-1 grid grid-cols-2 sm:grid-cols-5 gap-3">
            {pf.contexts.map((c) => {
              const ctx = g.contexts[c.key];
              if (!ctx) return null;
              return (
                <div key={c.key} className="flex flex-col gap-1">
                  <span className="text-[10px] text-[var(--ink-2)] leading-tight">{ctx.label_es}</span>
                  <span className="tabular-nums text-sm" style={{ color: scoreTone(ctx.value) }}>
                    <Traced value={ctx.value} geography={iso} year={g.year} cite={`rsf-${c.key}-${iso.toLowerCase()}-${g.year}`} label={ctx.label_es} />
                  </span>
                  <div className="h-1 rounded-full bg-[var(--hairline)]">
                    <div className="h-1 rounded-full" style={{ width: `${Math.max(0, Math.min(100, ctx.value))}%`, backgroundColor: scoreTone(ctx.value) }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
