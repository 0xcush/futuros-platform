import { useEffect, useState } from "react";
import type {
  PersonaShadow,
  PersonaShadowIndexEntry,
} from "@/types/persona-profile";
import type { Lang } from "@/i18n/I18nProvider";

interface ShadowIndexFile {
  count: number;
  generated_at: string;
  entries: PersonaShadowIndexEntry[];
}

let cachedPromise: Promise<Map<string, PersonaShadowIndexEntry>> | null = null;
let cachedGeneratedAt: string | null = null;

export function getShadowGeneratedAt() {
  return cachedGeneratedAt;
}

export function loadShadowIndex(): Promise<Map<string, PersonaShadowIndexEntry>> {
  if (!cachedPromise) {
    cachedPromise = fetch("/data/shadows/_index.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`status ${r.status}`))))
      .then((j: ShadowIndexFile) => {
        cachedGeneratedAt = j.generated_at;
        return new Map(j.entries.map((e) => [e.slug, e]));
      })
      .catch((e: Error) => {
        // Reset so a later attempt can retry; surface an empty map for now.
        cachedPromise = null;
        console.warn("[shadow-store] _index.json unavailable:", e.message);
        return new Map();
      });
  }
  return cachedPromise;
}

export function useShadowIndex() {
  const [map, setMap] = useState<Map<string, PersonaShadowIndexEntry> | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadShadowIndex().then((m) => {
      if (!cancelled) setMap(m);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return map;
}

export function useShadow(slug: string | undefined) {
  const [shadow, setShadow] = useState<PersonaShadow | null>(null);
  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    fetch(`/data/shadows/${slug}.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: PersonaShadow | null) => {
        if (!cancelled) setShadow(j);
      })
      .catch(() => {
        if (!cancelled) setShadow(null);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);
  return shadow;
}

/** Visual readiness band — green = ready to engage, red = blocked/cold. */
export type ReadinessBand = "high" | "mid" | "low" | "blocked";
export function readinessBand(r: number): ReadinessBand {
  if (r >= 75) return "high";
  if (r >= 50) return "mid";
  if (r >= 25) return "low";
  return "blocked";
}

/** Tailwind class for the bar fill — status scale: high good → low/blocked bad. */
export const BAND_BG_CLASS: Record<ReadinessBand, string> = {
  high:    "bg-[var(--good)]",
  mid:     "bg-[var(--warn)]",
  low:     "bg-[var(--bad)]",
  blocked: "bg-[var(--bad)]",
};

/** Hex equivalents for SVG fills (d3 graph) — status scale, light-mode hexes;
 *  dark mode deferred for this JS color scale. */
export const BAND_HEX: Record<ReadinessBand, string> = {
  high:    "#12703c", // --good
  mid:     "#8a5a08", // --warn
  low:     "#b3251f", // --bad
  blocked: "#b3251f", // --bad
};

export function bandHex(r: number): string {
  return BAND_HEX[readinessBand(r)];
}

/**
 * Compact mandate-window units, per language. The clock is rendered inside a
 * 10px mono row next to the MANDATO/MANDATE label, so these stay abbreviated:
 * ES/PT `d · m · a` (días/meses/años · dias/meses/anos), EN `d · mo · y`.
 */
const MANDATE_UNITS: Record<Lang, { expired: string; day: string; month: string; year: string }> = {
  es: { expired: "vencido", day: "d", month: "m",  year: "a" },
  en: { expired: "expired", day: "d", month: "mo", year: "y" },
  pt: { expired: "vencido", day: "d", month: "m",  year: "a" },
};

/**
 * Human-readable mandate-days display, localized: "240d", "≈8mo"/"≈8m",
 * "expired"/"vencido", "—" when the mandate window is unknown.
 *
 * `lang` is required on purpose. The previous signature took days only and
 * returned hard Spanish literals ("vencido", "≈2.2a"), which leaked into the
 * English and Portuguese cards; an optional parameter would have
 * left every existing call site on that same path.
 */
export function fmtMandate(days: number | null, lang: Lang): string {
  if (days == null) return "—";
  const u = MANDATE_UNITS[lang] ?? MANDATE_UNITS.es;
  if (days < 0) return u.expired;
  if (days < 60) return `${days}${u.day}`;
  if (days < 365) return `≈${Math.round(days / 30)}${u.month}`;
  return `≈${(days / 365).toFixed(1)}${u.year}`;
}

/** Stale = computed_at older than 7 days. */
export function isStale(computed_at: string | undefined): boolean {
  if (!computed_at) return true;
  const t = Date.parse(computed_at);
  if (Number.isNaN(t)) return true;
  return Date.now() - t > 7 * 24 * 3600 * 1000;
}
