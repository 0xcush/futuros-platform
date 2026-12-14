import { useT } from "@/i18n/I18nProvider";
import type { FlagKind } from "./types";

type PillStyle = { dot: string; text: string; bg: string; border: string };

const LABEL_KEY: Record<FlagKind, string> = {
  risk: "components-governance-FlagPill.risk",
  conflict: "components-governance-FlagPill.conflict",
  opportunity: "components-governance-FlagPill.opportunity",
  watch: "components-governance-FlagPill.watch",
};

/** Spanish labels. Used when t() has no dictionary (bun test) and as flagLabel(). */
const LABEL_ES: Record<FlagKind, string> = {
  risk: "Riesgo",
  conflict: "Conflicto",
  opportunity: "Oportunidad",
  watch: "Vigilancia",
};

const STYLES: Record<FlagKind, PillStyle> = {
  risk: {
    dot: "bg-[var(--bad)]",
    text: "text-[var(--bad)]",
    bg: "bg-[var(--bad-soft)]/60",
    border: "border-[var(--bad)]/40",
  },
  conflict: {
    dot: "bg-[var(--warn)]",
    text: "text-[var(--warn)]",
    bg: "bg-[var(--warn-soft)]/60",
    border: "border-[var(--warn)]/40",
  },
  opportunity: {
    dot: "bg-[var(--accent)]",
    text: "text-[var(--accent-2)]",
    bg: "bg-[var(--accent-soft)]/60",
    border: "border-[var(--accent)]/40",
  },
  watch: {
    dot: "bg-[var(--cite)]",
    text: "text-[var(--cite)]",
    bg: "bg-[var(--cite-soft)]/60",
    border: "border-[var(--cite)]/40",
  },
};

const FALLBACK: PillStyle = {
  dot: "bg-[var(--ink-3)]",
  text: "text-[var(--ink-2)]",
  bg: "bg-[var(--bg-soft)]",
  border: "border-[var(--hairline)]",
};

function isKnown(flag: string): flag is FlagKind {
  return Object.prototype.hasOwnProperty.call(STYLES, flag);
}

function styleFor(flag: string): PillStyle {
  return isKnown(flag) ? STYLES[flag] : FALLBACK;
}

function labelFor(flag: string, t: (key: string) => string): string {
  if (!isKnown(flag)) return flag;
  const key = LABEL_KEY[flag];
  const translated = t(key);
  return translated === key ? LABEL_ES[flag] : translated;
}

export function FlagPill({ flag, compact = false }: { flag: string; compact?: boolean }) {
  const t = useT();
  const s = styleFor(flag);
  return (
    <span
      className={`inline-flex items-center gap-1.5 ${s.bg} ${s.border} border rounded-full font-mono uppercase tracking-wider ${
        compact ? "text-[9px] px-1.5 py-0.5" : "text-[10px] px-2 py-0.5"
      }`}
    >
      <span className={`inline-block w-1.5 h-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
      <span className={s.text}>{labelFor(flag, t)}</span>
    </span>
  );
}

export function flagLabel(f: string) {
  return isKnown(f) ? LABEL_ES[f] : f;
}
