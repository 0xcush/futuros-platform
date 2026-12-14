import { useMemo } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { PageShell } from "@/components/PageShell";
import { useFinancingInstrumentsIndex } from "@/lib/queries";
import { paramName, pickLocalized } from "@/lib/localize-geo";
import type { FinancingInstrumentIndexEntry } from "@/types/financing-instrument";
import {
  typeLabel,
  typeTone,
  tierLabel,
  statusLabel,
  STATUS_TONE,
  TIER_ORDER,
  reimbursableLabel,
  trlLabel,
  pctLabel,
  monthsLabel,
} from "@/lib/instrument-format";

/**
 * /instrumentos — cross-instrument comparator. The one regional product that
 * puts national STI-agency instruments (FINEP, CORFO, ANII…) side by side with
 * the IFIs: TRL window, counterpart %, disbursement speed, native ticket, and
 * a source per figure. Defaults to national-agency-first ordering.
 */

type SortKey =
  | "name"
  | "tier"
  | "type"
  | "ticket"
  | "trl"
  | "counterpart"
  | "speed"
  | "status";

interface Search {
  tier?: string;
  type?: string;
  country?: string;
  sector?: string;
  reimb?: "si" | "no" | "mixed";
  q?: string;
  sort?: SortKey;
  dir?: "asc" | "desc";
  sel?: string;
}

/**
 * Localized instrument name. The catalog's ES base field is `name_es`, not the
 * bare `name` that pickLocalized expects, so shim it onto the picker's
 * `base` / `base_en` convention. `name_pt` is absent from the catalog today —
 * PT therefore falls back to ES, as does any record without `name_en`.
 */
function instrumentName(
  i: { name_es: string; name_en?: string },
  lang: Lang,
): string {
  return pickLocalized({ name: i.name_es, name_en: i.name_en }, "name", lang);
}

