import { countryByIso } from "@/data/geographies";
import type { Bill } from "./types";
import { FlagPill } from "./FlagPill";

interface OracleCardProps {
  bill: Bill;
  active: boolean;
  onClick: () => void;
}

/**
 * Mobile-friendly stacked card variant of OracleRow. Used at narrow widths
 * (`useIsMobile()`); the desktop path keeps the dense `<table>` of OracleRow.
 */
export function OracleCard({ bill, active, onClick }: OracleCardProps) {
  const country = countryByIso(bill.country);
  return (
    <button
      onClick={onClick}
      className={`tap-bounce tap-target-block w-full text-left border-b border-[var(--hairline-2)] last:border-b-0 px-4 py-3 transition-colors ${
        active ? "bg-[var(--paper-2)]" : "hover:bg-[var(--paper-2)]/60"
      }`}
    >
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
          {country?.iso2 ?? bill.country} · {bill.bill_id} · {bill.date_introduced}
        </span>
        <FlagPill flag={bill.flag} compact />
      </div>
      <div className="text-[13px] text-[var(--ink)] leading-snug line-clamp-2 mb-1">
        {bill.title}
        {bill.synthetic_for_demo && (
          <span className="ml-1.5 font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)] border border-[var(--hairline)] rounded px-1 py-0">
            demo
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 text-[11px] text-[var(--ink-2)]">
        <span className="font-mono truncate">{bill.sponsor}</span>
        <span className="kicker text-[var(--ink-3)] shrink-0">{bill.status}</span>
      </div>
    </button>
  );
}
