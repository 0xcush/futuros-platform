// /vacios — the public data-gap backlog.
//
// The goal: record the data we do not have as a backlog. The assistant's honest "no tenemos ese dato" was also
// ephemeral: the request ended, the signal died, and the next person
// rediscovered the same hole. `server/backlog/gaps.ts` turns the retrieval's own
// corpus-empty signal into a deduplicated ticket and `GET /api/backlog` serves
// it. This page is where that becomes public.
//
// It is deliberately NOT an internal error log. It is a demand-ranked record of
// what the corpus does not yet hold, ordered by how many people asked, because
// that ordering IS the ingestion priority — and publishing it is a stronger
// trust signal than a coverage claim.
//
// Nothing here is user text. A ticket carries only the SHAPE of the gap — the
// country and pillar the retrieval was aimed at, the corpus tools that came back
// empty, the indicators the cell is missing — and a candidate source only
// appears if a tool actually returned that URL. The headline of each row is
// COMPOSED here from country + pillar rather than quoting the question that
// raised it: this page is public and unauthenticated, so quoting the question
// would publish the words of whoever happened to ask. See the privacy rule in
// `server/backlog/gaps.ts`.

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageShell } from "@/components/PageShell";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { COUNTRIES_ALPHA } from "@/data/geographies";
import { countryName, paramName } from "@/lib/localize-geo";
import { PARAMETERS } from "@/data/parameters";

interface GapRow {
  id: string;
  created_at: string;
  lang: string;
  country?: string;
  pillar?: string;
  empty: string[];
  candidate_sources?: Array<{ title: string; url: string; source: string; date?: string }>;
  missing_indicators?: string[];
  hits: number;
}

interface BacklogResponse {
  ok: boolean;
  configured: boolean;
  count: number;
  gaps: GapRow[];
}

/** `get_dataset:regulation` → the dataset/tool a reader can recognize. The tool
 *  key is a server identifier, so we show the readable half and keep the raw key
 *  as the title attribute rather than inventing a translation for each. */
function emptyLabel(key: string): string {
  const [tool, arg] = key.split(":");
  return arg ? `${arg} (${tool})` : tool;
}

/** Visible text for a candidate-source link = the URL's own hostname, never the
 *  page title/source label. Those come from model-steerable web-tool citations,
 *  so using them as anchor text would let an attacker choose trustworthy-looking
 *  link text pointing anywhere. The hostname is derived from the href itself, so
 *  what the link says and where it goes always agree. Falls back to the raw url. */
function sourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** The row headline, composed from the ticket's own vocabulary.
 *
 *  A ticket carries no user text (by design — see the header), so the line a
 *  reader scans is built from the two fields that actually locate the gap: the
 *  pillar and the country. Both degrade honestly — a retrieval that could not be
 *  pinned to a country reads as regional, and one with neither falls back to
 *  naming the datasets that came back empty, which is always present. */
function gapTitle(
  g: Pick<GapRow, "country" | "pillar" | "empty">,
  lang: Lang,
  t: (k: string, v?: Record<string, string>) => string,
): string {
  const pillar = g.pillar ? paramName(g.pillar, lang) || g.pillar : "";
  const country = g.country ? countryName(g.country, lang) || g.country : "";
  if (pillar && country) return t("routes-vacios.gap_title_country", { pillar, country });
  if (pillar) return t("routes-vacios.gap_title_regional", { pillar });
  if (country) return t("routes-vacios.gap_title_country_only", { country });
  return t("routes-vacios.gap_title_datasets", { datasets: (g.empty ?? []).map(emptyLabel).join(" · ") || "—" });
}

