import { useLang } from "@/i18n/I18nProvider";
import { CountUp } from "./motion";

/** COP per USD used across the Colombia fixtures. Keep in sync with the fixture envelopes. */
export const COP_PER_USD = 4150;

/**
 * Money on this platform is mono, right-alignable and never rounded silently.
 *
 * `compact` gives the scannable form for tiles and tables ("1,8 mil M");
 * `exact` gives the auditable form for a ledger row, because a transparency
 * ledger that hides the last six digits of a transfer is not one. Both are
 * produced by Intl with the reader's language — never a pinned locale, which
 * `scripts/check-i18n.mjs` fails the build over.
 */
export function formatCop(amount: number, lang: string, mode: "compact" | "exact" = "compact"): string {
  return new Intl.NumberFormat(lang, {
    style: "currency",
    currency: "COP",
    notation: mode === "compact" ? "compact" : "standard",
    maximumFractionDigits: mode === "compact" ? 1 : 0,
  }).format(amount);
}

export function formatUsd(amount: number, lang: string, mode: "compact" | "exact" = "compact"): string {
  return new Intl.NumberFormat(lang, {
    style: "currency",
    currency: "USD",
    notation: mode === "compact" ? "compact" : "standard",
    maximumFractionDigits: mode === "compact" ? 1 : 0,
  }).format(amount);
}

/**
 * CopAmount — a peso figure, optionally with its USD equivalent underneath.
 *
 * Shared by every Colombia surface. Keep it presentational: no fetching, no
 * formatting policy beyond the two modes above.
 */
export function CopAmount({
  cop,
  usd,
  mode = "compact",
  /** Renders the USD line. When `usd` is omitted it is derived at COP_PER_USD. */
  showUsd = false,
  size = "sm",
  className,
  animate = false,
}: {
  cop: number | null | undefined;
  usd?: number;
  mode?: "compact" | "exact";
  showUsd?: boolean;
  size?: "xs" | "sm" | "lg";
  className?: string;
  /**
   * Counts the peso figure up the first time it is read. Reserved for the
   * handful of headline totals — a ledger of 79 rows all counting at once is
   * a slot machine, not a public book.
   */
  animate?: boolean;
}) {
  const { lang } = useLang();
  if (cop == null || !Number.isFinite(cop)) {
    return <span className={`font-mono text-[var(--ink-3)] ${className ?? ""}`}>—</span>;
  }
  const sizeCls = size === "lg" ? "text-lg" : size === "xs" ? "text-[10px]" : "text-xs";
  const usdValue = usd ?? Math.round(cop / COP_PER_USD);
  const cops = formatCop(cop, lang, mode); /* @traced-sim — presentational money primitive; every current caller renders demo fixture pesos. A real-data caller must wrap: <Traced display={<CopAmount …/>} cite=…/> */
  return (
    <span className={`inline-flex flex-col ${className ?? ""}`}>
      <span className={`font-mono ${sizeCls} text-[var(--ink)] tabular-nums`}>
        {animate ? (
          <CountUp value={cop} format={(n) => formatCop(n, lang, mode) /* @traced-sim — tween frame of the figure printed underneath it */}>
            {cops}
          </CountUp>
        ) : (
          cops
        )}
      </span>
      {showUsd && (
        <span className="font-mono text-[9px] text-[var(--ink-3)] tabular-nums">
          {formatUsd(usdValue, lang, mode) /* @traced-sim — see above; derived at COP_PER_USD when usd omitted */}
        </span>
      )}
    </span>
  );
}
