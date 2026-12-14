import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useT, useLang } from "@/i18n/I18nProvider";
import { pilotName } from "@/lib/pilot-i18n";
import { fmtUsd } from "@/lib/pilot-engine";
import { paramBySlug } from "@/data/parameters";
import { countryName, paramAbbrev } from "@/lib/localize-geo";
import { fieldStatusLabelKey, isFieldStatus } from "@/lib/pilot-stage";
import { Traced } from "@/components/Traced";
import { CiteRef } from "@/components/citations/CiteRef";
import type { PilotIndexEntry } from "./PilotCard";
import { OutcomeImpactBlock } from "./OutcomeImpactBlock";

// Pre-warm the browser HTTP cache for a pilot JSON the user is hovering over.
// The route chunk is already preloaded by TanStack's defaultPreload:"intent";
// this covers the data fetch the detail page does on mount.
const PREFETCHED = new Set<string>();
function prefetchPilot(slug: string): void {
  if (PREFETCHED.has(slug)) return;
  PREFETCHED.add(slug);
  void fetch(`/data/pilots/${slug}.json`, { credentials: "omit" }).catch(() => {
    PREFETCHED.delete(slug); // allow retry on next hover if it failed
  });
}

// Canonical title key — strips the " — Country" suffix that bulk-generated
// pilots use. "Radar IA de deforestación — Belice" → "radar ia de deforestación".
function templateKey(name: string): string {
  return name.split("—")[0].split(" - ")[0].trim().toLowerCase();
}

/**
 * Compact panel for `ParameterPage`: lists pilots whose primary parameter
 * (or tags) match the current page. Highlights pilots tagged for the
 * current geography.
 *
 * Two render modes:
 *   - `countryIso3` set → 2-column grid of rich micro-cards (mechanism +
 *     bankability snapshot). Per STYLE_GUIDE.md filter-grid template.
 *   - LATAM-level (no country) → tight single-line list (legacy).
 */
