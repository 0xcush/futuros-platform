import { useEffect, useMemo, useState } from "react";
import { GovernanceNav } from "@/components/governance/GovernanceNav";
import { TopNav } from "@/components/TopNav";
import { useLang, useT } from "@/i18n/I18nProvider";
import { ProposalCard } from "@/components/governance/ProposalCard";
import { ProvenanceFooter } from "@/components/governance/ProvenanceFooter";
import { EmptyState } from "@/components/ui/EmptyState";
import { PARAMETERS } from "@/data/parameters";
import { paramAbbrev } from "@/lib/localize-geo";
import { haptic } from "@/lib/haptics";
import { useCivicSummary } from "@/auth/useCivic";
import type { PolicyProposal } from "@/components/governance/types";
import type { ParameterSlug } from "@/shared";

export function GovernanceProposalsPage() {
  const [proposals, setProposals] = useState<PolicyProposal[]>([]);
  const [filter, setFilter] = useState<ParameterSlug | "all">("all");
  const [scope, setScope] = useState<"all" | "regional" | "national">("all");
  const { summary: voteSummary } = useCivicSummary("vote", "proposal:");
  const { summary: amendmentSummary } = useCivicSummary("amendment", "proposal:");
  const voteCounts = useMemo(() => {
    const out: Record<string, { support: number; concern: number; oppose: number }> = {};
    for (const [target, c] of Object.entries(voteSummary)) out[target.slice("proposal:".length)] = { support: c.support, concern: c.concern, oppose: c.oppose };
    return out;
  }, [voteSummary]);
  const amendmentCounts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [target, c] of Object.entries(amendmentSummary)) out[target.slice("proposal:".length)] = c.count;
    return out;
  }, [amendmentSummary]);

  useEffect(() => {
    void fetch("/data/policies/proposals.json")
      .then((r) => r.json())
      .then((p: PolicyProposal[]) => setProposals(p));
  }, []);

  const filtered = useMemo(() => {
    return proposals.filter((p) => {
      if (filter !== "all" && !p.parameters.includes(filter)) return false;
      if (scope === "regional" && !p.country_scope.includes("regional")) return false;
      if (scope === "national" && p.country_scope.includes("regional")) return false;
      return true;
    });
  }, [proposals, filter, scope]);

  const t = useT();
  const { lang } = useLang();

  const clearFilters = () => {
    haptic.tick();
    setFilter("all");
    setScope("all");
  };

  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav crumb={`${t("nav.governance")} · ${t("routes-governance-propuestas.crumb")}`} />
      <GovernanceNav />

      <main className="max-w-[1400px] mx-auto px-6 py-8 pb-24 md:pb-12 w-full">
        <header className="mb-6 max-w-3xl">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3">
            {t("routes-governance-propuestas.kicker")}
          </p>
          <h1 className="text-[24px] md:text-[28px] leading-tight text-[var(--ink)] mb-3">
            {t("routes-governance-propuestas.heading")}
          </h1>
          <p className="text-[14px] leading-7 text-[var(--ink-2)]">
            {t("routes-governance-propuestas.intro", { count: proposals.length })}
          </p>
        </header>

        <section
          className="mb-6 flex flex-wrap items-center gap-2 sticky bg-[var(--bg)]/95 backdrop-blur z-20 py-3 border-b border-[var(--hairline)]"
          style={{ top: "calc(3rem + env(safe-area-inset-top, 0px))" }}
        >
          <span id="propuestas-filter-param-label" className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)] mr-2">
            {t("routes-governance-propuestas.filter_param_label")}
          </span>
          <div role="group" aria-labelledby="propuestas-filter-param-label" className="contents">
            <button
              onClick={() => {
                haptic.tick();
                setFilter("all");
              }}
              aria-pressed={filter === "all"}
              className={`tap-bounce font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-full border transition-colors ${
                filter === "all"
                  ? "bg-[var(--accent-soft)] border-[var(--accent)]/60 text-[var(--accent-2)]"
                  : "border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--ink)]"
              }`}
            >
              {t("routes-governance-propuestas.filter_all", { count: proposals.length })}
            </button>
            {PARAMETERS.map((p) => {
              const count = proposals.filter((pr) => pr.parameters.includes(p.slug)).length;
              const active = filter === p.slug;
              return (
                <button
                  key={p.slug}
                  onClick={() => {
                    haptic.tick();
                    setFilter(p.slug);
                  }}
                  aria-pressed={active}
                  className={`tap-bounce font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-full border transition-colors ${
                    active
                      ? "bg-[var(--accent-soft)] border-[var(--accent)]/60 text-[var(--accent-2)]"
                      : "border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--ink)]"
                  }`}
                >
                  {p.icon} {paramAbbrev(p.slug, lang)} · {count}
                </button>
              );
            })}
          </div>
          <span id="propuestas-filter-scope-label" className="ml-4 mr-2 font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
            {t("routes-governance-propuestas.scope_label")}
          </span>
          <div role="group" aria-labelledby="propuestas-filter-scope-label" className="contents">
            {(["all", "regional", "national"] as const).map((s) => (
              <button
                key={s}
                onClick={() => {
                  haptic.tick();
                  setScope(s);
                }}
                aria-pressed={scope === s}
                className={`tap-bounce font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-full border transition-colors ${
                  scope === s
                    ? "bg-[var(--accent-soft)] border-[var(--accent)]/60 text-[var(--accent-2)]"
                    : "border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--ink)]"
                }`}
              >
                {s === "all"
                  ? t("routes-governance-propuestas.scope_all")
                  : s === "regional"
                    ? t("routes-governance-propuestas.scope_regional")
                    : t("routes-governance-propuestas.scope_national")}
              </button>
            ))}
          </div>
        </section>

        {filtered.length === 0 ? (
          <EmptyState
            glyph="◌"
            kicker={t("empty.no_results")}
            body={t("empty.no_results.body")}
            cta={
              <button
                type="button"
                onClick={clearFilters}
                className="tap-bounce tap-target text-[10px] font-mono uppercase tracking-wider px-3 py-1.5 border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent-2)] rounded-[2px]"
              >
                {t("empty.clear_filters")}
              </button>
            }
          />
        ) : (
          <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((p) => (
              <li key={p.id}>
                <ProposalCard
                  p={p}
                  voteCounts={voteCounts[p.id]}
                  amendmentCount={amendmentCounts[p.id] ?? 0}
                />
              </li>
            ))}
          </ul>
        )}

        <ProvenanceFooter
          className="mt-10"
          model="claude-opus-4-7"
          // Publication date of this surface (git 749c7a97, 2026-05-06). The
          // previous second-precision timestamp and the two "sha256:" strings
          // were invented: there is no run log and no digest of this page.
          // Keep the middot: JS Date swallows a "(…)" suffix, so the parenthesised
          // form would be reparsed and rendered back as a fake 00:00:00Z instant.
          ranAt="2026-05-06 · fecha de publicación"
        />
      </main>
    </div>
  );
}
