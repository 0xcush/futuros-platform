import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearch } from "@tanstack/react-router";
import type { CaseStudy } from "@/types/case-study";
import { paramBySlug } from "@/data/parameters";
import { COUNTRIES } from "@/data/geographies";
import { useCitations } from "@/components/citations/CitationDrawer";
import { MarkdownWithCitations } from "@/components/citations/CitationChip";
import { Traced } from "@/components/Traced";
import { ReplicabilityScore } from "@/components/case-study/ReplicabilityScore";
import { DecisionMakerMap } from "@/components/case-study/DecisionMakerMap";
import { CitationsBar } from "@/components/case-study/CitationsBar";
import { TopNav } from "@/components/TopNav";
import { PositionCounter } from "@/components/PositionCounter";
import { ListSkeleton } from "@/components/ui/ListSkeleton";
import { useT, useLang } from "@/i18n/I18nProvider";
import { pickLocalized } from "@/lib/localize-geo";

const SECTION_LABELS: Array<{ key: keyof CaseStudy["body"]; labelKey: string }> = [
  { key: "contexto", labelKey: "section_contexto" },
  { key: "intervencion", labelKey: "section_intervencion" },
  { key: "mecanismos", labelKey: "section_mecanismos" },
  { key: "resultados", labelKey: "section_resultados" },
  { key: "lo_que_no_funciono", labelKey: "section_lo_que_no_funciono" },
  { key: "traduccion_latam", labelKey: "section_traduccion_latam" },
];

