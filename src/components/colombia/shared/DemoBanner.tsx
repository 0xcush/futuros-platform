import { useT } from "@/i18n/I18nProvider";

/**
 * DemoBanner — the `DATOS DE DEMOSTRACIÓN` strip.
 *
 * Every Colombia surface that renders a person, a household, a case, a ledger
 * row or a project mounts this. It is the line between "this platform is
 * credible" and "this platform published fake casualty data", so it is loud
 * enough to be unmissable and quiet enough to belong on the page: hairline box,
 * `--warn` ink, mono kicker, no fill, no icon.
 *
 * Shared by every Colombia surface — small and stable on purpose. Do not add props
 * without checking every call site.
 */
export function DemoBanner({
  /** Optional one-line override of what exactly is synthetic here. */
  detail,
  /** `inline` drops the padding for use inside a table cell or a hover card. */
  variant = "block",
  className,
}: {
  detail?: string;
  variant?: "block" | "inline";
  className?: string;
}) {
  const t = useT();
  if (variant === "inline") {
    return (
      <span
        className={`inline-flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--warn)] ${className ?? ""}`}
      >
        <span aria-hidden>◆</span>
        {t("colombia.demo.label")}
      </span>
    );
  }
  return (
    <div
      role="note"
      className={`border border-[var(--warn)]/40 bg-[var(--bg-soft)] rounded-[2px] px-4 py-3 ${className ?? ""}`}
    >
      <div className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--warn)]">
        <span aria-hidden>◆</span>
        {t("colombia.demo.label")}
      </div>
      <p className="mt-1.5 text-xs text-[var(--ink-2)] leading-relaxed">
        {detail ?? t("colombia.demo.body")}
      </p>
    </div>
  );
}
