import { Fragment } from "react";
import { useLang, useT } from "@/i18n/I18nProvider";
import { useSocialRollup, fmtVolume, sentimentColor, sentimentKey } from "@/lib/social-trends";
import { useCivic, climateColor, fmtGoldstein } from "@/lib/civic";
import { useAttention, fmtViews } from "@/lib/attention";
import { pickSuffixed } from "@/lib/localize-geo";

/**
 * PulseSnapshot — one-glance highlights across the three pulse feeds
 * (attention / civic / press). Each row carries a real figure from its layer
 * so the strip is data-forward, not a label column with empty middle space.
 */
export function PulseSnapshot({ iso }: { iso: string }) {
  const t = useT();
  const { lang } = useLang();
  const { rollup } = useSocialRollup(iso);
  const { civic } = useCivic(iso);
  const { attn } = useAttention(iso);

  const topics = (rollup?.top_topics ?? [])
    .map((tp) => pickSuffixed(tp, "label", lang) || tp.label_en)
    .filter(Boolean)
    .slice(0, 3);
  const figures = (attn?.figures ?? []).slice(0, 2);
  const climateReady = Boolean(civic && civic.climate_sufficient);

  if (!topics.length && !figures.length && !climateReady) return null;

  return (
    <div className="border border-[var(--hairline)] bg-[var(--paper)]">
      <div className="kicker text-[var(--ink-2)] px-3 py-2 border-b border-[var(--hairline)]">
        {t("pulse.snapshot")}
      </div>
      <ul className="divide-y divide-[var(--hairline)]">
        {figures.length > 0 && attn && (
          <FeedRow
            label={t("pulse.snapshot.attention")}
            value={fmtViews(attn.total_views)}
            unit={t("pulse.attn.views")}
            detail={<Dotted items={figures.map((f) => f.name)} />}
          />
        )}
        {climateReady && civic && (
          <FeedRow
            label={t("pulse.snapshot.civic")}
            value={fmtGoldstein(civic.climate_index)}
            valueColor={climateColor(civic.climate_index)}
            unit={t(`pulse.civic.climate.${civic.climate_label}`)}
            detail={
              <span className="font-mono tabular-nums text-[var(--ink-2)]">
                {civic.protest_events} {t("pulse.civic.protest")}
                <span className="text-[var(--ink-3)] px-1.5" aria-hidden>·</span>
                {civic.unrest_events} {t("pulse.civic.unrest")}
              </span>
            }
          />
        )}
        {topics.length > 0 && rollup && (
          <FeedRow
            label={t("pulse.snapshot.press")}
            value={fmtVolume(rollup.total_volume)}
            valueColor={sentimentColor(rollup.mean_sentiment)}
            unit={t(`pulse.sentiment.${sentimentKey(rollup.mean_sentiment)}`)}
            detail={<Dotted items={topics} />}
          />
        )}
      </ul>
    </div>
  );
}

function FeedRow({
  label,
  value,
  unit,
  detail,
  valueColor,
}: {
  label: string;
  value: string;
  unit: string;
  detail: React.ReactNode;
  valueColor?: string;
}) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 items-center px-3 py-2.5">
      <div className="min-w-0">
        <div className="kicker text-[var(--ink-3)]">{label}</div>
        <div className="text-[14px] text-[var(--ink)] leading-snug mt-0.5 truncate">{detail}</div>
      </div>
      <div className="text-right shrink-0">
        <div
          className="font-mono text-[22px] tabular-nums leading-none tracking-tight"
          style={{ color: valueColor ?? "var(--ink)" }}
        >
          {value}
        </div>
        <div className="kicker text-[var(--ink-3)] mt-1">{unit}</div>
      </div>
    </li>
  );
}

function Dotted({ items }: { items: string[] }) {
  return (
    <>
      {items.map((it, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <span className="text-[var(--ink-3)] px-1.5" aria-hidden>
              ·
            </span>
          )}
          {it}
        </Fragment>
      ))}
    </>
  );
}
