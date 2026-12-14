import { useEffect, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import { GovernanceNav } from "@/components/governance/GovernanceNav";
import { TopNav } from "@/components/TopNav";
import { useLang, useT } from "@/i18n/I18nProvider";
import { MarkdownLite } from "@/components/governance/MarkdownLite";
import { PositionPair } from "@/components/governance/PositionPair";
import { AmendmentThread } from "@/components/governance/AmendmentThread";
import { CommentThread } from "@/components/governance/CommentThread";
// Positions are identified acts (civic_action, one per signed-in person), not the
// pre-accounts localStorage demo that was pulled from production (brief letter G).
import { VoteAffordance } from "@/components/governance/VoteAffordance";
import { ProvenanceFooter } from "@/components/governance/ProvenanceFooter";
import { paramBySlug } from "@/data/parameters";
import { paramAbbrev } from "@/lib/localize-geo";
import type { PolicyProposal } from "@/components/governance/types";

export function GovernanceProposalDetailPage() {
  const t = useT();
  const { lang } = useLang();
  const { id } = useParams({ strict: false }) as { id: string };
  const [proposal, setProposal] = useState<PolicyProposal | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    void fetch("/data/policies/proposals.json")
      .then((r) => r.json())
      .then((all: PolicyProposal[]) => {
        const found = all.find((p) => p.slug === id || p.id === id);
        if (found) setProposal(found);
        else setNotFound(true);
      });
  }, [id]);

  if (notFound) {
    return (
      <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
        <TopNav crumb={`${t("nav.governance")} · ${t("routes-governance-propuestas-$id.crumb_proposal")}`} />
        <GovernanceNav />
        <main className="max-w-[800px] mx-auto px-6 py-16 text-center">
          <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--ink-3)] mb-4">
            {t("routes-governance-propuestas-$id.not_found")}
          </p>
          <Link to="/gobernanza/propuestas" className="text-[var(--accent)] hover:text-[var(--accent-2)]">
            {t("routes-governance-propuestas-$id.back_to_proposals")}
          </Link>
        </main>
      </div>
    );
  }

  if (!proposal) {
    return (
      <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
        <TopNav crumb={`${t("nav.governance")} · ${t("routes-governance-propuestas-$id.crumb_proposal")}`} />
        <GovernanceNav />
        <main className="max-w-[1100px] mx-auto px-6 py-8">
          <div className="skeleton h-12 mb-6" />
          <div className="skeleton h-64" />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav crumb={`${t("nav.governance")} · ${t("routes-governance-propuestas-$id.crumb_proposal")}`} />
      <GovernanceNav />

      <main className="max-w-[1100px] mx-auto px-6 py-8 pb-24 md:pb-12 w-full">
        <nav className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--ink-3)] mb-6 flex items-center gap-2">
          <Link to="/gobernanza/propuestas" className="hover:text-[var(--accent)]">
            {t("routes-governance-propuestas-$id.breadcrumb_proposals")}
          </Link>
          <span className="text-[var(--hairline)]">/</span>
          <span className="text-[var(--ink-2)]">{proposal.id}</span>
        </nav>

        <header className="mb-8">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]">
              {proposal.id}
            </span>
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] border border-[var(--hairline)] rounded-full px-2 py-0.5">
              {proposal.scope_label}
            </span>
            {proposal.parameters.map((slug) => {
              const param = paramBySlug(slug);
              return (
                <span
                  key={slug}
                  className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-2)] border border-[var(--hairline)] rounded-full px-2 py-0.5"
                >
                  {param?.icon} {paramAbbrev(slug, lang)}
                </span>
              );
            })}
          </div>
          <h1 className="text-[24px] md:text-[32px] leading-tight text-[var(--ink)] mb-4">{proposal.title}</h1>
          <p className="text-[15px] leading-7 text-[var(--ink-2)] max-w-3xl">{proposal.summary}</p>
        </header>

        <div className="grid lg:grid-cols-[1fr_340px] gap-8 mb-8">
          <article className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-6 lg:p-8">
            <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-4">
              {t("routes-governance-propuestas-$id.full_text")}
            </h2>
            <MarkdownLite source={proposal.body_md} />
          </article>

          <aside className="space-y-4 lg:sticky lg:top-28 lg:self-start">
            <VoteAffordance proposalId={proposal.id} />
            <article className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
              <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)] mb-2">
                {t("routes-governance-propuestas-$id.geographic_scope")}
              </h3>
              <ul className="text-[13px] text-[var(--ink)] space-y-1">
                {proposal.country_scope.map((c) => (
                  <li key={c} className="font-mono text-[11px] uppercase tracking-wider">
                    · {c === "regional" ? t("routes-governance-propuestas-$id.regional_latam") : c}
                  </li>
                ))}
              </ul>
            </article>
            <article className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
              <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)] mb-2">
                {t("routes-governance-propuestas-$id.share")}
              </h3>
              <p className="font-mono text-[10px] text-[var(--ink-3)] leading-snug break-all">
                /gobernanza/propuestas/{proposal.slug}
              </p>
            </article>
          </aside>
        </div>

        <section className="mb-8">
          <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-4">
            {t("routes-governance-propuestas-$id.position_heading")}
          </h2>
          <PositionPair position={proposal.position} counter={proposal.counter_position} />
        </section>

        <section className="mb-8">
          <AmendmentThread proposalId={proposal.id} />
        </section>

        <section className="mb-8">
          <CommentThread proposalId={proposal.id} />
        </section>

        <ProvenanceFooter
          model={proposal.ai_provenance.model}
          ranAt={proposal.ai_provenance.ran_at}
          // No hash props: proposals carry a generation record, not a digest.
        />
      </main>
    </div>
  );
}
