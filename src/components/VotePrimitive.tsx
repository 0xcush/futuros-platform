import { useT } from "@/i18n/I18nProvider";
import { useCivic } from "@/auth/useCivic";

interface Props {
  subjectId: string;
  className?: string;
  size?: "sm" | "md";
}

/** +1 on a subject (civic_action kind=qvote, target pilot:<id>). One per person; click again to retract. */
export function VotePrimitive({ subjectId, className = "", size = "sm" }: Props) {
  const t = useT();
  const target = subjectId.startsWith("pilot:") ? subjectId : `pilot:${subjectId}`;
  const { data, write, revoke } = useCivic("qvote", target);
  const mine = data?.mine ?? null;
  const total = data?.count ?? 0;

  const onClick = () => {
    if (mine) void revoke(mine.id);
    else void write({ value: 1 });
  };

  const padding = size === "md" ? "px-3 py-1.5" : "px-2 py-1";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={!!mine}
      aria-label={t("vote.label")}
      className={`inline-flex items-center gap-1.5 border ${padding} font-mono text-[11px] tracking-[0.14em] uppercase transition-colors ${
        mine
          ? "border-[var(--accent)] text-[var(--accent)] bg-[var(--accent)]/10"
          : "border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
      } ${className}`}
    >
      <span>{t("vote.up")}</span>
      <span className="text-[var(--ink-3)]">·</span>
      <span>{total}</span>
    </button>
  );
}
