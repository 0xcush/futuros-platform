import { useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type {
  ColombiaDeptCode,
  CounterpartyType,
  FondoLedgerEntry,
  ReconstructionProject,
} from "@/types/colombia";
import { COLOMBIA_DEPT_NAMES } from "@/types/colombia";
import { useLang, useT } from "@/i18n/I18nProvider";
import { CopAmount } from "@/components/colombia/shared/CopAmount";
import { RevealGroup } from "@/components/colombia/shared/motion";
import { shortHash } from "./chain";
import { CopyButton, CrossStreamLink, DATE_LOCALE, Pill } from "./ui";

/**
 * Every movement of the fund, in one table.
 *
 * Two design commitments worth naming. First, nothing is paginated away: the
 * list is virtualized so all 79 rows (and the 50,000 a real fund would have)
 * live in one scroll, because "page 4 of 812" is how a public ledger stops being
 * read. Second, the row is expandable rather than linked: the full record —
 * exact peso amount, instrument, supporting document, both hashes — opens in
 * place, so checking a transfer never costs the reader their position in the
 * list.
 */

export type DirectionFilter = "all" | "in" | "out";
export type AmountBucket = "all" | "lt1000m" | "1000m_10000m" | "gt10000m";

export interface LedgerFilters {
  direction: DirectionFilter;
  type: CounterpartyType | "all";
  dept: ColombiaDeptCode | "all";
  amount: AmountBucket;
  q: string;
}

export const EMPTY_FILTERS: LedgerFilters = {
  direction: "all",
  type: "all",
  dept: "all",
  amount: "all",
  q: "",
};

const COUNTERPARTY_TYPES: CounterpartyType[] = [
  "nacion",
  "multilateral",
  "internacional",
  "privado",
  "persona",
];

const AMOUNT_BUCKETS: Array<{ id: AmountBucket; min: number; max: number }> = [
  { id: "all", min: 0, max: Infinity },
  { id: "lt1000m", min: 0, max: 1_000_000_000 },
  { id: "1000m_10000m", min: 1_000_000_000, max: 10_000_000_000 },
  { id: "gt10000m", min: 10_000_000_000, max: Infinity },
];

/** Pure so the filter logic is testable and the component stays a renderer. */
export function applyFilters(
  entries: FondoLedgerEntry[],
  filters: LedgerFilters,
  deptOf: (projectId: string | undefined) => ColombiaDeptCode | undefined,
): FondoLedgerEntry[] {
  const bucket = AMOUNT_BUCKETS.find((b) => b.id === filters.amount) ?? AMOUNT_BUCKETS[0];
  const q = filters.q.trim().toLowerCase();
  return entries.filter((e) => {
    if (filters.direction !== "all" && e.direction !== filters.direction) return false;
    if (filters.type !== "all" && e.counterparty_type !== filters.type) return false;
    if (filters.dept !== "all" && deptOf(e.project_id) !== filters.dept) return false;
    if (e.amount_cop < bucket.min || e.amount_cop >= bucket.max) return false;
    if (!q) return true;
    return (
      e.id.toLowerCase().includes(q) ||
      e.counterparty.toLowerCase().includes(q) ||
      e.instrument.toLowerCase().includes(q) ||
      e.description.toLowerCase().includes(q) ||
      (e.project_id ?? "").toLowerCase().includes(q) ||
      e.hash.startsWith(q)
    );
  });
}

const GRID = "110px 46px 130px minmax(180px,1.4fr) 108px minmax(160px,1fr) 104px 96px";

export function LedgerTable({
  entries,
  projects,
  filters,
  onFilters,
}: {
  entries: FondoLedgerEntry[];
  projects: ReconstructionProject[];
  filters: LedgerFilters;
  onFilters: (next: LedgerFilters) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);

  const projectById = useMemo(
    () => new Map(projects.map((p) => [p.project_id, p])),
    [projects],
  );
  const deptOf = useMemo(
    () => (projectId: string | undefined) =>
      projectId ? projectById.get(projectId)?.dept_code : undefined,
    [projectById],
  );

  const rows = useMemo(
    () => applyFilters(entries, filters, deptOf),
    [entries, filters, deptOf],
  );
  /** Identity of the current result set — changing it re-runs the list fade. */
  const filterKey = `${filters.direction}|${filters.type}|${filters.dept}|${filters.amount}|${filters.q}`;

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 33,
    overscan: 14,
  });

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const set = <K extends keyof LedgerFilters>(key: K, value: LedgerFilters[K]) =>
    onFilters({ ...filters, [key]: value });

  return (
    <div>
      <div className="flex flex-col gap-2">
        <FilterRow label={t("colombia.fondo.ledger.f_direction")}>
          {(["all", "in", "out"] as DirectionFilter[]).map((d) => (
            <Pill key={d} active={filters.direction === d} onClick={() => set("direction", d)}>
              {t(`colombia.fondo.ledger.dir_${d}`)}
            </Pill>
          ))}
        </FilterRow>

        <FilterRow label={t("colombia.fondo.ledger.f_type")}>
          <Pill active={filters.type === "all"} onClick={() => set("type", "all")}>
            {t("colombia.fondo.ledger.dir_all")}
          </Pill>
          {COUNTERPARTY_TYPES.map((ct) => (
            <Pill key={ct} active={filters.type === ct} onClick={() => set("type", ct)}>
              {t(`colombia.fondo.type.${ct}`)}
            </Pill>
          ))}
        </FilterRow>

        <FilterRow label={t("colombia.fondo.ledger.f_dept")}>
          <Pill active={filters.dept === "all"} onClick={() => set("dept", "all")}>
            {t("colombia.fondo.ledger.dir_all")}
          </Pill>
          {(Object.keys(COLOMBIA_DEPT_NAMES) as ColombiaDeptCode[]).map((code) => (
            <Pill key={code} active={filters.dept === code} onClick={() => set("dept", code)}>
              {COLOMBIA_DEPT_NAMES[code]}
            </Pill>
          ))}
        </FilterRow>

        <FilterRow label={t("colombia.fondo.ledger.f_amount")}>
          {AMOUNT_BUCKETS.map((b) => (
            <Pill key={b.id} active={filters.amount === b.id} onClick={() => set("amount", b.id)}>
              {t(`colombia.fondo.ledger.amt_${b.id}`)}
            </Pill>
          ))}
        </FilterRow>

        <div className="flex flex-wrap items-center gap-2">
          <label className="kicker w-[96px] shrink-0" htmlFor="fondo-q">
            {t("colombia.fondo.ledger.f_search")}
          </label>
          <input
            id="fondo-q"
            value={filters.q}
            onChange={(e) => set("q", e.target.value)}
            placeholder={t("colombia.fondo.ledger.search_placeholder")}
            className="w-full max-w-[380px] rounded-[2px] border border-[var(--hairline)] bg-[var(--paper)] px-2 py-1 font-mono text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--accent)] focus:outline-none"
          />
          <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">
            {t("colombia.fondo.ledger.showing", {
              n: String(rows.length),
              total: String(entries.length),
            })}
          </span>
          <Pill onClick={() => onFilters(EMPTY_FILTERS)}>{t("colombia.fondo.ledger.reset")}</Pill>
        </div>
      </div>

      <div className="mt-3 overflow-x-auto border border-[var(--hairline)] rounded-[2px]">
        <div className="min-w-[1020px]">
          <div
            className="grid gap-2 border-b border-[var(--hairline)] bg-[var(--bg-soft)] px-3 py-1.5 font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)]"
            style={{ gridTemplateColumns: GRID }}
          >
            <span>{t("colombia.fondo.ledger.col_ts")}</span>
            <span>{t("colombia.fondo.ledger.col_dir")}</span>
            <span className="text-right">{t("colombia.fondo.ledger.col_amount")}</span>
            <span>{t("colombia.fondo.ledger.col_counterparty")}</span>
            <span>{t("colombia.fondo.ledger.col_type")}</span>
            <span>{t("colombia.fondo.ledger.col_instrument")}</span>
            <span>{t("colombia.fondo.ledger.col_project")}</span>
            <span>{t("colombia.fondo.ledger.col_hash")}</span>
          </div>

          {rows.length === 0 ? (
            <div className="px-3 py-8 text-center">
              <div className="kicker">{t("colombia.fondo.ledger.empty_kicker")}</div>
              <p className="mt-1 text-xs text-[var(--ink-3)]">{t("colombia.fondo.ledger.empty")}</p>
            </div>
          ) : (
            <div ref={scrollRef} className="max-h-[520px] overflow-y-auto">
              {/* A filter change fades the result set in once, at list level.
                  Per-row entry animations are not an option here: the rows are
                  absolutely positioned by the virtualizer, and an animated
                  transform would fight the transform that places them. */}
              <RevealGroup
                mode="group"
                trigger={filterKey}
                style={{ height: virtualizer.getTotalSize(), position: "relative" }}
              >
                {virtualizer.getVirtualItems().map((item) => {
                  const entry = rows[item.index];
                  return (
                    <div
                      key={entry.id}
                      data-index={item.index}
                      ref={virtualizer.measureElement}
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: "100%",
                        transform: `translateY(${item.start}px)`,
                      }}
                    >
                      <Row
                        entry={entry}
                        project={entry.project_id ? projectById.get(entry.project_id) : undefined}
                        open={expanded.has(entry.id)}
                        onToggle={() => toggle(entry.id)}
                        lang={lang}
                        t={t}
                      />
                    </div>
                  );
                })}
              </RevealGroup>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="kicker w-[96px] shrink-0">{label}</span>
      {children}
    </div>
  );
}

