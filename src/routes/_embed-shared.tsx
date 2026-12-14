/**
 * Shared primitives for the embeddable widgets (`/embed/stat`, `/embed/chart`).
 *
 * Honesty contract: an embed must always show the REAL cited value and link to
 * its source. Never a number without provenance. These helpers resolve the
 * indicator + its citation from the same static payload the app uses, and render
 * a source chip that deep-links to the primary source.
 *
 * The widgets are self-contained: theme (light/dark) is applied via inline
 * CSS-variable overrides on the embed root, NOT via a global theme class — so
 * the same number reads correctly inside any host page's iframe.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearch } from "@tanstack/react-router";
import { fetchParameter } from "@/lib/api";
import type { Indicator, ParameterPayload } from "@/types/parameter";
import { sourceFor, deepLinkFor } from "@/lib/source-registry";
import { countryName, pickLocalized } from "@/lib/localize-geo";
import { indexMetrics, loadMetricsRegistry, type MetricRecord } from "@/lib/metrics";
import { embedTokenFromSearch, installEmbedTokenFetch } from "@/lib/embed-token";

export type EmbedTheme = "light" | "dark";
export type EmbedLang = "es" | "en" | "pt";

export interface EmbedSearch {
  param?: string;
  iso?: string;
  indicator?: string;
  theme?: string;
  lang?: string;
  accent?: string;
  brand?: string;
  /** Embed token (?et=): authenticates the iframe's /data reads outside futuros.xyz. */
  et?: string;
}

export interface EmbedParams {
  param: string;
  iso: string;
  indicatorId?: string;
  theme: EmbedTheme;
  lang: EmbedLang;
  /** White-label accent (hex) — partners override the brand colour via ?accent=. */
  accent?: string;
  /** White-label brand label shown beside the wordmark via ?brand=. */
  brand?: string;
  /** Embed token from ?et=, already shape-checked (see lib/embed-token.ts). */
  et?: string;
}

/** SSR-safe: the app is client-only, so `useSearch({ strict:false })` is fine. */
export function useEmbedParams(): EmbedParams {
  const search = useSearch({ strict: false }) as EmbedSearch;
  return useMemo(() => {
    const theme: EmbedTheme = search.theme === "light" ? "light" : "dark";
    const lang: EmbedLang = search.lang === "en" ? "en" : search.lang === "pt" ? "pt" : "es";
    const accent = search.accent && /^#[0-9a-fA-F]{3,8}$/.test(search.accent) ? search.accent : undefined;
    const et = embedTokenFromSearch(search as Record<string, unknown>);
    // Installed here, synchronously, before useEmbedIndicator's effect fires its
    // first /data fetch. Idempotent per token, so re-renders are free.
    if (et && typeof window !== "undefined") installEmbedTokenFetch(et);
    return {
      param: (search.param ?? "salud").trim(),
      iso: (search.iso ?? "MEX").trim().toUpperCase(),
      indicatorId: search.indicator?.trim() || undefined,
      theme,
      lang,
      accent,
      brand: search.brand?.trim() || undefined,
      et,
    };
  }, [search.param, search.iso, search.indicator, search.theme, search.lang, search.accent, search.brand, search.et]);
}

interface EmbedData {
  status: "loading" | "ready" | "error";
  payload: ParameterPayload | null;
  indicator: Indicator | null;
  /** True when the cell is validator-flagged; embeds must show the caveat. */
  quarantined: boolean;
}

const EMPTY: Omit<EmbedData, "status"> = { payload: null, indicator: null, quarantined: false };

/** Fetch the cell and resolve a single indicator (by id, else first).
 *
 *  Honesty contract: embeds render ONLY baked, cited data. A cache miss makes
 *  fetchParameter fall back to a deterministic mock (source:"mock") so the main
 *  app can still paint its layout — but a mock value inside an embed would be a
 *  fabricated number wearing a real source chip on a third-party site. Treat any
 *  non-static payload as no-data. */
export function useEmbedIndicator(param: string, iso: string, indicatorId?: string): EmbedData {
  const [state, setState] = useState<EmbedData>({ status: "loading", ...EMPTY });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading", ...EMPTY });
    fetchParameter(param, iso)
      .then((res) => {
        if (cancelled) return;
        if (res.source !== "static" || res.status === "not_generated") {
          setState({ status: "error", ...EMPTY });
          return;
        }
        const inds = res.payload.indicators ?? [];
        const indicator =
          (indicatorId ? inds.find((i) => i.id === indicatorId) : undefined) ?? inds[0] ?? null;
        setState({
          status: "ready",
          payload: res.payload,
          indicator,
          quarantined: res.status === "quarantined",
        });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error", ...EMPTY });
      });
    return () => {
      cancelled = true;
    };
  }, [param, iso, indicatorId]);

  return state;
}

/**
 * EN/PT overlay for indicator labels/units — the embed twin of useMetricL10n().
 *
 * Parameter-cache payloads carry canonical ES labels only; the baked metrics
 * registry supplies label_en/label_pt + unit_en/unit_pt for every metric id.
 * Takes `lang` as an argument rather than reading useLang() like useMetricL10n()
 * does: an embed must honour `?lang=` exactly as useEmbedParams() parses it,
 * whereas the provider's language falls back to the `futuros_lang` localStorage
 * value when `?lang=` is absent — which would put EN labels under the ES chrome
 * of embedStrings() for a visitor who had previously switched language on
 * futuros.xyz. Registry load is async and best-effort: the ES text paints
 * immediately and stays if the fetch never resolves (offline host page).
 */
let metricIdx: Map<string, MetricRecord> | null = null;

export type EmbedMetricL10n = (
  id: string,
  esLabel: string,
  esUnit: string,
) => { label: string; unit: string };

