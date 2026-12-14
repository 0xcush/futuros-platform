import type { GradingCount, SatelliteProductStatus } from "./satellite-data";

/**
 * Display labels for the CEMS statistics rows the API is known to publish.
 *
 * Keyed on the API's own `category|item` strings; anything the service starts
 * publishing tomorrow falls back to those raw strings rather than disappearing
 * — an untranslated real figure beats a translated missing one.
 */
const COUNT_LABEL_KEYS: Readonly<Record<string, string>> = {
  "Built-up|Residential Buildings": "colombia-p.count.residential",
  "Built-up|Other non-residential buildings": "colombia-p.count.non_residential",
  "Transportation|Local Road": "colombia-p.count.local_road",
  "Transportation|Secondary Road": "colombia-p.count.secondary_road",
  "Estimated population|None": "colombia-p.count.population",
  "Blocked road / interruption|None": "colombia-p.count.blocked_road",
};

export function countLabel(row: GradingCount, t: (key: string) => string): string {
  const key = COUNT_LABEL_KEYS[`${row.category}|${row.item}`];
  if (key) return t(key);
  return row.item && row.item !== "None" ? `${row.category} · ${row.item}` : row.category;
}

export const STATUS_LABEL_KEYS: Readonly<Record<SatelliteProductStatus, string>> = {
  completed: "colombia-p.status.completed",
  in_progress: "colombia-p.status.in_progress",
  planned: "colombia-p.status.planned",
  not_produced: "colombia-p.status.not_produced",
};

/** Status → token. Delivery state is a data status: good/warn family, never accent. */
export const STATUS_COLOR: Readonly<Record<SatelliteProductStatus, string>> = {
  completed: "var(--good)",
  in_progress: "var(--warn)",
  planned: "var(--ink-3)",
  not_produced: "var(--bad)",
};

export function formatCount(value: number, lang: string): string {
  return new Intl.NumberFormat(lang === "es" ? "es-CO" : lang === "pt" ? "pt-BR" : "en-US", {
    maximumFractionDigits: 1,
  }).format(value);
}

/** "2026-08-12T21:48:05" → "12 ago", locale-aware, without inventing a timezone. */
export function formatDay(iso: string | null, lang: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(lang === "es" ? "es-CO" : lang === "pt" ? "pt-BR" : "en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(d);
}
