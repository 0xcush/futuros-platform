import { useEffect, useState } from "react";
import { Block } from "./Block";
import type { DocumentItem, ParameterPayload, SourceTier } from "../../types/parameter";
import { useLang, useT } from "../../i18n/I18nProvider";
import { fetchDocuments } from "../../lib/api";
import { fmtDate } from "../../lib/format";

const FRESH_WINDOW_DAYS = 21;

/** Anglophone geographies whose domestic press is in English — never drop their en items. */
const EN_PRESS_GEOS = new Set(["BLZ", "GUY", "JAM", "TTO"]);

const TIER_META: Record<SourceTier, { labelKey: string; cls: string }> = {
  primary: { labelKey: "tier_oficial", cls: "text-accent border-accent/40" },
  secondary: { labelKey: "tier_prensa", cls: "text-cite border-cite/40" },
  curated: { labelKey: "tier_curado", cls: "text-warn border-warn/40" },
  social: { labelKey: "tier_redes", cls: "text-ink-dim border-line-soft" },
};

export function NewsfeedBlock({ payload }: { payload: ParameterPayload }) {
  const t = useT();
  const { lang } = useLang();
  const [items, setItems] = useState<DocumentItem[]>([]);
  const [stale, setStale] = useState(false); // no item inside the fresh window → showing latest available, dated
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchDocuments(payload.parameter, payload.geography_id).then((all) => {
      if (cancelled) return;
      const cutoff = Date.now() - FRESH_WINDOW_DAYS * 24 * 60 * 60 * 1000;
      const pool = all.filter(
        // ES-primary UI: keep es + pt. Keep en too where the domestic press writes in English.
        (n) => n.lang !== "en" || EN_PRESS_GEOS.has(payload.geography_id),
      );
      // Newest first; within the same day, prefer official (primary) sources.
      const byDateThenTier = (a: DocumentItem, b: DocumentItem) => {
        const date = (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0);
        if (date !== 0) return date;
        return tierRank(a.source_tier) - tierRank(b.source_tier);
      };
      const fresh = pool
        .filter((n) => {
          if (!n.date) return false;
          const ts = Date.parse(n.date);
          return Number.isFinite(ts) && ts >= cutoff;
        })
        .sort(byDateThenTier)
        .slice(0, 10);
      if (fresh.length > 0) {
        setItems(fresh);
        setStale(false);
      } else {
        // Nothing inside the window: show the latest dated items instead of an empty
        // feed that implies there is no coverage. Each row carries its own date.
        const latest = pool
          .filter((n) => n.date && Number.isFinite(Date.parse(n.date)))
          .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
          .slice(0, 6);
        setItems(latest);
        setStale(latest.length > 0);
      }
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [payload.parameter, payload.geography_id]);

  return (
    <Block
      title={t("block.news.title")}
      right={loading ? <span className="text-xs text-ink-dim font-mono">{t("common.loading")}</span> : null}
    >
      {items.length === 0 && !loading ? (
        <div className="text-xs text-ink-mute">{t("block.news.empty")}</div>
      ) : (
        <>
        {stale && items.length > 0 && (
          <div className="text-[10px] text-ink-dim font-mono mb-2">
            {t("components-blocks-NewsfeedBlock.stale_note", { days: FRESH_WINDOW_DAYS, date: fmtDate(items[0].date, lang) })}
          </div>
        )}
        <ul className="divide-y divide-line-soft">
          {items.map((n) => {
            const tier = TIER_META[n.source_tier] ?? TIER_META.secondary;
            const tierLabel = t(`components-blocks-NewsfeedBlock.${tier.labelKey}`);
            return (
              <li key={n.id} className="py-3 grid grid-cols-[80px_1fr_auto] gap-3 text-xs">
                <div className="text-ink-dim font-mono whitespace-nowrap">{fmtDate(n.date, lang)}</div>
                <div>
                  <a href={n.url} target="_blank" rel="noreferrer" className="text-ink hover:text-accent leading-snug">
                    {n.title}
                  </a>
                  <div className="text-ink-mute mt-0.5 line-clamp-2">{n.snippet}</div>
                  <div className="text-ink-dim mt-1 font-mono flex flex-wrap items-center gap-2">
                    <span
                      className={`uppercase tracking-wider text-[9px] border rounded-[2px] px-1 py-0.5 ${tier.cls}`}
                      title={t("components-blocks-NewsfeedBlock.source_tooltip", { tier: tierLabel, provider: n.provider })}
                    >
                      {tierLabel}
                    </span>
                    <span>{n.source}</span>
                    <span>·</span>
                    <span className="text-cite">@{n.geography_id}</span>
                  </div>
                </div>
                <a href={n.url} target="_blank" rel="noreferrer" className="text-cite hover:underline self-start">↗</a>
              </li>
            );
          })}
        </ul>
        </>
      )}
    </Block>
  );
}

function tierRank(t: SourceTier): number {
  return t === "primary" ? 0 : t === "secondary" ? 1 : t === "curated" ? 2 : 3;
}
