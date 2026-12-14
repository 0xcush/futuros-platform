import type { DecisionMaker } from "@/types/pilot";
import { useT } from "@/i18n/I18nProvider";

const STATUS_COLOR: Record<string, string> = {
  warm: "var(--accent-2)",
  engaged: "var(--accent)",
  cold: "var(--ink-3)",
};

export function DecisionMakers({ list }: { list: DecisionMaker[] }) {
  const t = useT();
  // Without this, an empty roster prints "DECISORES · 0", the explanatory caption
  // and an empty <ul> — a heading advertising that we mapped nobody. Match
  // ImpactPyramid and hide instead.
  if (!list || list.length === 0) return null;
  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 md:p-5">
      <header className="flex items-center justify-between mb-4 gap-2 flex-wrap">
        <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)]">
          {t("pilots.section.dms")} · {list.length}
        </h3>
        <span className="text-[11px] font-mono text-[var(--ink-3)]">
          {t("pilots.section.dms_note")}
        </span>
      </header>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {list.map((d, i) => (
          <li
            key={i}
            className="border border-[var(--hairline-2)] rounded-[2px] bg-[var(--paper-2)] px-3 py-2.5 text-[13px]"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] text-[var(--ink-3)] uppercase tracking-wider">
                {t("pilots.dm.layer", { n: d.layer })} · {d.country_iso3}
              </span>
              {d.status && (
                <span
                  className="text-[10px] font-mono uppercase tracking-wider"
                  style={{ color: STATUS_COLOR[d.status] }}
                >
                  ● {d.status}
                </span>
              )}
            </div>
            <div className="text-[var(--ink)] leading-snug mt-1">{d.name}</div>
            <div className="text-[var(--ink-2)] text-[12px] leading-snug">{d.role}</div>
            <div className="text-[var(--ink-3)] text-[12px] leading-snug">{d.institution}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