export function VaciosPage() {
  const { lang } = useLang();
  const t = useT();
  const [country, setCountry] = useState("");
  const [pillar, setPillar] = useState("");

  const backlog = useQuery({
    queryKey: ["backlog"],
    queryFn: async (): Promise<BacklogResponse> => {
      const r = await fetch("/api/backlog?limit=200", { cache: "no-store" });
      if (!r.ok) throw new Error(`backlog ${r.status}`);
      return (await r.json()) as BacklogResponse;
    },
    staleTime: 60_000,
    retry: 1,
  });

  const rows = useMemo(() => {
    const all = backlog.data?.gaps ?? [];
    return all
      .filter((g) => (!country || g.country === country) && (!pillar || g.pillar === pillar))
      // Demand ranking: how many distinct askings hit this hole, newest first
      // inside a tie. This ordering is the ingestion queue.
      .sort((a, b) => (b.hits ?? 1) - (a.hits ?? 1) || (b.created_at > a.created_at ? 1 : -1));
  }, [backlog.data, country, pillar]);

  const totalHits = rows.reduce((n, g) => n + (g.hits ?? 1), 0);

  return (
    <PageShell crumb={t("routes-vacios.crumb")} title={t("routes-vacios.title")} width="wide">
      <p className="text-base opacity-80 max-w-[820px] mb-3">{t("routes-vacios.intro")}</p>
      <p className="text-sm opacity-70 max-w-[820px] mb-5">{t("routes-vacios.how")}</p>

      {backlog.isPending && <p className="kicker opacity-70">…</p>}

      {backlog.isError && (
        <div className="rounded-lg border border-[var(--hairline)] bg-[var(--paper-2)] px-4 py-3 text-sm opacity-80">
          {t("routes-vacios.unavailable")}
        </div>
      )}

      {backlog.data && (
        <>
          {/* Honest about the store: with no durable backend the endpoint serves
              one instance's memory, which is neither shared nor persistent. Say
              so rather than presenting a partial list as the backlog. */}
          {!backlog.data.configured && (
            <div className="mb-5 rounded-lg border border-[color-mix(in_srgb,var(--warn)_35%,transparent)] bg-[var(--warn-soft)] px-4 py-3 text-sm text-[var(--ink-2)]">
              {t("routes-vacios.not_configured")}
            </div>
          )}

          <div className="flex flex-wrap gap-x-6 gap-y-1 mb-5 pb-4 border-b border-[var(--hairline)] text-sm">
            <span>
              <strong className="text-[var(--color-accent)]">{rows.length}</strong> {t("routes-vacios.stat_gaps")}
            </span>
            <span>
              <strong className="text-[var(--color-accent)]">{totalHits}</strong> {t("routes-vacios.stat_asks")}
            </span>
          </div>

          <div className="flex flex-wrap gap-2 mb-5">
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              aria-label={t("routes-vacios.filter_country")}
              className="rounded-lg border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-1.5 text-sm text-[var(--ink)]"
            >
              <option value="">{t("routes-vacios.filter_country")}</option>
              {[...COUNTRIES_ALPHA]
                .map((c) => ({ iso3: c.iso3, label: countryName(c.iso3, lang) || c.iso3 }))
                .sort((a, b) => a.label.localeCompare(b.label, lang))
                .map((c) => (
                  <option key={c.iso3} value={c.iso3}>
                    {c.label}
                  </option>
                ))}
            </select>
            <select
              value={pillar}
              onChange={(e) => setPillar(e.target.value)}
              aria-label={t("routes-vacios.filter_pillar")}
              className="rounded-lg border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-1.5 text-sm text-[var(--ink)]"
            >
              <option value="">{t("routes-vacios.filter_pillar")}</option>
              {PARAMETERS.map((p) => ({ slug: p.slug, label: paramName(p.slug, lang) || p.slug }))
                .sort((a, b) => a.label.localeCompare(b.label, lang))
                .map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.label}
                  </option>
                ))}
            </select>
          </div>

          {rows.length === 0 ? (
            <p className="text-sm opacity-70 max-w-[720px]">{t("routes-vacios.empty")}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {rows.map((g) => (
                <li key={g.id} className="rounded-xl border border-[var(--hairline)] bg-[var(--paper)] px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <p className="min-w-0 flex-1 text-[15px] leading-snug text-[var(--ink)]">{gapTitle(g, lang, t)}</p>
                    <span
                      title={t("routes-vacios.hits_hint")}
                      className="shrink-0 rounded-full border border-[var(--hairline)] bg-[var(--paper-2)] px-2 py-0.5 font-mono text-[11px] text-[var(--ink-2)]"
                    >
                      ×{g.hits ?? 1}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[10.5px] uppercase tracking-wider text-[var(--ink-3)]">
                    {g.country && <span>{countryName(g.country, lang) || g.country}</span>}
                    {g.pillar && <span>{paramName(g.pillar, lang) || g.pillar}</span>}
                    <span>{new Date(g.created_at).toLocaleDateString(lang, { year: "numeric", month: "short", day: "numeric" })}</span>
                  </div>

                  {g.empty?.length > 0 && (
                    <p className="mt-2 text-[12.5px] leading-snug text-[var(--ink-2)]">
                      <span className="font-mono text-[10.5px] uppercase tracking-wider text-[var(--ink-3)]">
                        {t("routes-vacios.empty_in")}{" "}
                      </span>
                      {g.empty.map((k) => (
                        <span key={k} title={k} className="mr-1.5 inline-block rounded border border-[var(--hairline)] px-1.5 py-0.5">
                          {emptyLabel(k)}
                        </span>
                      ))}
                    </p>
                  )}

                  {g.missing_indicators && g.missing_indicators.length > 0 && (
                    <p className="mt-1.5 text-[12.5px] leading-snug text-[var(--ink-2)]">
                      <span className="font-mono text-[10.5px] uppercase tracking-wider text-[var(--ink-3)]">
                        {t("routes-vacios.missing_indicators")}{" "}
                      </span>
                      {g.missing_indicators.join(" · ")}
                    </p>
                  )}

                  {g.candidate_sources && g.candidate_sources.length > 0 && (
                    <div className="mt-2">
                      <p className="font-mono text-[10.5px] uppercase tracking-wider text-[var(--ink-3)] mb-1">
                        {t("routes-vacios.candidates")}
                      </p>
                      <ul className="flex flex-col gap-0.5">
                        {g.candidate_sources.map((c) => (
                          <li key={c.url}>
                            <a
                              href={c.url}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              className="text-[12.5px] text-[var(--color-accent)] hover:underline"
                            >
                              {sourceHost(c.url)}
                            </a>
                            {c.source && <span className="ml-1.5 text-[11px] text-[var(--ink-3)]">{c.source}</span>}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          <p className="mt-6 text-[12px] leading-snug opacity-60 max-w-[820px]">{t("routes-vacios.method")}</p>
        </>
      )}
    </PageShell>
  );
}
