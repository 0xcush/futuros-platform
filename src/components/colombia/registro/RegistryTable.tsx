import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { DamnificadoHousehold, ReliefProgramId } from "@/types/colombia";
import { COLOMBIA_DEPT_NAMES } from "@/types/colombia";
import { useLang, useT } from "@/i18n/I18nProvider";
import { EligibilityPill, NeedTag, fmtDate } from "./ui";

export const PROGRAM_ORDER: ReliefProgramId[] = [
  "servicios_publicos",
  "arriendo",
  "tributario",
  "apoyo_familias",
  "apoyo_comerciantes",
];

const ROW_HEIGHT = 40;

/**
 * The registry table.
 *
 * Virtualized because the demo carries 205 households and the real thing carries
 * 25,872: a console that only stays fluid at fixture scale is a console that
 * fails on its first day of real use. One row = one household; every row is a
 * button, because inspecting a household is the primary verb here.
 */
export function RegistryTable({
  households,
  selectedId,
  onSelect,
}: {
  households: DamnificadoHousehold[];
  selectedId?: string;
  onSelect: (h: DamnificadoHousehold) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const scrollRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: households.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  if (households.length === 0) {
    return (
      <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-8 text-center">
        <div className="kicker">{t("colombia.c.registry.empty.kicker")}</div>
        <p className="text-xs text-[var(--ink-2)] mt-1">{t("colombia.c.registry.empty.body")}</p>
      </div>
    );
  }

  return (
    <div className="border border-[var(--hairline)] rounded-[2px] overflow-hidden">
      <div className="hidden md:grid grid-cols-[130px_minmax(0,1.4fr)_44px_86px_minmax(0,1.2fr)_minmax(0,1fr)] gap-2 px-2.5 py-1.5 border-b border-[var(--hairline)] bg-[var(--bg-soft)]">
        <HeaderCell label={t("colombia.c.registry.col.id")} />
        <HeaderCell label={t("colombia.c.registry.col.place")} />
        <HeaderCell label={t("colombia.c.registry.col.members")} align="right" />
        <HeaderCell label={t("colombia.c.registry.col.dwelling")} />
        <HeaderCell label={t("colombia.c.registry.col.needs")} />
        <HeaderCell label={t("colombia.c.registry.col.programs")} />
      </div>

      <div ref={scrollRef} className="max-h-[560px] overflow-y-auto">
        <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
          {virtualizer.getVirtualItems().map((item) => {
            const h = households[item.index];
            const active = h.household_id === selectedId;
            return (
              <button
                key={h.household_id}
                type="button"
                onClick={() => onSelect(h)}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: item.size,
                  transform: `translateY(${item.start}px)`,
                }}
                className={`text-left grid grid-cols-[110px_minmax(0,1fr)] md:grid-cols-[130px_minmax(0,1.4fr)_44px_86px_minmax(0,1.2fr)_minmax(0,1fr)] gap-2 items-center px-2.5 border-b border-[var(--hairline-2)] transition-colors ${
                  active
                    ? "bg-[var(--accent-soft)] border-l-2 border-l-[var(--accent)]"
                    : "hover:bg-[var(--paper-2)]"
                }`}
              >
                <span className="font-mono text-[10px] text-[var(--ink-2)] truncate">
                  {h.household_id}
                </span>

                <span className="min-w-0">
                  <span className="block text-[13px] text-[var(--ink)] truncate">{h.municipality}</span>
                  <span className="block kicker text-[var(--ink-3)] truncate">
                    {COLOMBIA_DEPT_NAMES[h.dept_code]} · {fmtDate(h.registered_at, lang)}
                  </span>
                </span>

                <span className="hidden md:block font-mono text-[11px] tabular-nums text-[var(--ink-2)] text-right">
                  {h.members}
                </span>

                <span className="hidden md:block font-mono text-[10px] text-[var(--ink-2)] truncate">
                  {t(`colombia.c.dwelling.${h.dwelling_status}`)}
                </span>

                <span className="hidden md:flex flex-wrap gap-1 overflow-hidden max-h-[22px]">
                  {h.needs.slice(0, 3).map((n) => (
                    <NeedTag key={n} tag={n} />
                  ))}
                </span>

                <span className="hidden md:flex gap-1">
                  {PROGRAM_ORDER.map((p) => (
                    <EligibilityPill key={p} status={h.eligibility[p]} compact />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="px-2.5 py-1.5 border-t border-[var(--hairline)] bg-[var(--bg-soft)] kicker text-[var(--ink-3)]">
        {t("colombia.c.registry.rows", { n: households.length })}
      </div>
    </div>
  );
}

function HeaderCell({ label, align = "left" }: { label: string; align?: "left" | "right" }) {
  return (
    <span
      className={`text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)] truncate ${
        align === "right" ? "text-right" : ""
      }`}
    >
      {label}
    </span>
  );
}
