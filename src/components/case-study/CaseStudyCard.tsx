import { Link } from "@tanstack/react-router";
import type { CaseStudyIndex } from "@/types/case-study";
import { paramBySlug } from "@/data/parameters";
import { useT, useLang } from "@/i18n/I18nProvider";
import { countryName, paramShort, pickLocalized } from "@/lib/localize-geo";

type CardCase = CaseStudyIndex["cases"][number];

const OUTCOME_TONE: Record<CardCase["outcome"], string> = {
  positivo: "text-[var(--accent)]",
  mixto: "text-[var(--warn)]",
  negativo: "text-[var(--bad,#b3251f)]",
};

const OUTCOME_LABEL_KEY: Record<CardCase["outcome"], string> = {
  positivo: "components-case-study.outcome_positivo",
  mixto: "components-case-study.outcome_mixto",
  negativo: "components-case-study.outcome_negativo",
};

export function CaseStudyCard({ c, fromTab }: { c: CardCase; fromTab?: string }) {
  const t = useT();
  const { lang } = useLang();
  const yearLabel = c.year_end ? `${c.year_start}–${c.year_end}` : `${c.year_start}–`;
  // The case index carries only an ES `geography.label`. For the 25 registry
  // countries the exonym lives in src/data/geographies.ts, so resolve through
  // countryName in EN/PT and fall back to the ES label (non-LATAM benchmarks
  // such as EST/KOR/DNK are not in the registry). ES output is untouched.
  const geoLabel =
    lang === "es"
      ? c.geography.label
      : countryName(c.geography.iso3, lang) || c.geography.label;
  return (
    <Link
      to="/casos/$slug"
      params={{ slug: c.slug }}
      search={fromTab ? { from: fromTab } : undefined}
      className="tap-bounce block border border-[var(--hairline)] bg-[var(--paper)] hover:border-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors"
    >
      <div className="aspect-[16/9] bg-[var(--bg-2)] border-b border-[var(--hairline)] flex items-center justify-center">
        <div className="text-[var(--ink-3)] text-xs font-mono">
          {c.photo_placeholder ?? `${geoLabel} · ${c.year_start}`}
        </div>
      </div>
      <div className="p-3 space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className="kicker text-[var(--ink-3)]">
            {geoLabel} · {yearLabel}
          </span>
          <span className={`kicker ${OUTCOME_TONE[c.outcome]}`}>
            {t(OUTCOME_LABEL_KEY[c.outcome])}
          </span>
        </div>
        <h3 className="text-[var(--ink)] text-base font-medium tracking-tight leading-snug">
          {pickLocalized(c, "name", lang)}
        </h3>
        <p className="text-xs text-[var(--ink-2)] leading-relaxed line-clamp-2">{pickLocalized(c, "one_liner", lang)}</p>
        {c.outcome_metrics.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {c.outcome_metrics.slice(0, 2).map((m, i) => (
              <span
                key={i}
                className="font-mono text-[10px] px-1.5 py-0.5 border border-[var(--hairline)] text-[var(--ink-2)]"
                title={pickLocalized(m, "label", lang)}
              >
                {m.value}
              </span>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {c.parameters.map((p) => {
            const pm = paramBySlug(p);
            return (
              <span
                key={p}
                className="kicker text-[var(--ink-3)] border border-[var(--hairline)] px-1.5 py-0.5"
              >
                {pm?.icon} {paramShort(p, lang) || p}
              </span>
            );
          })}
        </div>
        <div className="pt-1 text-xs text-[var(--accent)]">
          {t("components-case-study.read_case")}
        </div>
      </div>
    </Link>
  );
}