export function CasoDetailPage() {
  const t = useT();
  const { lang } = useLang();
  const { slug } = useParams({ strict: false }) as { slug: string };
  const search = useSearch({ strict: false }) as { from?: string };
  const { registerCitations } = useCitations();
  const [data, setData] = useState<CaseStudy | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    fetch(`/data/cases/${slug}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<CaseStudy>;
      })
      .then((d) => {
        if (!alive) return;
        setData(d);
        registerCitations(d.citations ?? []);
      })
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, [slug, registerCitations]);

  const fromCountry = useMemo(() => {
    if (!data || !search.from) return null;
    return data.latam_translation.find((t) => t.iso3 === search.from) ?? null;
  }, [data, search.from]);

  if (error) {
    return (
      <Shell>
        <div className="border border-[var(--hairline)] bg-[var(--paper-2)] p-5 text-sm text-[var(--ink-2)]">
          {t("routes-casos-$slug.error_load")} <span className="font-mono">{slug}</span>: {error}
        </div>
      </Shell>
    );
  }
  if (!data) {
    return (
      <Shell>
        <div className="max-w-4xl mx-auto space-y-4">
          <div className="skeleton h-3 w-40" />
          <div className="skeleton h-8 w-3/4" />
          <div className="skeleton h-4 w-2/3" />
          <div className="skeleton aspect-[16/7] w-full" />
          <ListSkeleton rows={8} />
        </div>
      </Shell>
    );
  }

  const yearLabel = data.year_end ? `${data.year_start}–${data.year_end}` : `${data.year_start}–`;

  return (
    <Shell slug={slug}>
      <article className="max-w-4xl mx-auto">
        {/* Header */}
        <header className="mb-6">
          <div className="flex items-baseline gap-2">
            <span className="kicker text-[var(--ink-3)]">{tabLabel(data.tab, t)}</span>
            <span className="kicker text-[var(--ink-3)]">·</span>
            <span className="kicker text-[var(--ink-3)]">
              {data.geography.label} · {yearLabel}
            </span>
          </div>
          <h1 className="text-[var(--ink)] text-3xl font-medium tracking-tight mt-2 leading-tight">
            {pickLocalized(data, "name", lang)}
          </h1>
          <p className="text-base text-[var(--ink-2)] mt-2 leading-relaxed">{pickLocalized(data, "one_liner", lang)}</p>

          <div className="mt-4 flex flex-wrap gap-1.5">
            {data.parameters.map((p) => {
              const pm = paramBySlug(p);
              return (
                <span
                  key={p}
                  className="kicker text-[var(--ink-2)] border border-[var(--hairline)] px-2 py-1"
                >
                  {pm?.icon} {pm?.name ?? p}
                </span>
              );
            })}
            {data.sectors.map((s) => (
              <span
                key={s}
                className="kicker text-[var(--ink-3)] border border-dashed border-[var(--hairline)] px-2 py-1"
              >
                {s}
              </span>
            ))}
          </div>
        </header>

        {/* Source-language notice (case bodies are authored in Spanish) */}
        {lang !== "es" && (
          <div className="mb-6 border-l-2 border-[var(--hairline)] bg-[var(--paper-2)] px-4 py-2.5 text-xs text-[var(--ink-2)] leading-relaxed">
            {t("routes-casos.source_es_notice")}
          </div>
        )}

        {/* Photo placeholder */}
        <div className="aspect-[16/7] bg-[var(--bg-2)] border border-[var(--hairline)] mb-6 flex items-center justify-center">
          <span className="text-[var(--ink-3)] text-xs font-mono">
            {data.photo_placeholder ?? `${data.geography.label} · ${yearLabel}`}
          </span>
        </div>

        {/* Outcome metrics row */}
        {data.outcome_metrics.length > 0 && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-6">
            {data.outcome_metrics.map((m, i) => (
              <div key={i} className="border border-[var(--hairline)] bg-[var(--paper)] p-3">
                <div className="kicker text-[var(--ink-3)]">{m.label}</div>
                <div className="font-mono text-lg text-[var(--accent)] mt-1">
                  <Traced cite={m.citation_id} display={m.value} />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Body sections */}
        <div className="space-y-6">
          {SECTION_LABELS.map(({ key, labelKey }) => (
            <section key={key}>
              <div className="kicker text-[var(--ink-3)] mb-2">
                {t(`routes-casos-$slug.${labelKey}`)}
              </div>
              <div className="prose-sm text-[var(--ink)] leading-relaxed">
                <MarkdownWithCitations source={pickLocalized(data.body, key, lang)} />
              </div>
            </section>
          ))}
        </div>

        {/* From-country callout */}
        {fromCountry && (
          <section className="mt-6 border-l-2 border-[var(--accent)] pl-4 py-2 bg-[var(--paper-2)]">
            <div className="kicker text-[var(--accent)]">
              {t("routes-casos-$slug.specific_translation", {
                country: countryName(fromCountry.iso3),
              })}
            </div>
            <p className="text-sm text-[var(--ink)] mt-1.5 leading-relaxed">
              {fromCountry.what_changes}
            </p>
            <div className="kicker text-[var(--ink-3)] mt-1.5">
              {t("routes-casos-$slug.feasibility_dot", { value: fromCountry.feasibility })}
            </div>
          </section>
        )}

        {/* LATAM translation matrix (always visible) */}
        {data.latam_translation.length > 0 && (
          <section className="mt-6">
            <div className="kicker text-[var(--ink-3)] mb-2">
              {t("routes-casos-$slug.translation_matrix")}
            </div>
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {data.latam_translation.map((row) => (
                <li
                  key={row.iso3}
                  className="border border-[var(--hairline)] bg-[var(--paper)] p-3 text-sm"
                >
                  <div className="flex items-baseline justify-between">
                    <span className="text-[var(--ink)] font-medium">{countryName(row.iso3)}</span>
                    <span className="kicker text-[var(--ink-3)]">
                      {t("routes-casos-$slug.feasibility_plain", { value: row.feasibility })}
                    </span>
                  </div>
                  <p className="text-[var(--ink-2)] mt-1 leading-relaxed text-xs">
                    {row.what_changes}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Replicability + Decision-maker map */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-3">
          <ReplicabilityScore
            score={data.replicability.score}
            rationale={data.replicability.rationale}
          />
          <DecisionMakerMap nodes={data.decision_makers} />
        </div>

        {/* Linked pilot templates */}
        {data.linked_pilot_templates.length > 0 && (
          <section className="mt-6">
            <div className="kicker text-[var(--ink-3)] mb-2">
              {t("routes-casos-$slug.linked_pilot_templates")}
            </div>
            <ul className="flex flex-wrap gap-2">
              {data.linked_pilot_templates.map((p) => (
                <li
                  key={p}
                  className="border border-[var(--hairline)] bg-[var(--paper)] px-3 py-1.5 text-xs text-[var(--ink-2)]"
                >
                  <span className="font-mono text-[10px] text-[var(--accent)]">▶</span> {p}
                </li>
              ))}
            </ul>
            <p className="kicker text-[var(--ink-3)] mt-1.5">
              {t("routes-casos-$slug.pilot_templates_note")}
            </p>
          </section>
        )}

        {/* Position-counter pairs (1–3 surface here) */}
        {data.position_pair_ids.length > 0 && (
          <section className="mt-8">
            <div className="kicker text-[var(--ink-3)] mb-2">
              {t("routes-casos-$slug.position_counter")}
            </div>
            <div className="space-y-3">
              {data.position_pair_ids.slice(0, 3).map((pid) => (
                <PositionCounter key={pid} id={pid} />
              ))}
            </div>
          </section>
        )}

        {/* Authorship */}
        <div className="mt-8 pt-4 border-t border-[var(--hairline)] text-xs text-[var(--ink-3)] font-mono">
          {t("routes-casos-$slug.authored", {
            author: data.authored_by,
            at: data.authored_at,
          })}
        </div>
      </article>

      <CitationsBar citations={data.citations} />
    </Shell>
  );
}

function Shell({ children, slug }: { children: React.ReactNode; slug?: string }) {
  const t = useT();
  return (
    <div className="min-h-[100svh] flex flex-col">
      <TopNav
        crumb={
          <span className="flex items-center gap-2">
            <Link
              to="/casos"
              className="tap-target text-[var(--accent)] hover:text-[var(--accent-2)]"
            >
              {t("routes-casos-$slug.back_to_cases")}
            </Link>
            {slug && <span className="text-[var(--ink-3)] truncate">{slug}</span>}
          </span>
        }
      />
      <main className="flex-1 px-4 sm:px-5 py-6 pb-24 md:pb-12">{children}</main>
    </div>
  );
}

function tabLabel(tab: CaseStudy["tab"], t: (k: string) => string): string {
  if (tab === "exitos-latam") return t("routes-casos-$slug.tab_exito_latam");
  if (tab === "fracasos-latam") return t("routes-casos-$slug.tab_fracaso_latam");
  return t("routes-casos-$slug.tab_benchmark_global");
}

function countryName(iso3: string): string {
  const c = COUNTRIES.find((x) => x.iso3 === iso3);
  return c?.name ?? iso3;
}