function fmtUsd(n: number): string {
  if (n >= 1e9) return `US$${(n / 1e9).toFixed(1)} B`;
  if (n >= 1e6) return `US$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} M`;
  if (n >= 1e3) return `US$${Math.round(n / 1e3)} k`;
  return `US$${n}`;
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-2.5 py-1 text-[11px] font-mono uppercase tracking-wider rounded-[2px] border transition-colors ${
        active
          ? "bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]"
          : "bg-[var(--paper)] text-[var(--ink-2)] border-[var(--hairline-2)] hover:border-[var(--ink-3)]"
      }`}
    >
      {children}
    </button>
  );
}

export function InstrumentosPage() {
  const t = useT();
  const { lang } = useLang();
  const { data: index, isPending, isError } = useFinancingInstrumentsIndex();
  const search = useSearch({ strict: false }) as Search;
  const navigate = useNavigate();

  const setSearch = (patch: Partial<Search>) => {
    navigate({ to: "/instrumentos", search: { ...search, ...patch }, replace: true });
  };

  const all = index ?? [];

  // Distinct values for the dropdowns (computed from data, so they stay honest).
  const { tiers, types, countries, sectors } = useMemo(() => {
    const t = new Set<string>();
    const ty = new Set<string>();
    const c = new Set<string>();
    const s = new Set<string>();
    for (const i of all) {
      if (i.agency_tier) t.add(i.agency_tier);
      ty.add(i.type);
      c.add(i.countries_eligible);
      for (const sec of i.sectors) s.add(sec);
    }
    return {
      tiers: [...t].sort((a, b) => (TIER_ORDER[a] ?? 9) - (TIER_ORDER[b] ?? 9)),
      types: [...ty].sort(),
      countries: [...c].sort(),
      // The catalog's `sectors` are eje slugs, so they sort on the resolved eje
      // name rather than on the slug — alphabetical in whatever language is on.
      sectors: [...s].sort((a, b) =>
        paramName(a, lang).localeCompare(paramName(b, lang), lang),
      ),
    };
  }, [all, lang]);

  const sortKey: SortKey = search.sort ?? "tier";
  const dir = search.dir ?? "asc";
  const q = (search.q ?? "").trim().toLowerCase();

  const filtered = useMemo(() => {
    let rows = all.filter((i) => {
      if (search.tier && i.agency_tier !== search.tier) return false;
      if (search.type && i.type !== search.type) return false;
      if (search.country && i.countries_eligible !== search.country) return false;
      if (search.sector && !i.sectors.includes(search.sector)) return false;
      if (search.reimb) {
        const want =
          search.reimb === "si" ? true : search.reimb === "no" ? false : "mixed";
        if (i.reimbursable !== want) return false;
      }
      if (q) {
        const hay = `${i.name_es} ${i.name_en ?? ""} ${i.issuer} ${i.countries_eligible}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const mul = dir === "asc" ? 1 : -1;
    const cmp = (a: FinancingInstrumentIndexEntry, b: FinancingInstrumentIndexEntry): number => {
      switch (sortKey) {
        case "name":
          return instrumentName(a, lang).localeCompare(instrumentName(b, lang)) * mul;
        case "tier":
          return (
            ((TIER_ORDER[a.agency_tier ?? ""] ?? 9) - (TIER_ORDER[b.agency_tier ?? ""] ?? 9)) * mul ||
            a.ticket_min_usd - b.ticket_min_usd
          );
        case "type":
          return a.type.localeCompare(b.type) * mul;
        case "ticket":
          return (a.ticket_min_usd - b.ticket_min_usd) * mul;
        case "trl":
          return ((a.trl_min ?? 99) - (b.trl_min ?? 99)) * mul;
        case "counterpart":
          return ((a.counterpart_pct ?? 999) - (b.counterpart_pct ?? 999)) * mul;
        case "speed":
          return ((a.disbursement_lag_months ?? 999) - (b.disbursement_lag_months ?? 999)) * mul;
        case "status":
          return (a.status ?? "").localeCompare(b.status ?? "") * mul;
        default:
          return 0;
      }
    };
    return [...rows].sort(cmp);
  }, [all, search.tier, search.type, search.country, search.sector, search.reimb, q, sortKey, dir, lang]);

  const selected = (search.sel ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 4);
  const selectedRows = selected
    .map((slug) => all.find((i) => i.slug === slug))
    .filter((x): x is FinancingInstrumentIndexEntry => !!x);

  const toggleSel = (slug: string) => {
    const set = new Set(selected);
    if (set.has(slug)) set.delete(slug);
    else if (set.size < 4) set.add(slug);
    setSearch({ sel: [...set].join(",") || undefined });
  };

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSearch({ dir: dir === "asc" ? "desc" : "asc" });
    else setSearch({ sort: key, dir: "asc" });
  };

  const Th = ({ k, children, num }: { k: SortKey; children: React.ReactNode; num?: boolean }) => (
    <th
      onClick={() => toggleSort(k)}
      className={`px-2 py-2 font-mono uppercase tracking-wider text-[10px] text-[var(--ink-3)] cursor-pointer hover:text-[var(--ink)] select-none ${
        num ? "text-right" : "text-left"
      }`}
    >
      {children}
      {sortKey === k ? <span className="ml-1">{dir === "asc" ? "▲" : "▼"}</span> : null}
    </th>
  );

  const hasFilters =
    search.tier || search.type || search.country || search.sector || search.reimb || q;

  return (
    <PageShell crumb={t("routes-instrumentos.crumb")} title={t("routes-instrumentos.title")} width="full">
      <p className="text-[14px] text-[var(--ink-2)] max-w-[760px] mb-6 leading-relaxed">
        {t("routes-instrumentos.intro_before", { count: all.length })}
        <strong className="text-[var(--ink)]">{t("routes-instrumentos.intro_strong")}</strong>
        {t("routes-instrumentos.intro_after")}
      </p>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input
          value={search.q ?? ""}
          onChange={(e) => setSearch({ q: e.target.value || undefined })}
          placeholder={t("routes-instrumentos.search_placeholder")}
          className="px-2.5 py-1.5 text-[12px] bg-[var(--paper)] border border-[var(--hairline-2)] rounded-[2px] text-[var(--ink)] w-[220px] focus:outline-none focus:border-[var(--ink-3)]"
        />
        <select
          value={search.tier ?? ""}
          onChange={(e) => setSearch({ tier: e.target.value || undefined })}
          className="px-2 py-1.5 text-[12px] bg-[var(--paper)] border border-[var(--hairline-2)] rounded-[2px] text-[var(--ink-2)]"
        >
          <option value="">{t("routes-instrumentos.filter_tier_all")}</option>
          {tiers.map((tv) => (
            <option key={tv} value={tv}>{tierLabel(t, tv)}</option>
          ))}
        </select>
        <select
          value={search.type ?? ""}
          onChange={(e) => setSearch({ type: e.target.value || undefined })}
          className="px-2 py-1.5 text-[12px] bg-[var(--paper)] border border-[var(--hairline-2)] rounded-[2px] text-[var(--ink-2)]"
        >
          <option value="">{t("routes-instrumentos.filter_type_all")}</option>
          {types.map((tv) => (
            <option key={tv} value={tv}>{typeLabel(t, tv)}</option>
          ))}
        </select>
        <select
          value={search.country ?? ""}
          onChange={(e) => setSearch({ country: e.target.value || undefined })}
          className="px-2 py-1.5 text-[12px] bg-[var(--paper)] border border-[var(--hairline-2)] rounded-[2px] text-[var(--ink-2)] max-w-[180px]"
        >
          <option value="">{t("routes-instrumentos.filter_country_all")}</option>
          {countries.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select
          value={search.sector ?? ""}
          onChange={(e) => setSearch({ sector: e.target.value || undefined })}
          className="px-2 py-1.5 text-[12px] bg-[var(--paper)] border border-[var(--hairline-2)] rounded-[2px] text-[var(--ink-2)]"
        >
          <option value="">{t("routes-instrumentos.filter_sector_all")}</option>
          {sectors.map((s) => (
            <option key={s} value={s}>{paramName(s, lang)}</option>
          ))}
        </select>
        <Chip active={search.reimb === "no"} onClick={() => setSearch({ reimb: search.reimb === "no" ? undefined : "no" })}>
          {t("routes-instrumentos.chip_non_reimbursable")}
        </Chip>
        <Chip active={search.reimb === "si"} onClick={() => setSearch({ reimb: search.reimb === "si" ? undefined : "si" })}>
          {t("routes-instrumentos.chip_reimbursable")}
        </Chip>
        {hasFilters && (
          <button
            onClick={() => setSearch({ tier: undefined, type: undefined, country: undefined, sector: undefined, reimb: undefined, q: undefined })}
            className="text-[11px] font-mono text-[var(--ink-3)] underline underline-offset-2 hover:text-[var(--ink)]"
          >
            {t("routes-instrumentos.clear")}
          </button>
        )}
      </div>

      <div className="text-[11px] font-mono text-[var(--ink-3)] mb-2">
        {isPending
          ? t("routes-instrumentos.loading")
          : isError
            ? t("routes-instrumentos.error")
            : t("routes-instrumentos.count_status", { filtered: filtered.length, all: all.length })}
        {selectedRows.length > 0 &&
          t("routes-instrumentos.selected_suffix", { count: selectedRows.length })}
      </div>

      {/* Side-by-side compare panel */}
      {selectedRows.length >= 2 && (
        <ComparePanel rows={selectedRows} onClear={() => setSearch({ sel: undefined })} />
      )}

      {/* Matrix */}
      {!isPending && !isError && (
        <div className="overflow-x-auto border border-[var(--hairline)] rounded-[2px]">
          <table className="w-full border-collapse text-[12px]">
            <thead className="bg-[var(--paper)] border-b border-[var(--hairline)]">
              <tr>
                <th className="px-2 py-2 w-[28px]"></th>
                <Th k="name">{t("routes-instrumentos.th_instrument")}</Th>
                <Th k="tier">{t("routes-instrumentos.th_tier")}</Th>
                <Th k="type">{t("routes-instrumentos.th_type")}</Th>
                <Th k="ticket" num>{t("routes-instrumentos.th_ticket")}</Th>
                <th className="px-2 py-2 font-mono uppercase tracking-wider text-[10px] text-[var(--ink-3)] text-right">{t("routes-instrumentos.th_native")}</th>
                <Th k="trl" num>{t("routes-instrumentos.th_trl")}</Th>
                <Th k="counterpart" num>{t("routes-instrumentos.th_counterpart")}</Th>
                <Th k="speed" num>{t("routes-instrumentos.th_disbursement")}</Th>
                <Th k="status">{t("routes-instrumentos.th_status")}</Th>
                <th className="px-2 py-2 font-mono uppercase tracking-wider text-[10px] text-[var(--ink-3)] text-left">{t("routes-instrumentos.th_source")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((i) => {
                const isSel = selected.includes(i.slug);
                return (
                  <tr
                    key={i.slug}
                    className={`border-b border-[var(--hairline-2)] hover:bg-[var(--paper)] ${isSel ? "bg-[var(--paper)]" : ""}`}
                  >
                    <td className="px-2 py-2 align-top">
                      <input
                        type="checkbox"
                        checked={isSel}
                        onChange={() => toggleSel(i.slug)}
                        disabled={!isSel && selected.length >= 4}
                        aria-label={t("routes-instrumentos.compare_aria", { name: instrumentName(i, lang) })}
                      />
                    </td>
                    <td className="px-2 py-2 align-top">
                      <a
                        href={i.application_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[var(--ink)] hover:text-[var(--accent-2)] hover:underline underline-offset-2 leading-snug"
                      >
                        {instrumentName(i, lang)}
                      </a>
                      <div className="text-[10px] font-mono text-[var(--ink-3)] mt-0.5">{i.issuer}</div>
                    </td>
                    <td className="px-2 py-2 align-top">
                      <span className={`text-[10px] font-mono ${i.agency_tier === "national-agency" ? "text-[var(--accent)]" : "text-[var(--ink-2)]"}`}>
                        {tierLabel(t, i.agency_tier)}
                      </span>
                    </td>
                    <td className="px-2 py-2 align-top">
                      <span className={`inline-block px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider rounded-[2px] border ${typeTone(i.type)}`}>
                        {typeLabel(t, i.type)}
                      </span>
                    </td>
                    <td className="px-2 py-2 align-top text-right font-mono text-[11px] text-[var(--ink-2)] whitespace-nowrap">
                      {fmtUsd(i.ticket_min_usd)}<span className="text-[var(--ink-3)]"> – </span>{fmtUsd(i.ticket_max_usd)}
                    </td>
                    <td className="px-2 py-2 align-top text-right font-mono text-[10px] text-[var(--ink-3)] whitespace-nowrap">
                      {i.ticket_native_label ?? "—"}
                    </td>
                    <td className="px-2 py-2 align-top text-right font-mono text-[11px] text-[var(--ink-2)] whitespace-nowrap">
                      {trlLabel(i.trl_min, i.trl_max).replace("TRL ", "")}
                    </td>
                    <td className="px-2 py-2 align-top text-right font-mono text-[11px] text-[var(--ink-2)]">
                      {pctLabel(i.counterpart_pct)}
                    </td>
                    <td className="px-2 py-2 align-top text-right font-mono text-[11px] text-[var(--ink-2)]">
                      {monthsLabel(i.disbursement_lag_months)}
                    </td>
                    <td className="px-2 py-2 align-top">
                      {i.status ? (
                        <span className={`inline-block px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider rounded-[2px] border ${STATUS_TONE[i.status] ?? ""}`}>
                          {statusLabel(t, i.status)}
                        </span>
                      ) : (
                        <span className="text-[var(--ink-3)]">—</span>
                      )}
                    </td>
                    <td className="px-2 py-2 align-top">
                      {i.source ? (
                        <a
                          href={i.source.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[10px] font-mono text-[var(--accent-2)] hover:text-[var(--accent)] hover:underline underline-offset-2"
                          title={i.source.label}
                        >
                          {i.source.year} ↗
                        </a>
                      ) : (
                        <span className="text-[var(--ink-3)] text-[10px]">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-2 py-6 text-center text-[12px] text-[var(--ink-3)]">
                    {t("routes-instrumentos.empty")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-[10px] font-mono text-[var(--ink-3)] mt-4 max-w-[760px] leading-relaxed">
        {t("routes-instrumentos.footnote")}
      </p>
    </PageShell>
  );
}

function ComparePanel({
  rows,
  onClear,
}: {
  rows: FinancingInstrumentIndexEntry[];
  onClear: () => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const ROWS: { label: string; render: (i: FinancingInstrumentIndexEntry) => React.ReactNode }[] = [
    { label: t("routes-instrumentos.row_issuer"), render: (i) => i.issuer },
    { label: t("routes-instrumentos.row_tier"), render: (i) => tierLabel(t, i.agency_tier) },
    { label: t("routes-instrumentos.row_type"), render: (i) => typeLabel(t, i.type) },
    { label: t("routes-instrumentos.row_reimbursable"), render: (i) => reimbursableLabel(t, i.reimbursable) },
    { label: t("routes-instrumentos.row_ticket_usd"), render: (i) => `${fmtUsd(i.ticket_min_usd)} – ${fmtUsd(i.ticket_max_usd)}` },
    { label: t("routes-instrumentos.row_ticket_native"), render: (i) => i.ticket_native_label ?? "—" },
    { label: t("routes-instrumentos.row_trl_window"), render: (i) => trlLabel(i.trl_min, i.trl_max) },
    { label: t("routes-instrumentos.row_counterpart"), render: (i) => pctLabel(i.counterpart_pct) },
    { label: t("routes-instrumentos.row_disbursement_lag"), render: (i) => monthsLabel(i.disbursement_lag_months) },
    { label: t("routes-instrumentos.row_status"), render: (i) => statusLabel(t, i.status) },
    { label: t("routes-instrumentos.row_eligibility"), render: (i) => i.countries_eligible },
    {
      label: t("routes-instrumentos.row_source"),
      render: (i) =>
        i.source ? (
          <a href={i.source.url} target="_blank" rel="noopener noreferrer" className="text-[var(--accent-2)] hover:underline">
            {i.source.label} ({i.source.year}) ↗
          </a>
        ) : (
          "—"
        ),
    },
  ];
  return (
    <div className="mb-5 border border-[var(--hairline)] rounded-[2px] overflow-x-auto">
      <div className="flex items-center justify-between px-3 py-2 bg-[var(--paper)] border-b border-[var(--hairline)]">
        <span className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)]">{t("routes-instrumentos.compare_title")}</span>
        <button onClick={onClear} className="text-[11px] font-mono text-[var(--ink-3)] underline underline-offset-2 hover:text-[var(--ink)]">
          {t("routes-instrumentos.remove_selection")}
        </button>
      </div>
      <table className="w-full border-collapse text-[12px]">
        <thead>
          <tr className="border-b border-[var(--hairline-2)]">
            <th className="px-3 py-2 text-left font-mono uppercase tracking-wider text-[10px] text-[var(--ink-3)] w-[150px]"></th>
            {rows.map((i) => (
              <th key={i.slug} className="px-3 py-2 text-left text-[12px] text-[var(--ink)] align-bottom leading-snug">
                {instrumentName(i, lang)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map((r) => (
            <tr key={r.label} className="border-b border-[var(--hairline-2)]">
              <td className="px-3 py-1.5 font-mono uppercase tracking-wider text-[10px] text-[var(--ink-3)] align-top">{r.label}</td>
              {rows.map((i) => (
                <td key={i.slug} className="px-3 py-1.5 text-[11px] text-[var(--ink-2)] align-top">
                  {r.render(i)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
