import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { TopNav } from "@/components/TopNav";
import { useT } from "@/i18n/I18nProvider";

/**
 * /coaliciones — the upstream coalition-ranking intelligence, surfaced.
 *
 * Renders public/data/coalitions.json (baked by scripts/bake-coalitions.ts from
 * the agent system's outputs/coalitions/latest.json): which heads-of-state
 * alliances are viable to anchor the regional initiative, with readiness, joint
 * score, execution sequence, IFI endorsements and blockers. Every member and
 * endorser links to their verifiable persona profile. This is the layer
 * commodity data sources can't provide — "who can actually decide, together."
 */

interface Member { id: string; name: string; iso3: string | null; role: string | null; readiness: number | null }
interface Endorsement { id: string; name: string; org: string | null; weight: number }
interface Coalition {
  rank: number;
  members: Member[];
  sequencing: string[];
  endorsements: Endorsement[];
  individual_score: number;
  compatibility_score: number;
  joint_score: number;
  eligible: boolean;
  blockers: string[];
}
interface CoalitionsDoc {
  generated_at: string;
  computed_at: string;
  source: string;
  methodology: string;
  count: number;
  results: Coalition[];
}

function scoreColor(s: number): string {
  if (s >= 70) return "var(--accent)";
  if (s >= 60) return "var(--cite)";
  return "var(--ink-2)";
}

function ScoreBar({ value }: { value: number }) {
  return (
    <div className="h-1.5 w-full bg-[var(--paper-2)] rounded-full overflow-hidden">
      <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: scoreColor(value) }} />
    </div>
  );
}

function MemberChip({ m, order }: { m: Member; order?: number }) {
  const t = useT();
  return (
    <Link
      to="/personas/$id"
      params={{ id: m.id }}
      className="group inline-flex items-center gap-1.5 px-2 py-1 border border-[var(--hairline)] rounded-[2px] hover:border-[var(--accent)] transition-colors"
    >
      {order != null && <span className="font-mono text-[10px] text-[var(--ink-3)]">{order}</span>}
      <span className="text-[13px] text-[var(--ink)] group-hover:text-[var(--accent)]">{m.name}</span>
      {m.iso3 && <span className="font-mono text-[10px] text-[var(--ink-3)]">{m.iso3}</span>}
      {m.readiness != null && (
        <span
          className="font-mono text-[10px]"
          style={{ color: m.readiness >= 90 ? "var(--accent)" : m.readiness >= 70 ? "var(--ink-2)" : "var(--warn)" }}
          title={t("routes-coaliciones.actor_readiness_title")}
        >
          {m.readiness}
        </span>
      )}
    </Link>
  );
}