export function PilotsForParam({
  parameterSlug,
  countryIso3,
  limit = 4,
}: {
  parameterSlug: string;
  countryIso3?: string;
  limit?: number;
}) {
  const t = useT();
  const { lang } = useLang();
  const [entries, setEntries] = useState<PilotIndexEntry[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/data/pilots/_index.json")
      .then((r) => r.json())
      .then((data: PilotIndexEntry[]) => { if (!cancelled) setEntries(data); })
      .catch(() => { if (!cancelled) setEntries([]); });
    return () => { cancelled = true; };
  }, []);

  const handleHoverPrefetch = useCallback((slug: string) => prefetchPilot(slug), []);

  const { matched, hasNative } = useMemo(() => {
    if (!entries) return { matched: [], hasNative: false };
    // Score every parameter-tagged pilot: 0 = active country is primary,
    // 1 = active country in alternates, 2 = no country match.
    const scored = entries
      .filter((p) => p.parameter_primary === parameterSlug || p.parameter_tags.includes(parameterSlug))
      .map((p) => {
        const isPrimary = !!countryIso3 && p.country_primary_iso3 === countryIso3;
        const isAlt = !!countryIso3 && p.country_alternates_iso3.includes(countryIso3);
        return {
          p,
          country_primary_match: isPrimary,
          country_match: isPrimary || isAlt,
          rank: isPrimary ? 0 : isAlt ? 1 : 2,
        };
      })
      // Best rank first; within a rank, prefer higher impact (proxy for value).
      .sort((a, b) => a.rank - b.rank || (b.p.impact_base - a.p.impact_base));

    // Dedupe by template title so we never show six near-identical cards from
    // the bulk-generated bank. Keep the highest-ranked instance of each template;
    // upgrade if a later entry has a stronger country match.
    const byTemplate = new Map<string, typeof scored[number]>();
    for (const item of scored) {
      const key = templateKey(item.p.name_es);
      const existing = byTemplate.get(key);
      if (!existing || item.rank < existing.rank) byTemplate.set(key, item);
    }
    const deduped = [...byTemplate.values()].sort((a, b) => a.rank - b.rank);
    return {
      matched: deduped.slice(0, limit),
      hasNative: !!countryIso3 && deduped.some((x) => x.country_primary_match),
    };
  }, [entries, parameterSlug, countryIso3, limit]);

  // Idle-time eager prefetch of the top 2 visible pilots. Most users click the
  // first card; warming it removes the JSON-fetch round-trip from the click.
  useEffect(() => {
    if (!matched.length) return;
    const ric =
      (typeof window !== "undefined" && (window as unknown as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback)
        ? (window as unknown as { requestIdleCallback: (cb: () => void) => number }).requestIdleCallback
        : (cb: () => void) => window.setTimeout(cb, 600);
    ric(() => matched.slice(0, 2).forEach(({ p }) => prefetchPilot(p.slug)));
  }, [matched]);

  if (entries == null) return null;
  if (matched.length === 0) {
    return (
      <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 text-[11px] text-[var(--ink-3)]">
        {t("pilots.parampanel.empty")}
      </div>
    );
  }

  const activeCountryName = countryIso3 ? countryName(countryIso3, lang) || countryIso3 : "";

  return (
    <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3">
      <header className="mb-3">
        <div className="flex items-center justify-between mb-1.5">
          <h4 className="kicker">
            ◆ {t("pilots.parampanel.title")}
          </h4>
          <Link
            to="/pilotos"
            search={{ parameter: parameterSlug }}
            className="kicker hover:text-[var(--accent-2)] transition-colors"
          >
            {t("pilots.parampanel.see_all")}
          </Link>
        </div>
        <p className="text-[13px] text-[var(--ink-2)] leading-snug">
          {t("pilots.parampanel.explainer")}
        </p>
        {countryIso3 && !hasNative && (
          <p className="mt-1.5 text-[10px] text-[var(--ink-3)] italic leading-snug">
            {t("pilots.parampanel.no_native", { country: activeCountryName })}
          </p>
        )}
      </header>

      {countryIso3 ? (
        // Country mode: 2-column rich cards. Each card explains the mechanism
        // (derived from pilot fields) + snapshot stats.
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {matched.map(({ p, country_match }) => (
            <PilotMicroCard
              key={p.slug}
              p={p}
              countryMatch={country_match}
              activeCountryIso3={countryIso3}
              lang={lang}
              t={t}
              onPrefetch={handleHoverPrefetch}
            />
          ))}
        </div>
      ) : (
        // LATAM / region mode: legacy single-line list.
        <ul className="space-y-1.5">
          {matched.map(({ p }) => {
            return (
              <li key={p.slug}>
                <Link
                  to="/pilotos/$slug"
                  params={{ slug: p.slug }}
                  preload="render"
                  onMouseEnter={() => handleHoverPrefetch(p.slug)}
                  onFocus={() => handleHoverPrefetch(p.slug)}
                  className="block hover:bg-[var(--paper-2)] -mx-1 px-1 py-1 rounded-[2px] transition-colors"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs text-[var(--ink)] line-clamp-1">{pilotName(p, lang)}</span>
                    <span
                      className="font-mono text-[9px] text-[var(--ink-3)] shrink-0"
                      title={countryName(p.country_primary_iso3, lang)}
                    >
                      {p.country_primary_iso3} · {fmtUsd(p.capex_base_usd).replace("US$", "")}
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ─── Snapshot card ─────────────────────────────────────────────────────────

const READINESS_SHORT: Record<string, string> = {
  "12mo": "12m",
  "24mo": "24m",
  "36mo": "36m",
};

function PilotMicroCard({
  p,
  countryMatch,
  activeCountryIso3,
  lang,
  t,
  onPrefetch,
}: {
  p: PilotIndexEntry;
  countryMatch: boolean;
  activeCountryIso3: string;
  lang: "es" | "en" | "pt";
  t: (k: string, p?: Record<string, string | number>) => string;
  onPrefetch?: (slug: string) => void;
}) {
  const param = paramBySlug(p.parameter_primary);
  const stage = isFieldStatus(p.field_status) ? p.field_status : null;

  return (
    <Link
      to="/pilotos/$slug"
      params={{ slug: p.slug }}
      preload="render"
      onMouseEnter={() => onPrefetch?.(p.slug)}
      onFocus={() => onPrefetch?.(p.slug)}
      className="block bg-[var(--paper-2)] border border-[var(--hairline)] rounded-[2px] p-3 hover:border-[var(--accent)]/60 hover:bg-[var(--paper)] transition-colors group"
    >
      {/* Header: param chip + country code */}
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span aria-hidden="true" className="text-[var(--accent)] font-mono text-[11px] leading-none shrink-0">
            {param?.icon ?? "○"}
          </span>
          <span className="kicker truncate">{paramAbbrev(p.parameter_primary, lang)}</span>
        </div>
        <span
          className="font-mono text-[10px] text-[var(--ink-3)] shrink-0"
          title={countryName(p.country_primary_iso3, lang)}
        >
          {p.country_primary_iso3}
        </span>
      </div>

      {/* Title */}
      <h5 className="text-[13px] text-[var(--ink)] leading-snug line-clamp-2 group-hover:text-[var(--accent-2)] transition-colors">
        {pilotName(p, lang)}
      </h5>

      {/* Country-match tag */}
      {countryMatch && (
        <div className="kicker text-[var(--accent-2)] mt-1">
          {t("pilots.parampanel.country_match", {
            country: countryName(activeCountryIso3, lang) || activeCountryIso3,
          })}
        </div>
      )}

      {/* Outcome-link block — if structured outcome_link is present, render the
          baseline → horizon impact line. Otherwise fall back to the legacy
          operational-impact line (impact_unit / first milestone). Both are
          built from structured data so they stay falsifiable. */}
      {p.outcome_link ? (
        <OutcomeImpactBlock link={p.outcome_link} lang={lang} t={t} />
      ) : (
        <p className="text-[11px] text-[var(--ink-2)] leading-snug mt-2 mb-2.5">
          <span className="kicker text-[var(--ink-3)] mr-1">{t("pilots.parampanel.mech.via")}</span>
          <span className="text-[var(--ink)] font-mono">+{fmtImpact(p.impact_base, lang)}</span>{" "}
          <span className="text-[var(--ink-2)]">{p.impact_unit}</span>
          <span className="text-[var(--ink-3)]"> · </span>
          <span className="kicker text-[var(--ink-3)]">{t("pilots.parampanel.mech.first_milestone")}</span>{" "}
          <span className="text-[var(--ink)] font-mono">{p.time_to_first_impact_months}m</span>
        </p>
      )}

      {/* Snapshot stats — 4-cell footer grid */}
      <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-[var(--hairline-2)]">
        <SnapStat
          label={t("pilots.parampanel.snap.impact")}
          value={`+${fmtImpactCompact(p.impact_base)}`}
        />
        <SnapStat
          label={t("pilots.parampanel.snap.capex")}
          value={fmtUsd(p.capex_base_usd).replace("US$", "").trim()}
        />
        <SnapStat
          label={t("pilots.parampanel.snap.stage")}
          value={stage ? t(fieldStatusLabelKey(stage)) : "—"}
        />
        <SnapStat
          label={t("pilots.parampanel.snap.ready")}
          value={READINESS_SHORT[p.readiness] ?? p.readiness}
        />
      </div>
    </Link>
  );
}

function SnapStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono truncate">
        {label}
      </div>
      <div className="text-[var(--ink)] text-[11px] font-mono truncate">{value}</div>
    </div>
  );
}

// ─── Outcome-impact block ──────────────────────────────────────────────────
// Renders three lines: MUEVE (indicator baseline → horizon value),
// HORIZONTE (year + coverage condition), ANCLA (peer benchmark with citation).
// Click on indicator values opens the source drawer via <Traced/>.


/** Compact integer formatter used inside the mechanism line: 1200 → es "1200", en "1,200", pt "1.200". */
function fmtImpact(n: number, lang: "es" | "en" | "pt"): string {
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString(lang, { maximumFractionDigits: 0 });
}

/** Even-tighter formatter for the snapshot stat: 1200 → "1.2k", 18 → "18". */
function fmtImpactCompact(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(Math.round(n));
}
