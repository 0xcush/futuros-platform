import { type ReactNode } from "react";
import type { Lang } from "@/i18n/I18nProvider";
import { paramShort } from "@/lib/localize-geo";
import type { MatchedPilot } from "@/lib/strategy";
import { useSourceTrace } from "@/components/SourceTrace";

/**
 * Shared, presentation-only helpers for the Ruta País workbench components.
 *
 * EVIDENCE DISCIPLINE (CLAUDE.md): nothing here computes a new figure. The
 * money/score formatters only RESTYLE numbers the synthesis lib already
 * returned (each cited to its pilot/instrument/parameter source). No
 * projection, no "% impact" — pure display.
 */

/** Localized pilot name with ES→EN→PT fallbacks (PT often absent on index entries). */
export function pilotName(p: Pick<MatchedPilot, "name_es" | "name_en" | "name_pt" | "slug">, lang: Lang): string {
  if (lang === "en") return p.name_en || p.name_es || p.name_pt || p.slug;
  if (lang === "pt") return p.name_pt || p.name_es || p.name_en || p.slug;
  return p.name_es || p.name_en || p.name_pt || p.slug;
}

/** Localized instrument name with the same fallback ladder. */
export function instrumentName(
  i: { name_es?: string; name_en?: string; name_pt?: string; slug: string },
  lang: Lang,
): string {
  if (lang === "en") return i.name_en || i.name_es || i.name_pt || i.slug;
  if (lang === "pt") return i.name_pt || i.name_es || i.name_en || i.slug;
  return i.name_es || i.name_en || i.name_pt || i.slug;
}

/**
 * Compact USD formatter (display only). Mirrors the platform's mono money
 * style: "US$6.5 M", "US$240 k". Never invents — restyles a passed-in figure.
 */
export function usd(n: number | undefined | null): string {
  if (n == null || !Number.isFinite(n) || n === 0) return "—";
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `US$${(n / 1_000_000_000).toFixed(1)} B`;
  if (abs >= 1_000_000) return `US$${(n / 1_000_000).toFixed(1)} M`;
  if (abs >= 1_000) return `US$${(n / 1_000).toFixed(0)} k`;
  return `US$${n.toFixed(0)}`;
}

/** Single-accent status colour for a bankability ratio (green / warn / bad). */
export function bankabilityColor(green: number, total: number): string {
  if (total === 0) return "var(--ink-3)";
  const r = green / total;
  if (r >= 0.66) return "var(--accent)";
  if (r >= 0.33) return "var(--warn)";
  return "var(--color-bad)";
}

/** Severity (1–5) → token colour. 4–5 bad, 3 warn, ≤2 quiet. */
export function severityColor(sev: number): string {
  if (sev >= 4) return "var(--color-bad)";
  if (sev >= 3) return "var(--warn)";
  return "var(--ink-2)";
}

/** A small mono parameter chip (uses the localized short label). */
export function ParamChip({ slug, lang }: { slug: string; lang: Lang }) {
  const label = paramShort(slug, lang) || slug;
  return (
    <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)]">
      {label}
    </span>
  );
}

/** A status dot at the canonical 1.5×1.5 size. */
export function Dot({ color, title }: { color: string; title?: string }) {
  return (
    <span
      className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
      style={{ background: color }}
      title={title}
      aria-hidden
    />
  );
}

/**
 * Citation chips — renders a pilot/instrument's citation_ids as clickable
 * mono chips that open the unified SourceTrace drawer. The drawer resolves
 * each id from the in-memory CitationRegistry + the synchronous source-registry
 * fallback, so every aggregated figure beside these chips stays traceable to a
 * primary source (CLAUDE.md evidence discipline). Renders nothing when empty.
 */
export function CiteChips({ ids, label }: { ids: string[]; label?: string }) {
  const trace = useSourceTrace();
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-[10px] font-mono text-[var(--ink-3)] leading-relaxed">
      {label && <span className="kicker text-[var(--ink-3)]">{label}</span>}
      {unique.map((id) => (
        <button
          key={id}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            trace.open({ citationId: id, value: id });
          }}
          className="text-[var(--color-cite)] hover:underline underline-offset-2 transition-colors"
          title={id}
        >
          {id}
        </button>
      ))}
    </div>
  );
}

/** Label / value stat per STYLE_GUIDE §2 — mono both lines, 9px ink-3 label. */
export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">{label}</div>
      <div className="text-[var(--ink)] text-xs font-mono">{value}</div>
    </div>
  );
}