export function CoalicionesPage() {
  const t = useT();
  const [doc, setDoc] = useState<CoalitionsDoc | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    fetch("/data/coalitions.json")
      .then((r) => (r.ok ? r.json() : null))
      .then(setDoc)
      .finally(() => setLoading(false));
  }, []);

  return (
    <>
      <TopNav crumb="coaliciones" />
      <main className="min-h-[100svh] bg-bg text-ink px-5 sm:px-6 py-6 sm:py-8 pb-24 md:pb-12">
        <div className="max-w-[80ch] mx-auto">
          <header className="mb-8">
            <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-3">{t("routes-coaliciones.page_title")}</h1>
            <p className="text-ink-mute leading-relaxed max-w-3xl mb-3">
              {t("routes-coaliciones.intro_part1")}{" "}
              <span className="text-ink">{t("routes-coaliciones.intro_joint_score")}</span>{t("routes-coaliciones.intro_part2")}{" "}
              <span className="text-ink">{t("routes-coaliciones.intro_sequence")}</span>{t("routes-coaliciones.intro_part3")}{" "}
              <span className="text-ink">{t("routes-coaliciones.intro_endorsements")}</span>{t("routes-coaliciones.intro_part4")}
            </p>
            {doc && (
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] font-mono text-ink-mute">
                <span><span className="text-ink">{doc.count}</span> {t("routes-coaliciones.coalitions_evaluated")}</span>
                <span>{t("routes-coaliciones.computed_at", { date: new Date(doc.computed_at).toISOString().slice(0, 10) })}</span>
                <Link to="/personas" className="text-[var(--accent)] hover:text-[var(--accent-2)]">{t("routes-coaliciones.view_actors")}</Link>
              </div>
            )}
          </header>

          {loading && <p className="text-ink-mute font-mono text-[12px]">{t("routes-coaliciones.loading")}</p>}
          {!loading && !doc && (
            <p className="text-ink-mute font-mono text-[12px]">
              {t("routes-coaliciones.empty_prefix")} <code>bun run bake:coalitions</code>{t("routes-coaliciones.empty_suffix")}
            </p>
          )}

          {doc && (
            <ol className="space-y-3">
              {doc.results.map((c) => (
                <li key={c.rank} className="panel-soft p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-4 mb-3">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className="font-mono text-[12px] text-ink-3">#{c.rank}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {c.members.map((m) => <MemberChip key={m.id} m={m} />)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-[22px] leading-none" style={{ color: scoreColor(c.joint_score) }}>
                        {c.joint_score.toFixed(1)}
                      </div>
                      <div className="kicker text-ink-dim">{t("routes-coaliciones.joint_score")}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 mb-3">
                    <div>
                      <div className="kicker text-ink-dim mb-1">{t("routes-coaliciones.individual_readiness", { score: c.individual_score.toFixed(1) })}</div>
                      <ScoreBar value={c.individual_score} />
                    </div>
                    <div>
                      <div className="kicker text-ink-dim mb-1">{t("routes-coaliciones.compatibility", { score: c.compatibility_score.toFixed(1) })}</div>
                      <ScoreBar value={c.compatibility_score} />
                    </div>
                  </div>

                  {c.sequencing.length > 0 && (
                    <div className="mb-2">
                      <span className="kicker text-ink-dim mr-2">{t("routes-coaliciones.approach_sequence")}</span>
                      <span className="inline-flex flex-wrap items-center gap-1.5 align-middle">
                        {c.sequencing.map((id, i) => {
                          const m = c.members.find((x) => x.id === id);
                          if (!m) return null;
                          return (
                            <span key={id} className="inline-flex items-center gap-1.5">
                              {i > 0 && <span className="text-ink-3" aria-hidden>→</span>}
                              <MemberChip m={m} order={i + 1} />
                            </span>
                          );
                        })}
                      </span>
                    </div>
                  )}

                  {c.endorsements.length > 0 && (
                    <div className="mb-1">
                      <span className="kicker text-ink-dim mr-2">{t("routes-coaliciones.endorsements_label")}</span>
                      <span className="inline-flex flex-wrap gap-1.5 align-middle">
                        {c.endorsements.map((e) => (
                          <Link
                            key={e.id}
                            to="/personas/$id"
                            params={{ id: e.id }}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-[var(--hairline)] rounded-[2px] hover:border-[var(--accent)] transition-colors"
                            title={e.org ?? undefined}
                          >
                            <span className="text-[12px] text-ink-2">{e.name}</span>
                            <span className="font-mono text-[10px]" style={{ color: e.weight >= 0.65 ? "var(--accent)" : "var(--ink-3)" }}>
                              {e.weight.toFixed(2)}
                            </span>
                          </Link>
                        ))}
                      </span>
                    </div>
                  )}

                  {c.blockers.length > 0 ? (
                    <p className="text-[12px] text-[var(--warn)] mt-2">
                      <span className="kicker mr-1">{t("routes-coaliciones.blockers_label")}</span> {c.blockers.join(" · ")}
                    </p>
                  ) : (
                    <p className="text-[11px] font-mono text-ink-3 mt-2">
                      {c.eligible ? t("routes-coaliciones.eligible_no_blockers") : t("routes-coaliciones.not_eligible")}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          )}

          {doc && (
            <p className="text-[11px] text-ink-dim leading-relaxed mt-8 border-t border-[var(--hairline)] pt-4">
              {doc.methodology}{" "}
              <Link to="/metodologia" className="text-[var(--accent)] hover:text-[var(--accent-2)]">{t("routes-coaliciones.methodology_link")}</Link>
            </p>
          )}
        </div>
      </main>
    </>
  );
}
