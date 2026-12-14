import { useMemo, useState } from "react";
import { GovernanceNav } from "@/components/governance/GovernanceNav";
import { TopNav } from "@/components/TopNav";
import { useT } from "@/i18n/I18nProvider";
import { OracleRow } from "@/components/governance/OracleRow";
import { OracleCard } from "@/components/governance/OracleCard";
import { OracleDrawer } from "@/components/governance/OracleDrawer";
import { ProvenanceFooter } from "@/components/governance/ProvenanceFooter";
import { FlagPill } from "@/components/governance/FlagPill";
import { Callout } from "@/components/Callout";
import { ListSkeleton } from "@/components/ui/ListSkeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { PARAMETERS } from "@/data/parameters";
import { countryByIso } from "@/data/geographies";
import { useOracleData } from "@/lib/queries";
import { useIsMobile } from "@/lib/use-media-query";
import { haptic } from "@/lib/haptics";
import type { Bill, FlagKind } from "@/components/governance/types";
import type { ParameterSlug } from "@/shared";

const FLAGS: FlagKind[] = ["risk", "conflict", "opportunity", "watch"];

export function GovernanceOraclePage() {
  const { data, isPending, isError, refetch } = useOracleData();
  const bills = data ?? [];

  // Coverage derived from the loaded bills (never a hardcoded subset), sorted
  // alphabetically by Spanish display name.
  const countryIsos = useMemo(() => {
    return [...new Set(bills.map((b) => b.country))].sort((a, b) =>
      (countryByIso(a)?.name ?? a).localeCompare(countryByIso(b)?.name ?? b, "es"),
    );
  }, [bills]);

  // Latest per-bill analysis timestamp — the footer reports data, not a literal.
  const lastRanAt = useMemo(() => {
    let max = "";
    for (const b of bills) {
      const r = b.ai_provenance?.ran_at ?? "";
      if (r > max) max = r;
    }
    return max || "—";
  }, [bills]);

  const [country, setCountry] = useState<string | "all">("all");
  const [param, setParam] = useState<ParameterSlug | "all">("all");
  const [flag, setFlag] = useState<FlagKind | "all">("all");
  const [search, setSearch] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const isMobile = useIsMobile();

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return bills.filter((b) => {
      if (country !== "all" && b.country !== country) return false;
      if (param !== "all" && !b.parameters.includes(param)) return false;
      if (flag !== "all" && b.flag !== flag) return false;
      if (term && !`${b.title} ${b.bill_id} ${b.sponsor}`.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [bills, country, param, flag, search]);

  const active = activeId ? bills.find((b) => b.id === activeId) ?? null : null;

  const counts = useMemo(() => {
    const c = { risk: 0, conflict: 0, opportunity: 0, watch: 0 } satisfies Record<FlagKind, number>;
    for (const b of filtered) c[b.flag]++;
    return c;
  }, [filtered]);

  const t = useT();

  const clearFilters = () => {
    haptic.tick();
    setCountry("all");
    setParam("all");
    setFlag("all");
    setSearch("");
  };

  const clearFiltersPill = (
    <button
      type="button"
      onClick={clearFilters}
      className="tap-bounce tap-target text-[10px] font-mono uppercase tracking-wider px-3 py-1.5 border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent-2)] rounded-[2px]"
    >
      {t("empty.clear_filters")}
    </button>
  );

  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav crumb={`${t("nav.governance")} · oracle`} />
      <GovernanceNav />

      <main className="max-w-[1400px] mx-auto px-6 py-8 pb-24 md:pb-12 w-full">
        <header className="mb-6 max-w-3xl">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3">
            {t("routes-governance-oracle.kicker")}
          </p>
          <h1 className="text-[24px] md:text-[28px] leading-tight text-[var(--ink)] mb-3">
            {t("routes-governance-oracle.title")}
          </h1>
          <p className="text-[14px] leading-7 text-[var(--ink-2)]">
            {t("routes-governance-oracle.intro_1", {
              count: bills.length,
              countries: countryIsos.length,
            })}
            <span className="font-mono text-[10px] uppercase tracking-wider mx-1 bg-[var(--paper-2)] border border-[var(--hairline)] rounded px-1 py-0">
              {t("routes-governance-oracle.demo_badge")}
            </span>
            {t("routes-governance-oracle.intro_2")}
          </p>
        </header>

        {isError && (
          <Callout kind="warn" label={t("routes-governance-oracle.error_label")}>
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <span>{t("routes-governance-oracle.error_load")}</span>
              <button
                onClick={() => void refetch()}
                className="font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/60 hover:text-[var(--ink)] transition-colors tap-target"
              >
                {t("routes-governance-oracle.retry")}
              </button>
            </div>
          </Callout>
        )}

        <section className="grid grid-cols-2 md:grid-cols-7 gap-2 mb-6">
          <article className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3">
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)] mb-1">
              {t("routes-governance-oracle.stat_filtered")}
            </div>
            <div className="text-[24px] tabular-nums text-[var(--ink)]">{filtered.length}</div>
          </article>
          <article className="bg-[var(--paper)] border border-[var(--bad)]/40 rounded-[2px] p-3">
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--bad)] mb-1">
              {t("routes-governance-oracle.stat_risk")}
            </div>
            <div className="text-[24px] tabular-nums text-[var(--ink)]">{counts.risk}</div>
          </article>
          <article className="bg-[var(--paper)] border border-[var(--warn)]/40 rounded-[2px] p-3">
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--warn)] mb-1">
              {t("routes-governance-oracle.stat_conflict")}
            </div>
            <div className="text-[24px] tabular-nums text-[var(--ink)]">{counts.conflict}</div>
          </article>
          <article className="bg-[var(--paper)] border border-[var(--accent)]/40 rounded-[2px] p-3">
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)] mb-1">
              {t("routes-governance-oracle.stat_opportunity")}
            </div>
            <div className="text-[24px] tabular-nums text-[var(--ink)]">{counts.opportunity}</div>
          </article>
          <article className="bg-[var(--paper)] border border-[var(--cite)]/40 rounded-[2px] p-3">
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--cite)] mb-1">
              {t("routes-governance-oracle.stat_watch")}
            </div>
            <div className="text-[24px] tabular-nums text-[var(--ink)]">{counts.watch}</div>
          </article>
          <article className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 col-span-2 md:col-span-2">
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)] mb-1">
              {t("routes-governance-oracle.stat_coverage")}
            </div>
            <div className="text-[12px] text-[var(--ink-2)] mt-1">
              {countryIsos.map((c) => {
                const country = countryByIso(c);
                const cnt = bills.filter((b) => b.country === c).length;
                return (
                  <span key={c} className="font-mono text-[10px] uppercase tracking-wider mr-3">
                    {country?.iso2 ?? c}: <span className="text-[var(--ink)]">{cnt}</span>
                  </span>
                );
              })}
            </div>
          </article>
        </section>

        <section
          className="mb-4 sticky bg-[var(--bg)]/95 backdrop-blur z-20 py-3 border-b border-[var(--hairline)]"
          style={{ top: "calc(3rem + env(safe-area-inset-top, 0px))" }}
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <input
              type="search"
              placeholder={t("routes-governance-oracle.search_placeholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-[var(--bg)] border border-[var(--hairline)] focus:border-[var(--accent)]/60 rounded-[2px] px-3 py-1.5 text-[12px] text-[var(--ink)] outline-none w-full sm:w-auto sm:min-w-[260px]"
            />
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="bg-[var(--bg)] border border-[var(--hairline)] rounded-[2px] px-2 py-1.5 text-[11px] text-[var(--ink)] font-mono uppercase tracking-wider"
            >
              <option value="all">{t("routes-governance-oracle.filter_country_all")}</option>
              {countryIsos.map((c) => {
                const country = countryByIso(c);
                return (
                  <option key={c} value={c}>
                    {country?.name ?? c}
                  </option>
                );
              })}
            </select>
            <select
              value={param}
              onChange={(e) => setParam(e.target.value as ParameterSlug)}
              className="bg-[var(--bg)] border border-[var(--hairline)] rounded-[2px] px-2 py-1.5 text-[11px] text-[var(--ink)] font-mono uppercase tracking-wider"
            >
              <option value="all">{t("routes-governance-oracle.filter_param_all")}</option>
              {PARAMETERS.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.name}
                </option>
              ))}
            </select>
            <div role="group" aria-label={t("routes-governance-oracle.filter_flag_group_label")} className="flex items-center gap-1 flex-wrap sm:ml-2">
              {(["all", ...FLAGS] as const).map((f) => {
                const active = flag === f;
                return (
                  <button
                    key={f}
                    onClick={() => {
                      haptic.tick();
                      setFlag(f as typeof flag);
                    }}
                    aria-pressed={active}
                    className={`tap-bounce font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-full border transition-colors ${
                      active
                        ? "bg-[var(--accent-soft)] border-[var(--accent)]/60 text-[var(--accent-2)]"
                        : "border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--ink)]"
                    }`}
                  >
                    {f === "all" ? (
                      t("routes-governance-oracle.filter_flag_all")
                    ) : (
                      <FlagPill flag={f as FlagKind} compact />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {isPending ? (
          <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
            <ListSkeleton rows={8} />
          </section>
        ) : isMobile ? (
          <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] overflow-hidden">
            {filtered.length === 0 ? (
              <EmptyState
                glyph="◌"
                kicker={t("empty.no_results")}
                body={t("empty.no_results.body")}
                cta={clearFiltersPill}
              />
            ) : (
              filtered.map((b) => (
                <OracleCard
                  key={b.id}
                  bill={b}
                  active={activeId === b.id}
                  onClick={() => {
                    haptic.bump();
                    setActiveId(b.id);
                  }}
                />
              ))
            )}
          </section>
        ) : (
          <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] overflow-hidden">
            <table className="w-full text-left">
              <thead className="bg-[var(--paper-2)]/60 border-b border-[var(--hairline)]">
                <tr className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
                  <th className="px-3 py-2.5">{t("routes-governance-oracle.th_country")}</th>
                  <th className="px-3 py-2.5">{t("routes-governance-oracle.th_bill")}</th>
                  <th className="px-3 py-2.5">{t("routes-governance-oracle.th_date")}</th>
                  <th className="px-3 py-2.5">{t("routes-governance-oracle.th_title")}</th>
                  <th className="px-3 py-2.5 hidden lg:table-cell">{t("routes-governance-oracle.th_sponsor")}</th>
                  <th className="px-3 py-2.5 hidden md:table-cell">{t("routes-governance-oracle.th_status")}</th>
                  <th className="px-3 py-2.5">{t("routes-governance-oracle.th_flag")}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <div className="flex flex-col items-center justify-center text-center px-4 py-12" role="status">
                        <div className="empty-glyph" aria-hidden>◌</div>
                        <div className="kicker text-[var(--ink-2)] mb-1.5">{t("empty.no_results")}</div>
                        <p className="text-[13px] leading-6 text-[var(--ink-3)] max-w-[42ch] mb-4">
                          {t("empty.no_results.body")}
                        </p>
                        <div className="mt-1">{clearFiltersPill}</div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filtered.map((b) => (
                    <OracleRow
                      key={b.id}
                      bill={b}
                      active={activeId === b.id}
                      onClick={() => {
                        haptic.bump();
                        setActiveId(b.id);
                      }}
                    />
                  ))
                )}
              </tbody>
            </table>
          </section>
        )}

        <ProvenanceFooter
          className="mt-8"
          model="claude-sonnet-4-6 + claude-opus-4-7 (deep)"
          ranAt={lastRanAt}
        />
      </main>

      <OracleDrawer bill={active} onClose={() => setActiveId(null)} />
    </div>
  );
}