export function useEmbedMetricL10n(lang: EmbedLang): EmbedMetricL10n {
  const [map, setMap] = useState<Map<string, MetricRecord> | null>(metricIdx);
  useEffect(() => {
    if (lang === "es" || metricIdx) return;
    let live = true;
    loadMetricsRegistry()
      .then((reg) => {
        metricIdx = indexMetrics(reg);
        if (live) setMap(metricIdx);
      })
      .catch(() => {
        /* offline / fetch failure: ES fallback keeps the embed usable */
      });
    return () => {
      live = false;
    };
  }, [lang]);

  return useCallback<EmbedMetricL10n>(
    (id, esLabel, esUnit) => {
      if (lang === "es" || !map) return { label: esLabel, unit: esUnit };
      const rec = map.get(id);
      if (!rec) return { label: esLabel, unit: esUnit };
      return {
        label: pickLocalized(rec, "label", lang) || esLabel,
        unit: pickLocalized(rec, "unit", lang) || esUnit,
      };
    },
    [lang, map],
  );
}

/**
 * Indicators in the live payload carry source/source_url/vintage_year that the
 * lean TS contract omits. Read them defensively, falling back to the source
 * registry resolved from the citation_id.
 */
export interface ResolvedSource {
  name: string;
  url: string;
  year?: number;
  acronym: string;
}

export function resolveSource(indicator: Indicator, payload: ParameterPayload | null): ResolvedSource {
  const ind = indicator as Indicator & {
    source?: string;
    source_url?: string;
    vintage_year?: number;
  };
  const cite = payload?.citations?.find((c) => c.id === indicator.citation_id);
  const meta = sourceFor(indicator.citation_id);
  return {
    name: ind.source ?? cite?.source ?? meta.full,
    url: ind.source_url ?? cite?.url ?? deepLinkFor(indicator.citation_id),
    year: ind.vintage_year ?? cite?.year,
    acronym: meta.acronym,
  };
}

/** Theme token set scoped to the embed root (no dependency on a global class).
 *  An optional accent (hex) overrides the brand accent + good colour, so partners
 *  (e.g. IDB/CAF/CELAC microsites) can white-label embeds with no code change. */
export function themeTokens(theme: EmbedTheme, accent?: string): Record<string, string> {
  const base: Record<string, string> = theme === "light"
    ? {
        "--e-bg": "#ffffff", "--e-panel": "#fafbfc", "--e-line": "#e3e6ea",
        "--e-ink": "#12151a", "--e-ink-2": "#4d545e", "--e-ink-3": "#6d7380",
        "--e-accent": "#11457e", "--e-cite": "#1a5393", "--e-good": "#12703c", "--e-bad": "#b3251f",
      }
    : {
        "--e-bg": "#0a1120", "--e-panel": "#0f1829", "--e-line": "#22304a",
        "--e-ink": "#e7ecf4", "--e-ink-2": "#9aa6b8", "--e-ink-3": "#7a8799",
        "--e-accent": "#6496d5", "--e-cite": "#7eabe3", "--e-good": "#4ec27d", "--e-bad": "#e8746a",
      };
  if (accent) { base["--e-accent"] = accent; base["--e-good"] = accent; }
  return base;
}

const MONO = '"JetBrains Mono", "IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace';
const SANS = '"Inter", -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
export const EMBED_FONT_MONO = MONO;
export const EMBED_FONT_SANS = SANS;

/** Number formatter mirroring Traced.tsx so embeds match the app surface. */
export function formatValue(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (abs >= 10_000) return (n / 1_000).toFixed(1) + "k";
  if (abs >= 100) return n.toFixed(0);
  if (abs >= 10) return n.toFixed(1);
  return n.toFixed(2);
}

export function formatDelta(d: number | null | undefined): string | null {
  if (d == null || !Number.isFinite(d)) return null;
  const sign = d > 0 ? "+" : "";
  return `${sign}${d.toFixed(1)}%`;
}

/** Localized strings — minimal, embed-only. `latam` mirrors the shipped
 *  i18n key `routes-convergencia.regional_subtitle_latam`: the regional
 *  aggregate has no ISO3 row, so countryName() can't resolve it. */
export function embedStrings(lang: EmbedLang) {
  if (lang === "en") {
    return {
      source: "Source",
      noData: "Data not available",
      viewAtlas: "View on Futuros",
      vs3yr: "vs. 3-yr mean",
      quarantined: "under review",
      latam: "Latin America and the Caribbean",
    };
  }
  if (lang === "pt") {
    return {
      source: "Fonte",
      noData: "Dado não disponível",
      viewAtlas: "Ver na Futuros",
      vs3yr: "vs. média de 3 anos",
      quarantined: "sob revisão",
      latam: "América Latina e Caribe",
    };
  }
  return {
    source: "Fuente",
    noData: "Dato no disponible",
    viewAtlas: "Ver en Futuros",
    vs3yr: "vs. media 3 años",
    quarantined: "bajo revisión",
    latam: "América Latina y el Caribe",
  };
}

/** Canonical wordmark link back to the live atlas cell. */
export function atlasHref(iso: string, param: string): string {
  return `https://futuros.xyz/atlas?country=${encodeURIComponent(iso)}&parameter=${encodeURIComponent(param)}`;
}

/** Localized geography label, falling back to the payload's ES label, then the
 *  ISO code. `iso=LATAM` is the regional aggregate: no ISO3 row, so it resolves
 *  from embedStrings instead of the country taxonomy. */
export function geoLabel(payload: ParameterPayload | null, iso: string, lang: EmbedLang): string {
  if (iso === "LATAM") return embedStrings(lang).latam;
  return countryName(iso, lang) || payload?.geography_label || iso;
}
