import { useEffect, useState } from "react";
import { useLang, useT } from "@/i18n/I18nProvider";
import { useCitations } from "./citations/CitationDrawer";
import { CiteRef } from "./citations/CiteRef";
import { MarkdownWithCitations } from "./citations/CitationChip";
import type { Citation } from "@/types/parameter";

/**
 * StateHistory — the subnational twin of CountryHistory. Renders a cited
 * developmental snapshot (founding → today) for one ADM1 unit: a short arc,
 * a cited narrative, and a chronological timeline of pivotal moments.
 *
 * Content lives in `public/data/state-history/{ISO3}-{code}.json` (keyed by the
 * same iso + ADM1 code the atlas selects with). Historical sources are external
 * references (encyclopedias, state archives, statistics offices), registered on
 * load under `web-<iso>-<code>-…` ids so the platform CiteRef chips resolve to
 * the real publisher + link.
 */

interface HistoryEvent {
  year: number | string;
  era_es?: string; era_en?: string; era_pt?: string;
  title_es: string; title_en?: string; title_pt?: string;
  note_es?: string; note_en?: string; note_pt?: string;
  cite?: string;
}

interface StateHistoryPayload {
  iso3: string;
  state_code?: string;
  state_name?: string;
  updated?: string;
  arc_es?: string; arc_en?: string; arc_pt?: string;
  narrative_md_es: string; narrative_md_en?: string; narrative_md_pt?: string;
  events: HistoryEvent[];
  citations: Citation[];
}

function pick(lang: string, es: string | undefined, en?: string, pt?: string): string {
  return ((lang === "en" && en) || (lang === "pt" && pt) || es || en || pt || "") as string;
}


/** Prose paragraph with inline `[[cite:ID]]` tokens attached to the cited
 *  span. One shared implementation for every cited-prose surface — see
 *  `MarkdownWithCitations`. */
function HistoryProse({ source }: { source: string }) {
  return <MarkdownWithCitations source={source} />;
}

export function StateHistory({ iso, stateCode }: { iso: string; stateCode: string }) {
  const { lang } = useLang();
  const t = useT();
  const { registerCitations } = useCitations();
  const [payload, setPayload] = useState<StateHistoryPayload | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "empty">("loading");

  useEffect(() => {
    let alive = true;
    setState("loading");
    setPayload(null);
    fetch(`/data/state-history/${iso}-${stateCode}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("404"))))
      .then((data: StateHistoryPayload) => {
        if (!alive) return;
        if (Array.isArray(data.citations)) registerCitations(data.citations);
        setPayload(data);
        setState("ready");
      })
      .catch(() => {
        if (alive) setState("empty");
      });
    return () => {
      alive = false;
    };
  }, [iso, stateCode, registerCitations]);

  if (state === "loading") {
    return <div className="kicker text-[var(--ink-3)]">{t("components-CountryOverviewSection.loading")}</div>;
  }
  if (state === "empty" || !payload) {
    return (
      <div className="kicker text-[var(--ink-3)]">
        {t("components-CountryOverviewSection.history_in_prep")}
      </div>
    );
  }

  const arc = pick(lang, payload.arc_es, payload.arc_en, payload.arc_pt);
  const narrative = pick(lang, payload.narrative_md_es, payload.narrative_md_en, payload.narrative_md_pt);
  const paragraphs = narrative.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const events = [...payload.events].sort((a, b) => Number(a.year) - Number(b.year));

  return (
    <div className="space-y-4">
      {arc && (
        <p className="text-[13px] leading-relaxed text-[var(--ink-2)] border-l-2 border-[var(--accent)]/50 pl-3">
          {arc}
        </p>
      )}

      {paragraphs.length > 0 && (
        <div className="space-y-2">
          {paragraphs.map((p, i) => (
            <HistoryProse key={i} source={p} />
          ))}
        </div>
      )}

      {events.length > 0 && (
        <div className="pt-1">
          <div className="kicker text-[var(--ink-3)] mb-3">
            {t("components-CountryOverviewSection.chronology_milestones")}
          </div>
          <ol className="relative border-l border-[var(--hairline)] ml-2 space-y-4">
            {events.map((e, i) => {
              const era = pick(lang, e.era_es, e.era_en, e.era_pt);
              const title = pick(lang, e.title_es, e.title_en, e.title_pt);
              const note = pick(lang, e.note_es, e.note_en, e.note_pt);
              return (
                <li key={i} className="pl-5 relative">
                  <span
                    className="absolute -left-[5px] top-[6px] w-2.5 h-2.5 rounded-full bg-[var(--paper)] border border-[var(--accent)]/60"
                    aria-hidden
                  />
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <time className="font-mono text-[11px] text-[var(--ink)] tracking-wider tabular-nums">
                      {e.cite ? (
                        <CiteRef id={e.cite} figure={{ value: String(e.year) }}>{e.year}</CiteRef>
                      ) : (
                        e.year
                      )}
                    </time>
                    {era && <span className="kicker text-[var(--ink-3)]">{era}</span>}
                  </div>
                  <h4 className="text-[13px] text-[var(--ink)] font-medium leading-snug mt-0.5">
                    {title}
                  </h4>
                  {note && (
                    <p className="text-[12px] text-[var(--ink-2)] leading-relaxed mt-0.5">{note}</p>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
