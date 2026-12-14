import { useT } from "@/i18n/I18nProvider";
import {
  COLOMBIA_DEPT_NAMES,
  type ColombiaDeptCode,
  type ProjectStatus,
  type RiskFlag,
} from "@/types/colombia";
import { PROJECT_STATUS_ORDER } from "./risk-rules";
import { SECTOR_ORDER } from "./scoreboard";
import { EMPTY_FILTERS, isFilterActive, type ProjectFilterState } from "./filters";
import { SEVERITY_COLOR, sectorLabelKey, severityLabelKey, statusLabelKey } from "./labels";

const DEPT_CODES = Object.keys(COLOMBIA_DEPT_NAMES) as ColombiaDeptCode[];

/**
 * Four facets and a search box, all as pills.
 *
 * Every facet is single-select and clearing is one click, because the reader
 * this is built for arrives with one question — "what is happening in my
 * municipality" or "show me the critical flags" — and multi-select builds a
 * query language nobody asked for. The severity facet reads "at least", not
 * "exactly": a person filtering for critical wants the worst of everything, not
 * a set that excludes a work carrying both a critical and a warning.
 */
export function ProjectFilters({
  filters,
  onChange,
}: {
  filters: ProjectFilterState;
  onChange: (next: ProjectFilterState) => void;
}) {
  const t = useT();
  const set = <K extends keyof ProjectFilterState>(key: K, value: ProjectFilterState[K]) =>
    onChange({ ...filters, [key]: value });
  const toggle = <K extends keyof ProjectFilterState>(key: K, value: ProjectFilterState[K]) =>
    set(key, (filters[key] === value ? null : value) as ProjectFilterState[K]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 flex-wrap">
        <label className="kicker shrink-0" htmlFor="obras-q">
          {t("colombia-f.filters.search")}
        </label>
        <input
          id="obras-q"
          type="search"
          value={filters.query}
          onChange={(e) => set("query", e.target.value)}
          placeholder={t("colombia-f.filters.search_placeholder")}
          className="flex-1 min-w-[200px] max-w-[380px] px-2 py-1 text-[11px] font-mono bg-[var(--bg)] border border-[var(--hairline)] rounded-[2px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--accent)] focus:outline-none transition-colors"
        />
        {isFilterActive(filters) && (
          <button
            type="button"
            onClick={() => onChange(EMPTY_FILTERS)}
            className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--bad)] hover:text-[var(--bad)] transition-colors"
          >
            {t("colombia-f.filters.clear")}
          </button>
        )}
      </div>

      <FacetRow label={t("colombia-f.filters.sector")}>
        {SECTOR_ORDER.map((s) => (
          <Pill
            key={s}
            active={filters.sector === s}
            onClick={() => toggle("sector", s)}
            label={t(sectorLabelKey(s))}
          />
        ))}
      </FacetRow>

      <FacetRow label={t("colombia-f.filters.dept")}>
        {DEPT_CODES.map((d) => (
          <Pill
            key={d}
            active={filters.dept === d}
            onClick={() => toggle("dept", d)}
            label={COLOMBIA_DEPT_NAMES[d]}
          />
        ))}
      </FacetRow>

      <FacetRow label={t("colombia-f.filters.status")}>
        {PROJECT_STATUS_ORDER.map((s: ProjectStatus) => (
          <Pill
            key={s}
            active={filters.status === s}
            onClick={() => toggle("status", s)}
            label={t(statusLabelKey(s))}
          />
        ))}
      </FacetRow>

      <FacetRow label={t("colombia-f.filters.severity")}>
        {(["critical", "warn", "info"] as RiskFlag["severity"][]).map((s) => (
          <Pill
            key={s}
            active={filters.severity === s}
            onClick={() => toggle("severity", s)}
            label={t(severityLabelKey(s))}
            dot={SEVERITY_COLOR[s]}
          />
        ))}
      </FacetRow>
    </div>
  );
}

function FacetRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-2 flex-wrap">
      <span className="kicker shrink-0 min-w-[72px]">{label}</span>
      <div className="flex gap-1.5 flex-wrap">{children}</div>
    </div>
  );
}

function Pill({
  active,
  onClick,
  label,
  dot,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  dot?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-mono rounded-[2px] border transition-colors ${
        active
          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]"
          : "border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)]"
      }`}
    >
      {dot && (
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{ backgroundColor: dot }}
          aria-hidden
        />
      )}
      {label}
    </button>
  );
}
