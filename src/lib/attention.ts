/**
 * attention.ts — client hook + helpers for the Civic Attention layer.
 *
 * Reads baked Wikimedia-pageview attention (public/data/attention/<ISO>.json): real
 * Wikipedia views of tracked decision-makers per country. Attention signal, country-
 * level, method-tagged — never an authoritative popularity claim.
 */

import { useEffect, useState } from "react";
import { fetchAttention } from "./api";
import type { AttentionData, AttnTrend } from "@/types/attention";

export function useAttention(iso: string | null): { attn: AttentionData | null; loaded: boolean } {
  const [attn, setAttn] = useState<AttentionData | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    setLoaded(false); setAttn(null);
    if (!iso) { setLoaded(true); return; }
    fetchAttention(iso)
      .then((a) => { if (alive) { setAttn(a); setLoaded(true); } })
      .catch(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [iso]);
  return { attn, loaded };
}

export function attnTrendGlyph(t: AttnTrend): string {
  return t === "rising" ? "▲" : t === "falling" ? "▼" : "■";
}
export function attnTrendColor(t: AttnTrend): string {
  // Attention is directionally NEUTRAL — a spike is often scandal/crisis-driven, not
  // favorability. Use caution amber for rising (salient, not "good"), grey for flat/falling.
  return t === "rising" ? "var(--warn)" : "var(--ink-3, #6d7380)";
}
export function fmtViews(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}
