import type { ReactNode } from "react";
import type { EligibilityStatus } from "@/types/colombia";
import { useT } from "@/i18n/I18nProvider";
import { useBarGrow } from "@/components/colombia/shared/motion";

/**
 * The dense primitives the two registry surfaces share.
 *
 * Nothing here is a new design language: it is STYLE_GUIDE §2 (pill, stat, list
 * row, divider) expressed once so the registry console and the relief board
 * cannot drift from each other. Every color is a token; every label is a key.
 */

/** Locale-aware integer. Never a pinned locale — check-i18n fails the build over one. */
export function fmtInt(n: number, lang: string): string {
  return new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(n);
}

/** Percent with one decimal, for coverage figures that are honestly small. */
export function fmtPct(n: number | null | undefined, lang: string, digits = 1): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat(lang, {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n / 100);
}

/** Short date for timelines and registry rows. */
export function fmtDate(iso: string | undefined, lang: string): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  return new Intl.DateTimeFormat(lang, { day: "2-digit", month: "short" }).format(new Date(ms));
}

export function fmtDateTime(iso: string | undefined, lang: string): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  return new Intl.DateTimeFormat(lang, {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ms));
}

/** Section header: kicker over a quiet title, with an optional right-hand slot. */
export function SectionHeader({
  kicker,
  title,
  note,
  right,
}: {
  kicker: string;
  title: string;
  note?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-4 border-b border-[var(--hairline)] pb-2 mb-3">
      <div className="min-w-0">
        <div className="kicker">{kicker}</div>
        <h2 className="text-lg font-medium tracking-[-0.02em] text-[var(--ink)] mt-0.5">{title}</h2>
        {note && <p className="text-xs text-[var(--ink-2)] mt-1 max-w-[68ch] leading-relaxed">{note}</p>}
      </div>
      {right && <div className="shrink-0">{right}</div>}
    </div>
  );
}

/** Filter chip — STYLE_GUIDE §2 Pill. Active is a tint, never a fill. */
export function Pill({
  active,
  onClick,
  children,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={
        active
          ? "px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)] transition-colors"
          : "px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] transition-colors"
      }
    >
      {children}
    </button>
  );
}

/** Label-over-value stat, mono on both lines (STYLE_GUIDE §2 Stat). */
export function Stat({
  label,
  value,
  sub,
  size = "sm",
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  size?: "sm" | "lg";
}) {
  return (
    <div className="border border-[var(--hairline)] rounded-[2px] px-3 py-2 bg-[var(--paper)]">
      <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">{label}</div>
      <div
        className={`font-mono tabular-nums text-[var(--ink)] mt-0.5 ${size === "lg" ? "text-lg" : "text-xs"}`}
      >
        {value}
      </div>
      {sub && <div className="text-[10px] font-mono text-[var(--ink-3)] mt-0.5">{sub}</div>}
    </div>
  );
}

/** 4px magnitude bar. `tone` picks the token; the default is a quiet accent. */
export function Bar({
  pct,
  tone = "accent",
  title,
}: {
  pct: number;
  tone?: "accent" | "good" | "warn" | "bad" | "seq";
  title?: string;
}) {
  // Grows to its share once, when the row is first read (STYLE_GUIDE §1 Motion).
  const grow = useBarGrow(pct);
  const color =
    tone === "good"
      ? "var(--good)"
      : tone === "warn"
        ? "var(--warn)"
        : tone === "bad"
          ? "var(--bad)"
          : tone === "seq"
            ? "var(--seq-9)"
            : "var(--accent)";
  return (
    <div
      className="h-1 w-full bg-[var(--hairline)] rounded-[2px] overflow-hidden"
      title={title}
      role="img"
      aria-label={title}
      ref={grow.ref}
    >
      <div
        className={`h-full ${grow.className}`}
        style={{ ...grow.style, backgroundColor: color, opacity: tone === "accent" ? 0.6 : 0.85 }}
      />
    </div>
  );
}

/* ─── Status vocabulary ──────────────────────────────────────────────────── */

/**
 * Eligibility statuses are a PROCESS state, not a good/bad judgement, so only
 * the two ends wear semantic tokens: `pagado` is the outcome the program exists
 * for (`--good`), `no_elegible` recedes to `--ink-3`. The middle states stay ink
 * — colouring "en revisión" red would tell a citizen their file is in trouble
 * when it is simply in a queue.
 */
const ELIGIBILITY_TONE: Record<EligibilityStatus, string> = {
  elegible: "text-[var(--ink)] border-[var(--hairline)]",
  en_revision: "text-[var(--warn)] border-[var(--warn)]/40",
  aprobado: "text-[var(--ink)] border-[var(--accent)]/50",
  pagado: "text-[var(--good)] border-[var(--good)]/40",
  no_elegible: "text-[var(--ink-3)] border-[var(--hairline-2)]",
};

export function EligibilityPill({
  status,
  compact = false,
}: {
  status: EligibilityStatus;
  compact?: boolean;
}) {
  const t = useT();
  const label = t(`colombia.c.eligibility.${status}`);
  // The compact form carries its own three-letter key rather than truncating the
  // full label: "En revisión" cut to three characters reads "En ", and it would
  // truncate differently in every language.
  return (
    <span
      className={`inline-flex items-center border rounded-[2px] font-mono uppercase tracking-[0.1em] transition-colors duration-[240ms] ease-[cubic-bezier(0.4,0,0.2,1)] ${ELIGIBILITY_TONE[status]} ${
        compact ? "px-1 py-px text-[9px]" : "px-2 py-0.5 text-[10px]"
      }`}
      title={label}
    >
      {compact ? t(`colombia.c.eligibility.short.${status}`) : label}
    </span>
  );
}

/** Program lifecycle pill: anunciado → decretado → operativo → pagando. */
export function ProgramStatusPill({ status }: { status: string }) {
  const t = useT();
  const tone =
    status === "pagando"
      ? "text-[var(--good)] border-[var(--good)]/40"
      : status === "operativo"
        ? "text-[var(--ink)] border-[var(--accent)]/50"
        : status === "decretado"
          ? "text-[var(--ink-2)] border-[var(--hairline)]"
          : "text-[var(--warn)] border-[var(--warn)]/40";
  return (
    <span
      className={`inline-flex items-center border rounded-[2px] px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.1em] transition-colors duration-[240ms] ease-[cubic-bezier(0.4,0,0.2,1)] ${tone}`}
    >
      {t(`colombia.c.program.status.${status}`)}
    </span>
  );
}

/** Small tag for a needs token. */
export function NeedTag({ tag }: { tag: string }) {
  const t = useT();
  return (
    <span className="inline-flex items-center border border-[var(--hairline-2)] bg-[var(--bg-soft)] rounded-[2px] px-1.5 py-px font-mono text-[9px] text-[var(--ink-2)]">
      {t(`colombia.c.need.${tag}`)}
    </span>
  );
}

/** Honest empty cell — never a fabricated zero (STYLE_GUIDE, honesty protocol). */
export function NoData({ label }: { label?: string }) {
  const t = useT();
  return (
    <span className="font-mono text-[10px] text-[var(--warn)]" title={label ?? t("colombia.c.no_data")}>
      {t("colombia.c.no_data")}
    </span>
  );
}
