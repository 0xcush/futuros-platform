import { Link } from "@tanstack/react-router";
import { paramBySlug } from "@/data/parameters";
import { useLang } from "@/i18n/I18nProvider";
import { paramAbbrev } from "@/lib/localize-geo";
import type { PolicyProposal } from "./types";

interface ProposalCardProps {
  p: PolicyProposal;
  voteCounts?: { support: number; concern: number; oppose: number };
  amendmentCount?: number;
}

export function ProposalCard({ p, voteCounts, amendmentCount }: ProposalCardProps) {
  const { lang } = useLang();
  const total = voteCounts ? voteCounts.support + voteCounts.concern + voteCounts.oppose : 0;
  return (
    <Link
      to="/gobernanza/propuestas/$id"
      params={{ id: p.slug }}
      className="tap-bounce block bg-[var(--paper)] border border-[var(--hairline)] hover:border-[var(--accent)]/60 hover:bg-[var(--paper-2)] rounded-[2px] p-5 transition-colors group"
    >
      <header className="flex items-start justify-between gap-4 mb-3">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
          {p.id} · {p.scope_label}
        </span>
        <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent)]/80 group-hover:text-[var(--accent)]">
          AI-drafted →
        </span>
      </header>
      <h3 className="text-[18px] leading-tight text-[var(--ink)] mb-3 group-hover:text-[var(--accent-2)]">
        {p.title}
      </h3>
      <p className="text-[13px] leading-6 text-[var(--ink-2)] mb-4 line-clamp-3">
        {p.summary.slice(0, 280)}
        {p.summary.length > 280 ? "…" : ""}
      </p>
      <ul className="flex flex-wrap gap-1 mb-4">
        {p.parameters.map((slug) => {
          const param = paramBySlug(slug);
          return (
            <li
              key={slug}
              className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-2)] border border-[var(--hairline)] rounded-full px-2 py-0.5"
            >
              {param?.icon ?? "•"} {paramAbbrev(slug, lang)}
            </li>
          );
        })}
      </ul>
      <footer className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)] pt-3 border-t border-[var(--hairline)]">
        <span>
          <span className="text-[var(--accent)]">●</span> {p.ai_provenance.model}
        </span>
        <span className="flex items-center gap-3">
          {amendmentCount !== undefined && (
            <span>
              <span className="text-[var(--ink-2)]">{amendmentCount}</span> enmiendas
            </span>
          )}
          {total > 0 && (
            <span>
              <span className="text-[var(--accent)]">{voteCounts!.support}</span>
              {" / "}
              <span className="text-[var(--warn)]">{voteCounts!.concern}</span>
              {" / "}
              <span className="text-[var(--bad)]">{voteCounts!.oppose}</span>
            </span>
          )}
        </span>
      </footer>
    </Link>
  );
}
