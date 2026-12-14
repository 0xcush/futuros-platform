import { useMemo } from "react";
import { PARAMETERS } from "@/data/parameters";
import { COUNTRIES_ALPHA } from "@/data/geographies";
import { useT, useLang } from "@/i18n/I18nProvider";
import { countryName, paramName, paramShort } from "@/lib/localize-geo";
import { TIER_ORDER, tierMeta, type InvestmentTier } from "@/lib/investment-stage";
import { TICKET_BANDS, formatBand, type TicketBandId } from "@/lib/ticket-bands";

export type TierFilter = "all" | InvestmentTier;
export type TicketFilter = "all" | TicketBandId;

export interface FilterState {
  tier: TierFilter;
  ticket: TicketFilter;
  parameter: string | null;
  country: string | null;          // iso3
  readiness: "all" | "12mo" | "24mo" | "36mo";
  search: string;
}

export function defaultFilters(): FilterState {
  return {
    tier: "all",
    ticket: "all",
    parameter: null,
    country: null,
    readiness: "all",
    search: "",
  };
}

interface FiltersProps {
  filters: FilterState;
  onChange: (f: FilterState) => void;
  total: number;
  shown: number;
  /**
   * Pilots per ticket band in the loaded index. Bands with no pilots are not
   * rendered — the ladder spans the whole intake range (down to < US$250k) and
   * the catalog does not, so a fixed pill row would ship dead options.
   */
  ticketCounts?: Partial<Record<TicketBandId, number>>;
}

