/**
 * Client data layer + display helpers for the social-trends ("pulse") feature.
 * Hooks mirror useStateAdm1: fetch once per geography, abort in-flight on change.
 */

import { useEffect, useState } from "react";
import { fetchSocialRollup, fetchTrends, fetchTrendsIndex } from "./api";
import type { SocialRollup, TrendData, TrendsIndex, TrendDirection } from "../types/trends";

export function useSocialRollup(iso: string | null): { rollup: SocialRollup | null; loaded: boolean } {
  const [rollup, setRollup] = useState<SocialRollup | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!iso) return;
    let cancelled = false;
    setRollup(null);
    setLoaded(false);
    fetchSocialRollup(iso)
      .then((r) => { if (!cancelled) { setRollup(r); setLoaded(true); } })
      .catch(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, [iso]);
  return { rollup, loaded };
}

export function useTrendCell(slug: string | null, iso: string | null): { cell: TrendData | null; loaded: boolean } {
  const [cell, setCell] = useState<TrendData | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!slug || !iso) return;
    let cancelled = false;
    setCell(null);
    setLoaded(false);
    fetchTrends(slug, iso)
      .then((c) => { if (!cancelled) { setCell(c); setLoaded(true); } })
      .catch(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, [slug, iso]);
  return { cell, loaded };
}

export function useTrendsIndex(): { index: TrendsIndex | null; loaded: boolean } {
  const [index, setIndex] = useState<TrendsIndex | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetchTrendsIndex()
      .then((i) => { if (!cancelled) { setIndex(i); setLoaded(true); } })
      .catch(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, []);
  return { index, loaded };
}

/* ── display helpers (lang-agnostic; text labels live in the components) ── */

/** Direction glyph for a trend cell. */
export function directionGlyph(d: TrendDirection): string {
  return d === "rising" ? "▲" : d === "falling" ? "▼" : "▬";
}
export function directionColor(d: TrendDirection): string {
  return d === "rising" ? "var(--accent)" : d === "falling" ? "var(--bad)" : "var(--ink-3)";
}

/** Sentiment → CSS color (negative warm, positive accent). null → muted. */
export function sentimentColor(s: number | null): string {
  if (s == null) return "var(--ink-3)";
  if (s <= -0.15) return "var(--bad)";
  if (s >= 0.15) return "var(--accent)";
  return "var(--ink-2)";
}

/** Sentiment bucket key for i18n (pulse.sentiment.<key>). */
export function sentimentKey(s: number | null): "positive" | "neutral" | "negative" | "unknown" {
  if (s == null) return "unknown";
  if (s <= -0.15) return "negative";
  if (s >= 0.15) return "positive";
  return "neutral";
}

/** Compact volume formatter (1.2k, 18k, 1.1M). */
export function fmtVolume(v: number): string {
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (a >= 1_000) return `${(v / 1_000).toFixed(a >= 10_000 ? 0 : 1)}k`;
  return `${Math.round(v)}`;
}

/** Map a daily series to Sparkline's {year,value} shape (x = index order). */
export function toSparkSeries(series: { date: string; volume: number }[]): { year: number; value: number }[] {
  return series.map((p, i) => ({ year: i, value: p.volume }));
}
