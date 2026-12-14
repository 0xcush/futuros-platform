/**
 * civic.ts — client hooks + display helpers for the Civic Pulse layer.
 *
 * Reads baked GDELT Events (CAMEO) civic data (public/data/civic/<ISO>.json). All
 * figures are DERIVED from GDELT's machine-coded events — a directional civic signal
 * (cooperation↔conflict climate, protest/unrest, per-state), not authoritative counts.
 */

import { useEffect, useState } from "react";
import { fetchCivic, fetchCivicIndex } from "./api";
import type { CivicData, CivicIndex, CivicDirection } from "@/types/civic";

export function useCivic(iso: string | null): { civic: CivicData | null; loaded: boolean } {
  const [civic, setCivic] = useState<CivicData | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    setLoaded(false); setCivic(null);
    if (!iso) { setLoaded(true); return; }
    fetchCivic(iso)
      .then((c) => { if (alive) { setCivic(c); setLoaded(true); } })
      .catch(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [iso]);
  return { civic, loaded };
}

export function useCivicIndex(): { index: CivicIndex | null; loaded: boolean } {
  const [index, setIndex] = useState<CivicIndex | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    fetchCivicIndex()
      .then((i) => { if (alive) { setIndex(i); setLoaded(true); } })
      .catch(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, []);
  return { index, loaded };
}

/** Goldstein climate (−10..+10) → color (conflict red … cooperation green). */
export function climateColor(g: number): string {
  if (g <= -3) return "var(--bad)";
  if (g <= -1) return "var(--warn)";
  if (g < 1) return "var(--ink-2, #4d545e)";
  if (g < 3) return "var(--good)";
  return "var(--good)";
}

/** i18n key suffix for a climate label. */
export function climateKey(label: CivicData["climate_label"]): string {
  return label; // conflictivo | tenso | mixto | estable | cooperativo — keys under pulse.civic.climate.*
}

export function civicDirectionGlyph(d: CivicDirection): string {
  return d === "rising" ? "▲" : d === "falling" ? "▼" : "■";
}
export function civicDirectionColor(d: CivicDirection): string {
  // For UNREST, rising is bad (red), falling is good (green).
  return d === "rising" ? "var(--bad)" : d === "falling" ? "var(--good)" : "var(--ink-3, #6d7380)";
}

/** Format a Goldstein value with sign, e.g. +1.5 / −2.1. */
export function fmtGoldstein(g: number): string {
  const r = Math.round(g * 10) / 10;
  return r > 0 ? `+${r}` : String(r).replace("-", "−");
}