export function PilotFilters({ filters, onChange, total, shown, ticketCounts }: FiltersProps) {
  const t = useT();
  const { lang } = useLang();
  const set = (patch: Partial<FilterState>) => onChange({ ...filters, ...patch });

  // COUNTRIES_ALPHA is sorted once at module level, in Spanish. Sorting the
  // localized names needs a copy — mutating the shared array would re-order
  // every other menu built from it.
  const countries = useMemo(
    () =>
      [...COUNTRIES_ALPHA]
        .map((c) => ({ iso3: c.iso3, label: countryName(c.iso3, lang) || c.name }))
        .sort((a, b) => a.label.localeCompare(b.label, lang)),
    [lang],
  );

  // Same for the ejes: the registry order is canonical, the labels are not.
  const parameters = useMemo(
    () =>
      PARAMETERS.map((p) => ({
        slug: p.slug,
        icon: p.icon,
        name: paramName(p.slug, lang),
        short: paramShort(p.slug, lang),
      })),
    [lang],
  );

  const bands = ticketCounts
    ? TICKET_BANDS.filter((b) => (ticketCounts[b.id] ?? 0) > 0)
    : TICKET_BANDS;

  return (
    <aside className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 space-y-4">
      <div>
        <div className="kicker mb-2">
          {t("pilots.short")} · {t("pilots.count", { shown, total })}
        </div>
        <div className="relative">
          <input
            type="search"
            value={filters.search}
            onChange={(e) => set({ search: e.target.value })}
            placeholder={t("pilots.search.placeholder")}
            inputMode="search"
            enterKeyHint="search"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            className="w-full bg-[var(--paper-2)] border border-[var(--hairline)] rounded-[2px] px-2 py-2 md:py-1.5 pr-9 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none focus:border-[var(--accent)]/60"
          />
          {filters.search && (
            <button
              onClick={() => set({ search: "" })}
              aria-label={t("pilots.search.clear")}
              className="tap-target absolute right-0 top-1/2 -translate-y-1/2 text-[var(--ink-3)] hover:text-[var(--accent-2)] text-xs leading-none"
            >
              <span aria-hidden>×</span>
            </button>
          )}
        </div>
      </div>

      <FilterGroup label={t("pilots.tier.label")} stack>
        <RowPill active={filters.tier === "all"} onClick={() => set({ tier: "all" })}>
          <span className="w-4 shrink-0 text-[var(--ink-3)] text-center">·</span>
          <span className="truncate">{t("pilots.tier.all")}</span>
        </RowPill>
        {TIER_ORDER.map((tier) => {
          const m = tierMeta(tier);
          return (
            <RowPill
              key={tier}
              active={filters.tier === tier}
              onClick={() => set({ tier: filters.tier === tier ? "all" : tier })}
              title={t("pilots.tier.note")}
            >
              <span className="w-4 shrink-0 text-center" style={{ color: m.accentVar }}>{m.glyph}</span>
              <span className="truncate">{t(m.labelKey)}</span>
            </RowPill>
          );
        })}
      </FilterGroup>

      <FilterGroup label={t("pilots.filter.parameter")} stack>
        <RowPill active={filters.parameter == null} onClick={() => set({ parameter: null })}>
          <span className="w-4 shrink-0 text-[var(--ink-3)] text-center">·</span>
          <span className="truncate">{t("pilots.filter.parameter_all")}</span>
        </RowPill>
        {parameters.map((p) => (
          <RowPill
            key={p.slug}
            active={filters.parameter === p.slug}
            onClick={() => set({ parameter: filters.parameter === p.slug ? null : p.slug })}
            title={p.short}
          >
            <span className="w-4 shrink-0 text-[var(--accent)] text-center">{p.icon}</span>
            <span className="truncate">{p.name}</span>
          </RowPill>
        ))}
      </FilterGroup>

      <FilterGroup label={t("pilots.filter.country")}>
        <div className="relative">
          <select
            value={filters.country ?? ""}
            onChange={(e) => set({ country: e.target.value || null })}
            className="w-full appearance-none bg-[var(--paper-2)] border border-[var(--hairline)] rounded-[2px] px-2 py-1.5 pr-7 text-[11px] font-mono text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]/60 hover:border-[var(--accent)]/40 transition-colors cursor-pointer"
          >
            <option value="">{t("pilots.filter.country_all")}</option>
            {countries.map((c) => (
              <option key={c.iso3} value={c.iso3}>{c.label}</option>
            ))}
          </select>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[var(--ink-3)] font-mono text-[10px]"
          >
            ▾
          </span>
        </div>
      </FilterGroup>

      {/* Ticket = the only capex filter. The "madurez" pills were a lossy
          re-encoding of the investment stage above, and the $/$$/$$$ pills cut
          the same capex axis at different thresholds than the bands below — the
          two together could return zero by construction. */}
      {bands.length > 0 && (
        <FilterGroup label={t("pilots.filter.ticket")} cols={2}>
          <Pill active={filters.ticket === "all"} onClick={() => set({ ticket: "all" })}>
            {t("pilots.ticket.all")}
          </Pill>
          {bands.map((b) => (
            <Pill key={b.id} active={filters.ticket === b.id} onClick={() => set({ ticket: b.id })}>
              {formatBand(b.id)}
            </Pill>
          ))}
        </FilterGroup>
      )}

      <FilterGroup label={t("pilots.filter.readiness")} cols={4}>
        {(["all", "12mo", "24mo", "36mo"] as const).map((r) => (
          <Pill key={r} active={filters.readiness === r} onClick={() => set({ readiness: r })}>
            {t(`pilots.filter.readiness.${r}`)}
          </Pill>
        ))}
      </FilterGroup>

      <button
        onClick={() => onChange(defaultFilters())}
        className="tap-bounce w-full text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)] hover:text-[var(--accent-2)] py-1 border-t border-[var(--hairline-2)] pt-3"
      >
        {t("pilots.filter.clear")}
      </button>
    </aside>
  );
}

function FilterGroup({
  label,
  children,
  stack = false,
  cols,
}: { label: string; children: React.ReactNode; stack?: boolean; cols?: 2 | 3 | 4 }) {
  // When `cols` is set, lay options out as a fixed grid so 3+1 wraps don't
  // orphan a single pill. Default flow stays flex-wrap.
  const inner = stack
    ? "flex flex-col gap-1"
    : cols
      ? `grid gap-1 ${cols === 4 ? "grid-cols-4" : cols === 3 ? "grid-cols-3" : "grid-cols-2"}`
      : "flex flex-wrap gap-1";
  return (
    <div>
      <div className="kicker mb-1.5">{label}</div>
      <div className={inner}>{children}</div>
    </div>
  );
}

function Pill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`tap-bounce px-1.5 py-1 text-[10px] font-mono rounded-[2px] border transition-colors text-center truncate ${
        active
          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]"
          : "border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)]"
      }`}
    >
      {children}
    </button>
  );
}

function RowPill({
  active,
  onClick,
  children,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`tap-bounce w-full flex items-center gap-2 px-2 py-1 text-[11px] font-mono rounded-[2px] border transition-colors text-left ${
        active
          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]"
          : "border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)]"
      }`}
    >
      {children}
    </button>
  );
}
