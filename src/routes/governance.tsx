import { Link } from "@tanstack/react-router";
import { GovernanceNav } from "@/components/governance/GovernanceNav";
import { TopNav } from "@/components/TopNav";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { Callout } from "@/components/Callout";
import { Card } from "@/components/Card";
import { ListSkeleton } from "@/components/ui/ListSkeleton";
import { ProvenanceFooter } from "@/components/governance/ProvenanceFooter";
import { RecommendationCard } from "@/components/governance/RecommendationCard";
import { GraveyardChart } from "@/components/governance/GraveyardChart";
import { MechanismMap } from "@/components/governance/MechanismMap";
import { CountryStatusGrid } from "@/components/governance/CountryStatusGrid";
import { CounterNarrativeMatrix } from "@/components/governance/CounterNarrativeMatrix";
import { CounterNarrativeByParam } from "@/components/governance/CounterNarrativeByParam";
import { AsksStack } from "@/components/governance/AsksStack";
import { useGovernanceData } from "@/lib/queries";

// UI language → BCP-47 locale for number formatting. An argument-less
// toLocaleString() follows the reader's OS locale, so two readers who both
// picked EN could see different grouping; "es-419" is byte-identical to en-US
// (wrong for pt-BR), hence the explicit three-way map.
const NUM_LOCALE: Record<Lang, string> = { es: "es", en: "en-US", pt: "pt-BR" };

export function GovernanceIndexPage() {
  const t = useT();
  const { lang } = useLang();
  const { data, isPending, isError, refetch } = useGovernanceData();
  const proposals = data.proposals ?? [];
  const bills = data.bills ?? [];
  const runs = data.runs ?? null;

  const oppByFlag = bills.reduce(
    (acc, b) => {
      acc[b.flag] = (acc[b.flag] ?? 0) + 1;
      return acc;
    },
    { risk: 0, conflict: 0, opportunity: 0 } as Record<string, number>,
  );

  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav crumb={t("nav.governance")} />
      <GovernanceNav />

      <main className="max-w-[1400px] mx-auto px-6 py-8 pb-24 md:pb-12 w-full space-y-8">
        {/* HEADER ─────────────────────────────────────────────── */}
        <header className="max-w-3xl">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3">
            {t("routes-governance.header_eyebrow")}
          </p>
          <h1 className="text-[24px] md:text-[34px] leading-tight text-[var(--ink)] mb-4">
            {t("routes-governance.header_title")}
          </h1>
          <p className="text-[16px] leading-7 text-[var(--ink-2)]">
            {t("routes-governance.header_intro")}
          </p>
        </header>

        {isError ? (
          <Callout kind="warn" label={t("routes-governance.error_label")}>
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <span>{t("routes-governance.error_message")}</span>
              <button
                onClick={() => void refetch()}
                className="font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/60 hover:text-[var(--ink)] transition-colors tap-target"
              >
                {t("routes-governance.error_retry")}
              </button>
            </div>
          </Callout>
        ) : isPending ? (
          <div className="space-y-6">
            <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-6">
              <ListSkeleton rows={3} />
            </div>
            <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-6">
              <ListSkeleton rows={3} />
            </div>
            <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-6">
              <ListSkeleton rows={3} />
            </div>
          </div>
        ) : (
          <>
            {/* SPINE ─────────────────────────────────────────────── */}
            <RecommendationCard />

            <GraveyardChart />

            <MechanismMap />

            <CountryStatusGrid />

            <CounterNarrativeMatrix />

            <section>
              <header className="mb-3">
                <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] block">
                  {t("routes-governance.counter_narrative_eyebrow")}
                </span>
                <h2 className="text-[20px] md:text-[22px] leading-tight text-[var(--ink)] mt-1">
                  {t("routes-governance.counter_narrative_title")}
                </h2>
              </header>
              <CounterNarrativeByParam />
            </section>

            <AsksStack />
          </>
        )}

        {/* INSTRUMENTOS OPERATIVOS — demoted from header to support layer */}
        <section className="bg-[var(--paper-2)]/40 border border-[var(--hairline)] rounded-[2px] p-6">
          <header className="mb-4">
            <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-2 block">
              {t("routes-governance.instruments_eyebrow")}
            </span>
            <h2 className="text-[20px] leading-tight text-[var(--ink)] mb-2">
              {t("routes-governance.instruments_title")}
            </h2>
            <p className="text-[13px] leading-6 text-[var(--ink-2)] max-w-3xl">
              {t("routes-governance.instruments_intro")}
            </p>
          </header>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Card
              as={Link}
              variant="hero"
              to="/gobernanza/propuestas"
              className="block bg-[var(--bg)] group"
            >
              <header className="flex items-center justify-between mb-2">
                <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]">
                  {t("routes-governance.card_proposals_kicker")}
                </span>
                <span className="font-mono text-[10px] tracking-wider text-[var(--ink-3)] group-hover:text-[var(--accent)]">
                  →
                </span>
              </header>
              <h3 className="text-[15px] leading-tight text-[var(--ink)] mb-1">
                {t("routes-governance.card_proposals_title")}
              </h3>
              <p className="text-[12px] leading-5 text-[var(--ink-2)]">
                {t("routes-governance.card_proposals_desc", { count: proposals.length })}
              </p>
            </Card>

            <Card
              as={Link}
              variant="hero"
              to="/gobernanza/oracle"
              className="block bg-[var(--bg)] group"
            >
              <header className="flex items-center justify-between mb-2">
                <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]">
                  {t("routes-governance.card_oracle_kicker")}
                </span>
                <span className="font-mono text-[10px] tracking-wider text-[var(--ink-3)] group-hover:text-[var(--accent)]">
                  →
                </span>
              </header>
              <h3 className="text-[15px] leading-tight text-[var(--ink)] mb-1">
                {t("routes-governance.card_oracle_title")}
              </h3>
              <p className="text-[12px] leading-5 text-[var(--ink-2)]">
                {t("routes-governance.card_oracle_desc", {
                  bills: bills.length,
                  risk: oppByFlag.risk,
                  conflict: oppByFlag.conflict,
                  opportunity: oppByFlag.opportunity,
                })}
              </p>
            </Card>

            <Card
              as={Link}
              variant="hero"
              to="/gobernanza/transparencia"
              className="block bg-[var(--bg)] group"
            >
              <header className="flex items-center justify-between mb-2">
                <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]">
                  {t("routes-governance.card_transparency_kicker")}
                </span>
                <span className="font-mono text-[10px] tracking-wider text-[var(--ink-3)] group-hover:text-[var(--accent)]">
                  →
                </span>
              </header>
              <h3 className="text-[15px] leading-tight text-[var(--ink)] mb-1">
                {t("routes-governance.card_transparency_title")}
              </h3>
              <p className="text-[12px] leading-5 text-[var(--ink-2)]">
                {t("routes-governance.card_transparency_desc", {
                  calls: runs?.summary.total_calls.toLocaleString(NUM_LOCALE[lang]) ?? "—",
                  spend: runs?.summary.total_spend_usd.toFixed(2) ?? "—",
                  drift: runs?.summary.drift_events_30d ?? "—",
                })}
              </p>
            </Card>
          </div>
        </section>

        {/* PROVENANCE FOOTER */}
        <ProvenanceFooter
          model="claude-opus-4-7 + sonnet-4-6"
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
