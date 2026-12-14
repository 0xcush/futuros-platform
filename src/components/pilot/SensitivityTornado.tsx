import { useState } from "react";
import { useT, useLang } from "@/i18n/I18nProvider";
import type { PilotArchetype } from "@/types/pilot";

type Factor = NonNullable<PilotArchetype["sensitivity"]>[number];

/**
 * Tornado chart: factors ranked by absolute swing in headline KPI.
 * Each row shows the low (red) and high (green) scenario relative to base.
 * Labels sit above the bars (rather than getting truncated to 28 chars),
 * a header row makes the low/high meaning explicit, and hover reveals the
 * exact ±swing per factor.
 */
export function SensitivityTornado({
  factors,
}: {
  factors?: PilotArchetype["sensitivity"];
}) {
  const t = useT();
  const { lang } = useLang();
  const [hover, setHover] = useState<number | null>(null);
  if (!factors || factors.length === 0) return null;

  const sorted = [...factors].sort(
    (a, b) =>
      Math.max(Math.abs(b.low_swing_pct), Math.abs(b.high_swing_pct)) -
      Math.max(Math.abs(a.low_swing_pct), Math.abs(a.high_swing_pct)),
  );
  // Floor at 1 so all-zero swing factors can't produce NaN bar widths.
  const maxAbs = Math.max(
    1,
    ...sorted.map((f) => Math.max(Math.abs(f.low_swing_pct), Math.abs(f.high_swing_pct))),
  );

  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 md:p-5">
      <header className="mb-4 flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)]">
            {t("pilots.section.sensitivity")}
          </h3>
          <p className="text-[11px] text-[var(--ink-3)] mt-1 font-mono">
            {t("pilots.sensitivity.subtitle")}
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono">
          <span className="flex items-center gap-1">
            <span className="inline-block w-2 h-2" style={{ background: "var(--bad)" }} />
            <span className="text-[var(--ink-2)]">
              {t("pilots.sensitivity.legend_low")}
            </span>
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block w-2 h-2" style={{ background: "var(--accent)" }} />
            <span className="text-[var(--ink-2)]">
              {t("pilots.sensitivity.legend_high")}
            </span>
          </span>
        </div>
      </header>

      <div className="space-y-2.5">
        {sorted.map((f, i) => {
          const isTop = i === 0;
          const isHover = hover === i;
          return (
            <FactorRow
              key={i}
              factor={f}
              lang={lang}
              maxAbs={maxAbs}
              isTop={isTop}
              isHover={isHover}
              onHover={(h) => setHover(h ? i : null)}
            />
          );
        })}
      </div>

      <footer className="mt-4 pt-3 border-t border-[var(--hairline)] text-[11px] font-mono text-[var(--ink-3)] leading-relaxed">
        {t("pilots.sensitivity.top_driver", {
          factor: pickFactor(sorted[0], lang),
          pct: Math.max(Math.abs(sorted[0].low_swing_pct), Math.abs(sorted[0].high_swing_pct)).toFixed(0),
        })}
      </footer>
    </section>
  );
}

function FactorRow({
  factor,
  lang,
  maxAbs,
  isTop,
  isHover,
  onHover,
}: {
  factor: Factor;
  lang: string;
  maxAbs: number;
  isTop: boolean;
  isHover: boolean;
  onHover: (h: boolean) => void;
}) {
  const lowPct = (Math.abs(factor.low_swing_pct) / maxAbs) * 50;   // 0..50% of row width
  const highPct = (Math.abs(factor.high_swing_pct) / maxAbs) * 50;
  return (
    <div
      className="grid grid-cols-[1fr] gap-1 cursor-default"
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
    >
      {/* Label row */}
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        <span
          className={isTop ? "text-[var(--ink)]" : "text-[var(--ink-2)]"}
        >
          {isTop && <span className="text-[var(--accent-2)] mr-1">▸</span>}
          {pickFactor(factor, lang)}
        </span>
        <span className="font-mono text-[11px] text-[var(--ink-3)] tabular-nums shrink-0">
          ±{Math.max(Math.abs(factor.low_swing_pct), Math.abs(factor.high_swing_pct)).toFixed(0)}%
        </span>
      </div>
      {/* Bar row */}
      <div
        className="relative h-5 rounded-[2px] border border-[var(--hairline)]"
        style={{ background: isHover ? "var(--bg-soft)" : "transparent", transition: "background 120ms" }}
      >
        {/* center axis */}
        <div
          aria-hidden
          className="absolute top-0 bottom-0 w-px"
          style={{ left: "50%", background: "var(--ink-dim)" }}
        />
        {/* low (left) bar */}
        <div
          className="absolute top-0 bottom-0"
          style={{
            right: "50%",
            width: `${lowPct}%`,
            background: "var(--bad-soft)",
            borderRight: "1px solid var(--bad)",
            borderLeft: "1px solid var(--bad)",
          }}
        />
        {/* low value label */}
        <span
          className="absolute top-1/2 -translate-y-1/2 font-mono text-[10px] tabular-nums text-[var(--bad)] whitespace-nowrap"
          style={{ right: `calc(50% + ${lowPct}% + 4px)` }}
        >
          {factor.low_swing_pct.toFixed(0)}%
        </span>
        {/* high (right) bar */}
        <div
          className="absolute top-0 bottom-0"
          style={{
            left: "50%",
            width: `${highPct}%`,
            background: "var(--accent-soft)",
            borderLeft: "1px solid var(--accent)",
            borderRight: "1px solid var(--accent)",
          }}
        />
        {/* high value label */}
        <span
          className="absolute top-1/2 -translate-y-1/2 font-mono text-[10px] tabular-nums text-[var(--accent)] whitespace-nowrap"
          style={{ left: `calc(50% + ${highPct}% + 4px)` }}
        >
          +{factor.high_swing_pct.toFixed(0)}%
        </span>
      </div>
    </div>
  );
}

/**
 * Three-language factor label. A two-way `lang === "en" ? _en : _es` ternary
 * makes Portuguese structurally unreachable; resolve en → pt → es instead,
 * always falling back to Spanish.
 */
function pickFactor(f: Factor, lang: string): string {
  const rec = f as unknown as Record<string, unknown>;
  const pt = rec.factor_pt;
  if (lang === "en" && f.factor_en) return f.factor_en;
  if (lang === "pt" && typeof pt === "string" && pt) return pt;
  return f.factor_es;
}
