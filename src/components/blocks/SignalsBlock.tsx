import { useEffect, useState } from "react";
import { Block } from "./Block";
import type { ParameterPayload, Signal, SignalType } from "../../types/parameter";
import { useLang, useT } from "../../i18n/I18nProvider";
import { fetchSignals } from "../../lib/api";
import { pickSuffixed } from "../../lib/localize-geo";
import { fmtDate } from "../../lib/format";

/**
 * Señales — structured, cited facts, in two lineages the check-signals build
 * gate verifies differently (see docs/plataforma/procedencia#senales):
 *   - the six LLM types, extracted from the document stream, whose figure was
 *     verified verbatim against the sibling source document;
 *   - `earth_obs`, emitted deterministically by bake-earthobs-signals.ts from
 *     machine-readable aggregates (Climate TRACE, INPE DETER/PRODES) with no
 *     model in the path, whose figure was verified verbatim inside its own
 *     claim and whose source_url is the exact GET that produced the value.
 * Either way each links back to a primary source. Complements the raw
 * Newsfeed: news = links, signals = data.
 */

const TYPE_META: Record<SignalType, { key: string; cls: string }> = {
  policy_announcement: { key: "type_policy_announcement", cls: "text-cite border-cite/40" },
  funding: { key: "type_funding", cls: "text-accent border-accent/40" },
  incident: { key: "type_incident", cls: "text-bad border-bad/40" },
  milestone: { key: "type_milestone", cls: "text-accent border-accent/40" },
  risk: { key: "type_risk", cls: "text-warn border-warn/40" },
  contradiction: { key: "type_contradiction", cls: "text-warn border-warn/40" },
  earth_obs: { key: "type_earth_obs", cls: "text-cite border-cite/40" },
};

const SIGNAL_FRESH_DAYS = 21;

export function SignalsBlock({ payload }: { payload: ParameterPayload }) {
  const { lang } = useLang();
  const t = useT();
  const [items, setItems] = useState<Signal[]>([]);
  const [stale, setStale] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchSignals(payload.parameter, payload.geography_id).then((all) => {
      if (cancelled) return;
      // Newest first — a dated signal without a figure still beats an older
      // figure-bearing one for a "what's happening" read.
      const sorted = [...all]
        .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
        .slice(0, 12);
      const cutoff = Date.now() - SIGNAL_FRESH_DAYS * 24 * 60 * 60 * 1000;
      const newest = sorted[0]?.date ? Date.parse(sorted[0].date) : NaN;
      setStale(Number.isFinite(newest) && newest < cutoff);
      setItems(sorted);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [payload.parameter, payload.geography_id]);

  // Render nothing until we know whether signals exist (keeps the page clean
  // for cells with no extracted signals yet).
  if (!loading && items.length === 0) return null;

  const title = t("components-blocks-SignalsBlock.title");
  const subtitle = t("components-blocks-SignalsBlock.subtitle");

  return (
    <Block
      title={title}
      subtitle={subtitle}
      right={loading ? <span className="text-xs text-ink-dim font-mono">…</span> : (
        <span className="text-xs text-ink-dim font-mono">{items.length}</span>
      )}
    >
      {stale && items[0]?.date && (
        <div className="text-[10px] text-ink-dim font-mono mb-2">
          {t("components-blocks-SignalsBlock.stale_note", {
            days: SIGNAL_FRESH_DAYS,
            date: fmtDate(items[0].date, lang),
          })}
        </div>
      )}
      <ul className="space-y-2.5">
        {items.map((s) => {
          const meta = TYPE_META[s.type] ?? TYPE_META.milestone;
          const claim = pickSuffixed(s, "claim", lang);
          return (
            <li key={s.id} className="grid grid-cols-[auto_1fr] gap-2.5 text-xs">
              <span
                className={`shrink-0 uppercase tracking-wider text-[9px] border rounded-[2px] px-1.5 py-0.5 self-start mt-0.5 ${meta.cls}`}
              >
                {t(`components-blocks-SignalsBlock.${meta.key}`)}
              </span>
              <div>
                <div className="text-ink leading-snug">
                  {/* ES only: `figure` is the verbatim quote check-signals matched
                      against the source ("4.154" — Spanish digit grouping), while
                      claim_en/claim_pt already restate the number in the reader's
                      own format. Rendering both glued the two together as
                      "4.154Ecuador recorded 4,154…". */}
                  {/* earth_obs claims embed the figure verbatim (their gate
                      requires it), so prefixing would render it twice. */}
                  {lang === "es" && s.figure && !s.claim_es.includes(s.figure) && (
                    <>
                      <span className="font-mono tabular-nums text-accent">{s.figure}</span>
                      <span className="text-ink-dim mx-1.5" aria-hidden>
                        ·
                      </span>
                    </>
                  )}
                  {claim}
                </div>
                <div className="text-ink-dim mt-1 font-mono flex flex-wrap items-center gap-2">
                  {s.date && <span>{fmtDate(s.date, lang)}</span>}
                  <span>·</span>
                  <a href={s.source_url} target="_blank" rel="noreferrer" className="text-cite hover:underline">
                    {s.source_name} ↗
                  </a>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </Block>
  );
}
