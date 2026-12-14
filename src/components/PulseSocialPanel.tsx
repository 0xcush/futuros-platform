import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { useLang, useT } from "@/i18n/I18nProvider";
import { paramName, pickSuffixed } from "@/lib/localize-geo";
import { useAtlasStore } from "@/store/atlasStore";
import {
  useSocialRollup, sentimentColor, sentimentKey, directionGlyph, directionColor, fmtVolume,
} from "@/lib/social-trends";
import type { SocialRollup, TrendTopic, TrendDirection } from "@/types/trends";

/**
 * PulseSocialPanel — the "Pulso social" block for the country and state overview
 * panes. Country mode shows rising topics, per-parameter pulse and the state
 * hot-list. State mode (focusStateCode) leads with this state's share of national
 * mentions, then shows the national topics/pillars under a "nivel nacional" tag.
 *
 * All figures are DERIVED aggregates over cited social posts (see /metodologia);
 * empty/loading states are tasteful, never broken.
 */
export function PulseSocialPanel({ iso, focusStateCode }: { iso: string; focusStateCode?: string }) {
  const t = useT();
  const { lang } = useLang();
  const { rollup, loaded } = useSocialRollup(iso);

  if (!loaded) return <div className="kicker text-[var(--ink-3)]">{t("pulse.loading")}</div>;
  if (!rollup || !rollup.by_pillar.length) {
    return (
      <div className="border border-[var(--hairline)] px-3 py-4 bg-[var(--paper)]">
        <div className="text-[13px] text-[var(--ink-2)]">{t("pulse.none")}</div>
        <div className="kicker text-[var(--ink-3)] mt-1">{t("pulse.none.hint")}</div>
      </div>
    );
  }

  const sentKey = sentimentKey(rollup.mean_sentiment);
  const focusState = focusStateCode ? rollup.adm1.find((a) => a.code === focusStateCode) : undefined;
  const focusRank = focusState ? rollup.adm1.findIndex((a) => a.code === focusStateCode) + 1 : 0;

  return (
    <div className="space-y-4">
      {/* Header strip */}
      <div className="border border-[var(--hairline)] bg-[var(--paper)] px-3 py-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[12px]">
        <Stat label={t("pulse.total")} value={fmtVolume(rollup.total_volume)} mono />
        <div>
          <div className="kicker text-[var(--ink-2)]">{t("pulse.sentiment")}</div>
          <div className="mt-0.5 flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full" style={{ background: sentimentColor(rollup.mean_sentiment) }} />
            <span className="text-[var(--ink)]" style={{ color: sentimentColor(rollup.mean_sentiment) }}>
              {t(`pulse.sentiment.${sentKey}`)}
            </span>
          </div>
        </div>
        <Stat label={t("pulse.platforms")} value={(rollup.platforms.length ? rollup.platforms : ["—"]).join(" · ")} />
        <div>
          <div className="kicker text-[var(--ink-2)]" title={t("pulse.method.tip")}>{t("pulse.window", { days: rollup.window_days })}</div>
          <Link to="/pulso" className="text-[12px] text-[var(--accent)] hover:underline mt-0.5 inline-block">
            {t("pulse.see_all")}
          </Link>
        </div>
      </div>

      {/* State focus banner */}
      {focusStateCode && (
        <div className="border-l-2 pl-3 py-1" style={{ borderColor: focusState ? "var(--accent)" : "var(--hairline)" }}>
          {focusState ? (
            <p className="text-[13px] text-[var(--ink-2)]">
              <span className="text-[var(--ink)] font-medium">{focusState.name}</span>{" · "}
              {t("pulse.state.share", { pct: Math.round(focusState.share * 100) })}{" · "}
              <span className="text-[var(--ink-3)]">{t("pulse.state.rank", { n: focusRank, total: rollup.adm1.length })}</span>
            </p>
          ) : (
            <p className="text-[12px] text-[var(--ink-3)]">{t("pulse.state.absent")}</p>
          )}
        </div>
      )}

      {/* Rising topics */}
      <div>
        <div className="flex items-baseline justify-between">
          <div className="kicker text-[var(--ink-2)] mb-2">{t("pulse.topics.title")}</div>
          {focusStateCode && <NationalTag t={t} />}
        </div>
        {rollup.top_topics.length ? (
          <ul className="divide-y divide-[var(--hairline)] border-y border-[var(--hairline)]">
            {rollup.top_topics.slice(0, 6).map((tp) => (
              <TopicRow key={tp.id} topic={tp} lang={lang} t={t} />
            ))}
          </ul>
        ) : (
          <div className="kicker text-[var(--ink-3)] py-2">{t("pulse.topics.none")}</div>
        )}
      </div>

      {/* Per-parameter pulse */}
      <div>
        <div className="flex items-baseline justify-between">
          <div className="kicker text-[var(--ink-2)] mb-2">{t("pulse.pillars.title")}</div>
          {focusStateCode && <NationalTag t={t} />}
        </div>
        <PillarPulse rollup={rollup} lang={lang} />
      </div>

      {/* State hot-list (country mode only) */}
      {!focusStateCode && (
        <div>
          <div className="kicker text-[var(--ink-2)] mb-2" title={t("pulse.states.note")}>{t("pulse.states.title")}</div>
          <StateHotList rollup={rollup} iso={iso} />
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="kicker text-[var(--ink-2)]">{label}</div>
      <div
        className={`mt-0.5 truncate leading-none tracking-tight ${
          mono
            ? "font-mono text-[22px] tabular-nums text-[var(--ink)]"
            : "text-[16px] text-[var(--ink)]"
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function NationalTag({ t }: { t: (k: string) => string }) {
  return (
    <span
      className="font-mono text-[9px] tracking-[0.08em] uppercase rounded-[2px] px-1.5 py-[1px]"
      style={{ color: "var(--ink-3)", background: "color-mix(in srgb, var(--ink-3) 8%, transparent)", border: "1px solid var(--hairline)" }}
    >
      {t("pulse.national_tag")}
    </span>
  );
}

function dirLabel(d: TrendDirection, t: (k: string) => string): string {
  return t(d === "rising" ? "pulse.rising" : d === "falling" ? "pulse.falling" : "pulse.flat");
}

function TopicRow({ topic, lang, t }: { topic: TrendTopic & { parameter: string }; lang: "es" | "en" | "pt"; t: (k: string) => string }) {
  // Three-way, ES-fallback: the old ternary handed PT the ES label with no path to
  // label_pt. pickSuffixed picks _en/_pt when present, else label_es; label_en is the
  // last resort so a topic row is never blank.
  const label = pickSuffixed(topic, "label", lang) || topic.label_en;
  return (
    <li className="py-2 px-1">
      <div className="grid grid-cols-[16px_1fr_auto] gap-2 items-baseline">
        <span className="font-mono text-[11px]" style={{ color: directionColor(topic.trend) }} title={dirLabel(topic.trend, t)}>
          {directionGlyph(topic.trend)}
        </span>
        <div className="min-w-0">
          <span className="text-[14px] text-[var(--ink)]">{label}</span>
          <span className="kicker text-[var(--accent)] ml-2">{paramName(topic.parameter, lang)}</span>
        </div>
        <span className="font-mono text-[14px] tabular-nums text-[var(--ink-2)]">{fmtVolume(topic.volume)}</span>
      </div>
      {topic.sample_posts.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 pl-[18px]">
          {topic.sample_posts.slice(0, 2).map((p, i) => (
            <a
              key={i}
              href={p.url}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-[var(--ink-2)] hover:text-[var(--accent)] hover:underline truncate max-w-[260px]"
              title={`${p.source} · ${p.title}`}
            >
              ↗ {p.source}
            </a>
          ))}
        </div>
      )}
    </li>
  );
}

function PillarPulse({ rollup, lang }: { rollup: SocialRollup; lang: "es" | "en" | "pt" }) {
  const toggleParameter = useAtlasStore((s) => s.toggleParameter);
  const max = useMemo(() => Math.max(1, ...rollup.by_pillar.map((p) => p.volume)), [rollup]);
  return (
    <ul className="space-y-px">
      {rollup.by_pillar.map((p) => {
        const w = Math.max(2, Math.round((p.volume / max) * 100));
        return (
          <li key={p.parameter}>
            <button
              type="button"
              onClick={() => toggleParameter(p.parameter)}
              className="w-full text-left grid grid-cols-[1fr_auto] gap-2 items-center px-1 py-1 hover:bg-[var(--paper-2)] transition-colors"
            >
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="text-[13px] text-[var(--ink)] truncate">{paramName(p.parameter, lang)}</span>
                  <span className="font-mono text-[10px]" style={{ color: directionColor(p.trend) }}>{directionGlyph(p.trend)}</span>
                </div>
                <div className="mt-1 h-[4px] bg-[var(--hairline)]">
                  <div className="h-full" style={{ width: `${w}%`, background: sentimentColor(p.mean_sentiment) }} />
                </div>
              </div>
              <span className="font-mono text-[14px] tabular-nums text-[var(--ink-2)] shrink-0">{fmtVolume(p.volume)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function StateHotList({ rollup, iso }: { rollup: SocialRollup; iso: string }) {
  const t = useT();
  const top = rollup.adm1.slice(0, 8);
  const max = Math.max(1, ...top.map((a) => a.volume));
  if (!top.length) return <div className="kicker text-[var(--ink-3)] py-2">{t("pulse.states.none")}</div>;
  return (
    <ul className="divide-y divide-[var(--hairline)] border-y border-[var(--hairline)]">
      {top.map((a) => {
        const w = Math.max(2, Math.round((a.volume / max) * 100));
        return (
          <li key={a.code} className="grid grid-cols-[1fr_70px_auto] gap-2 items-center px-1 py-1.5">
            <Link
              to="/atlas"
              search={{ country: iso, state: a.code } as never}
              className="text-[13px] text-[var(--ink)] hover:text-[var(--accent)] truncate"
            >
              {a.name}
            </Link>
            <div className="h-[4px] bg-[var(--hairline)]">
              <div className="h-full" style={{ width: `${w}%`, background: "var(--accent)" }} />
            </div>
            <span className="font-mono text-[11px] tabular-nums text-[var(--ink-2)] text-right">{Math.round(a.share * 100)}%</span>
          </li>
        );
      })}
    </ul>
  );
}
