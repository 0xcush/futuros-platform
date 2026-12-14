import type { Lang } from "@/i18n/I18nProvider";

/** Units that attach directly to the figure with no intervening space. */
export function unitGluesToValue(unit: string): boolean {
  const u = unit.trim();
  if (!u) return false;
  if (u === "%" || u === "‰") return true;
  return u.startsWith("/");
}

/** Join a formatted figure with its unit using platform typography rules. */
export function joinValueUnit(value: string, unit?: string): string {
  const u = unit?.trim();
  if (!u) return value;
  return unitGluesToValue(u) ? `${value}${u}` : `${value} ${u}`;
}

function localeTag(lang?: Lang): string {
  if (lang === "en") return "en-US";
  if (lang === "pt") return "pt-BR";
  return "es";
}

function formatBody(value: number, digits: number, lang?: Lang): string {
  return value.toLocaleString(localeTag(lang), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/**
 * Compact number rendering (M / k suffixes) with locale-aware grouping and
 * decimal separators. Suffix units (%, /100k, ‰) glue to the figure; word
 * units (USD, años, PFLOPs) are spaced.
 */
export function fmtNumber(n: number | null | undefined, unit?: string, lang?: Lang): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  let value: number;
  let digits: number;
  let suffix = "";
  if (abs >= 1000000) {
    value = n / 1000000;
    digits = 1;
    suffix = "M";
  } else if (abs >= 10000) {
    value = n / 1000;
    digits = 1;
    suffix = "k";
  } else if (abs >= 100) {
    value = n;
    digits = 0;
  } else if (abs >= 10) {
    value = n;
    digits = 1;
  } else {
    value = n;
    digits = 2;
  }
  const formatted = formatBody(value, digits, lang) + suffix;
  return joinValueUnit(formatted, unit);
}

export function fmtDelta(d: number | null | undefined): string {
  if (d == null || !Number.isFinite(d)) return "—";
  const sign = d > 0 ? "+" : "";
  return `${sign}${d.toFixed(1)}%`;
}

export function fmtDate(iso: string, lang: Lang): string {
  const d = new Date(iso);
  return d.toLocaleDateString(lang, { day: "2-digit", month: "short", year: "numeric" });
}

export function fmtDateShort(iso: string, lang: Lang): string {
  const d = new Date(iso);
  return d.toLocaleDateString(lang, { day: "2-digit", month: "short" });
}