function Row({
  entry,
  project,
  open,
  onToggle,
  lang,
  t,
}: {
  entry: FondoLedgerEntry;
  project?: ReconstructionProject;
  open: boolean;
  onToggle: () => void;
  lang: keyof typeof DATE_LOCALE;
  t: (k: string, p?: Record<string, string | number>) => string;
}) {
  const inbound = entry.direction === "in";
  return (
    <div className="border-b border-[var(--hairline-2)]">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={`grid w-full gap-2 px-3 py-1.5 text-left transition-colors hover:bg-[var(--paper-2)] ${open ? "bg-[var(--paper-2)]" : ""}`}
        style={{ gridTemplateColumns: GRID }}
      >
        <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">
          {new Date(entry.ts).toLocaleDateString(DATE_LOCALE[lang], {
            day: "2-digit",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          })}
        </span>
        <span
          className={`font-mono text-[10px] ${inbound ? "text-[var(--good)]" : "text-[var(--ink-2)]"}`}
        >
          {inbound ? "↓ in" : "↑ out"}
        </span>
        <span className="text-right">
          <CopAmount cop={entry.amount_cop} mode="compact" size="xs" />
        </span>
        <span className="truncate text-[11px] text-[var(--ink)]">{entry.counterparty}</span>
        <span className="font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)]">
          {t(`colombia.fondo.type.${entry.counterparty_type}`)}
        </span>
        <span className="truncate text-[11px] text-[var(--ink-2)]">{entry.instrument}</span>
        <span className="truncate font-mono text-[10px] text-[var(--ink-3)]">
          {entry.project_id ?? "—"}
        </span>
        <span className="font-mono text-[10px] text-[var(--ink-3)]">{shortHash(entry.hash)}</span>
      </button>

      {open && (
        <div className="border-t border-[var(--hairline-2)] bg-[var(--bg-soft)] px-3 py-3">
          <div className="grid gap-3 md:grid-cols-3">
            <Field label={t("colombia.fondo.ledger.col_amount")}>
              <CopAmount cop={entry.amount_cop} usd={entry.amount_usd} mode="exact" showUsd />
            </Field>
            <Field label={t("colombia.fondo.ledger.detail_id")}>
              <code className="font-mono text-[11px] text-[var(--ink)]">{entry.id}</code>
            </Field>
            <Field label={t("colombia.fondo.ledger.col_ts")}>
              <span className="font-mono text-[11px] text-[var(--ink)]">
                {new Date(entry.ts).toLocaleString(DATE_LOCALE[lang])}
              </span>
            </Field>
            <Field label={t("colombia.fondo.ledger.detail_description")}>
              <span className="text-xs text-[var(--ink-2)]">{entry.description}</span>
            </Field>
            {project && (
              <Field label={t("colombia.fondo.ledger.col_project")}>
                <CrossStreamLink
                  to={`/colombia/reconstruccion/${project.project_id}`}
                  className="text-xs text-[var(--accent)] hover:underline"
                >
                  {project.name} ↗
                </CrossStreamLink>
                <div className="mt-0.5 font-mono text-[9px] text-[var(--ink-3)]">
                  {COLOMBIA_DEPT_NAMES[project.dept_code]}
                  {project.municipality ? ` · ${project.municipality}` : ""}
                </div>
              </Field>
            )}
            {entry.doc_url && (
              <Field label={t("colombia.fondo.ledger.detail_doc")}>
                <a
                  href={entry.doc_url}
                  target="_blank"
                  rel="noreferrer"
                  className="break-all font-mono text-[10px] text-[var(--accent)] hover:underline"
                >
                  {entry.doc_url} ↗
                </a>
              </Field>
            )}
          </div>

          <div className="mt-3 border-t border-[var(--hairline)] pt-2">
            <HashLine
              label={t("colombia.fondo.ledger.detail_prev_hash")}
              value={entry.prev_hash}
              t={t}
            />
            <HashLine label={t("colombia.fondo.ledger.detail_hash")} value={entry.hash} t={t} />
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)]">{label}</div>
      <div className="mt-0.5">{children}</div>
    </div>
  );
}

function HashLine({
  label,
  value,
  t,
}: {
  label: string;
  value: string;
  t: (k: string, p?: Record<string, string | number>) => string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 py-0.5">
      <span className="w-[86px] shrink-0 font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)]">
        {label}
      </span>
      <code className="break-all font-mono text-[10px] text-[var(--ink-2)]">{value}</code>
      <CopyButton
        value={value}
        label={t("colombia.fondo.copy")}
        copiedLabel={t("colombia.fondo.copied")}
      />
    </div>
  );
}
