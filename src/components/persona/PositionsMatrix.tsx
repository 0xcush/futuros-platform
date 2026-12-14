import type { StatedPosition, Sentiment } from "@/types/persona-profile";
import { PARAMETERS } from "@/data/parameters";
import { paramName } from "@/lib/localize-geo";
import { useLang, useT } from "@/i18n/I18nProvider";

interface Props {
  positions: StatedPosition[];
}

const SENTIMENT_TONE: Record<Sentiment, string> = {
  favorable: "bg-[var(--accent)]/10 text-[var(--accent)] border-[var(--accent)]/50",
  neutral: "bg-[var(--paper-2)] text-[var(--ink-2)] border-[var(--hairline)]",
  skeptical: "bg-[var(--warn)]/10 text-[var(--warn)] border-[var(--warn)]/40",
  unknown: "bg-[var(--paper-2)] text-[var(--ink-3)] border-[var(--hairline)] border-dashed",
};

const SENTIMENT_LABEL_KEY: Record<Sentiment, string> = {
  favorable: "sentiment_favorable",
  neutral: "sentiment_neutral",
  skeptical: "sentiment_skeptical",
  unknown: "sentiment_unknown",
};

export function PositionsMatrix({ positions }: Props) {
  const t = useT();
  const { lang } = useLang();
  const byParam = new Map(positions.map((p) => [p.parameter, p]));

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
      {PARAMETERS.map((param) => {
        const pos = byParam.get(param.slug);
        const sentiment: Sentiment = pos?.sentiment ?? "unknown";

        return (
          <div
            key={param.slug}
            className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3"
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[var(--accent)] text-sm">{param.icon}</span>
                <span className="text-[12px] font-medium text-[var(--ink)] truncate">
                  {paramName(param.slug, lang)}
                </span>
              </div>
              <span
                className={`shrink-0 px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider border rounded-[2px] ${SENTIMENT_TONE[sentiment]}`}
              >
                {t(`components-persona-PositionsMatrix.${SENTIMENT_LABEL_KEY[sentiment]}`)}
              </span>
            </div>
            {pos ? (
              <>
                <p className="text-[12px] text-[var(--ink-2)] leading-snug italic">
                  «{pos.excerpt}»
                </p>
                <p className="mt-1.5 text-[10px] font-mono text-[var(--ink-3)] flex flex-wrap items-center gap-1.5">
                  <span>{pos.source}</span>
                  {pos.date && <span>· {pos.date}</span>}
                  {pos.url && (
                    <a
                      href={pos.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-[var(--accent)] hover:text-[var(--accent-2)]"
                    >
                      ↗
                    </a>
                  )}
                </p>
              </>
            ) : (
              <p className="text-[11px] text-[var(--ink-3)] italic font-mono">
                {t("components-persona-PositionsMatrix.no_public_position")}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
