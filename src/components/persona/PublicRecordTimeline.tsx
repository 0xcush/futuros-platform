import type { PublicRecordEvent } from "@/types/persona-profile";
import { ChartRange } from "@/components/charts/ChartRange";
import { formatDateRange } from "@/lib/chart-range";
import { paramAbbrev } from "@/lib/localize-geo";
import { useLang, useT } from "@/i18n/I18nProvider";

interface Props {
  events: PublicRecordEvent[];
}

const KIND_GLYPH: Record<string, string> = {
  speech: "◉",
  "op-ed": "✎",
  vote: "✓",
  hire: "+",
  resignation: "−",
  social: "✦",
  interview: "❝",
  press: "▤",
  policy: "§",
  appointment: "◇",
};

const KIND_LABEL_KEY: Record<string, string> = {
  speech: "kind_speech",
  "op-ed": "kind_op_ed",
  vote: "kind_vote",
  hire: "kind_hire",
  resignation: "kind_resignation",
  social: "kind_social",
  interview: "kind_interview",
  press: "kind_press",
  policy: "kind_policy",
  appointment: "kind_appointment",
};

export function PublicRecordTimeline({ events }: Props) {
  const t = useT();
  const { lang } = useLang();
  const sorted = [...events].sort((a, b) => (b.date > a.date ? 1 : -1));

  if (!sorted.length) {
    return (
      <p className="text-[var(--ink-3)] text-sm italic">
        {t("components-persona-PublicRecordTimeline.empty_state")}
      </p>
    );
  }

  return (
    <>
    <div className="mb-3">
      <ChartRange
        range={formatDateRange(sorted.map((e) => e.date))}
        prefix={t("components-persona-PublicRecordTimeline.range_prefix", { count: sorted.length })}
      />
    </div>
    <ol className="relative border-l border-[var(--hairline)] ml-2 space-y-5">
      {sorted.map((e, i) => (
        <li key={i} className="pl-5 relative">
          <span
            className="absolute -left-[7px] top-1 w-3 h-3 rounded-full bg-[var(--paper)] border border-[var(--accent)]/60 flex items-center justify-center text-[8px] text-[var(--accent)]"
            aria-hidden
          >
            {KIND_GLYPH[e.kind] ?? "·"}
          </span>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <time className="font-mono text-[11px] text-[var(--ink-3)] tracking-wider">
              {e.date}
            </time>
            <span className="kicker">
              {KIND_LABEL_KEY[e.kind]
                ? t(`components-persona-PublicRecordTimeline.${KIND_LABEL_KEY[e.kind]}`)
                : e.kind}
            </span>
          </div>
          <h4 className="text-[var(--ink)] font-medium leading-snug mt-0.5">
            {e.title}
          </h4>
          {e.excerpt && (
            <p className="text-[13px] text-[var(--ink-2)] leading-relaxed mt-1">
              {e.excerpt}
            </p>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] font-mono text-[var(--ink-3)]">
            <span>{t("components-persona-PublicRecordTimeline.source_label", { source: e.source })}</span>
            {e.url && (
              <a
                href={e.url}
                target="_blank"
                rel="noreferrer noopener"
                className="text-[var(--accent)] hover:text-[var(--accent-2)] underline-offset-2 hover:underline"
              >
                {t("components-persona-PublicRecordTimeline.link_label")}
              </a>
            )}
            {/* Same defect as the persona card: splitting the slug on its first
                hyphen printed "trabajo" for trabajo-economia. */}
            {e.parameters?.map((p) => (
              <span
                key={p}
                className="px-1.5 py-0.5 bg-[var(--paper-2)] border border-[var(--hairline)] rounded-[2px] whitespace-nowrap"
              >
                {paramAbbrev(p, lang)}
              </span>
            ))}
          </div>
        </li>
      ))}
    </ol>
    </>
  );
}
