import { countryByIso } from "@/data/geographies";
import { useT } from "@/i18n/I18nProvider";
import type { Bill } from "./types";
import { FlagPill } from "./FlagPill";

interface OracleRowProps {
  bill: Bill;
  active: boolean;
  onClick: () => void;
}

export function OracleRow({ bill, active, onClick }: OracleRowProps) {
  const t = useT();
  const country = countryByIso(bill.country);
  return (
    <tr
      onClick={onClick}
      className={`tap-bounce border-b border-[var(--hairline-2)] cursor-pointer transition-colors ${
        active ? "bg-[var(--paper-2)]" : "hover:bg-[var(--paper-2)]/60"
      }`}
    >
      <td className="px-3 py-3 font-mono text-[11px] text-[var(--ink-2)] whitespace-nowrap">
        {country?.iso2 ?? bill.country}
      </td>
      <td className="px-3 py-3 font-mono text-[11px] text-[var(--ink)] whitespace-nowrap">
        {bill.bill_id}
      </td>
      <td className="px-3 py-3 font-mono text-[11px] text-[var(--ink-3)] whitespace-nowrap">
        {bill.date_introduced}
      </td>
      <td className="px-3 py-3 text-[13px] text-[var(--ink)] leading-snug min-w-[200px]">
        <div className="flex items-start gap-2">
          <span className="line-clamp-2">{bill.title}</span>
          {bill.synthetic_for_demo && (
            <span
              title={t("components-governance-OracleRow.synthetic_demo_title")}
              className="font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)] border border-[var(--hairline)] rounded px-1 py-0 mt-0.5"
            >
              demo
            </span>
          )}
        </div>
      </td>
      <td className="px-3 py-3 text-[12px] text-[var(--ink-2)] hidden lg:table-cell whitespace-nowrap max-w-[200px] truncate">
        {bill.sponsor}
      </td>
      <td className="px-3 py-3 text-[11px] hidden md:table-cell">
        <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-2)] border border-[var(--hairline)] rounded-full px-2 py-0.5 whitespace-nowrap">
          {bill.status}
        </span>
      </td>
      <td className="px-3 py-3">
        <FlagPill flag={bill.flag} />
      </td>
    </tr>
  );
}
