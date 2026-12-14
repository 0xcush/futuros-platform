import { useEffect, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import type { PersonaProfile } from "@/types/persona-profile";
import type { ExtendedPersona } from "@/types/persona";
import { paramBySlug } from "@/data/parameters";
import { countryName, paramName } from "@/lib/localize-geo";
import { PublicRecordTimeline } from "@/components/persona/PublicRecordTimeline";
import { PositionsMatrix } from "@/components/persona/PositionsMatrix";
import { PersonaBiography } from "@/components/persona/PersonaBiography";
import { EngagementChip } from "@/components/persona/EngagementChip";
import { PersonaSimulator } from "@/components/persona/PersonaSimulator";
import { PersonaAvatar } from "@/components/persona/PersonaCard";
import { TopNav } from "@/components/TopNav";
import { useShadow, fmtMandate, isStale, readinessBand, BAND_BG_CLASS } from "@/lib/shadow-store";
import { usePersonaCompareStore } from "@/store/personaCompareStore";
import { usePersonaImages } from "@/lib/queries";
import { ListSkeleton } from "@/components/ui/ListSkeleton";
import { useLang, useT } from "@/i18n/I18nProvider";
import { SourceLanguageNotice } from "@/components/SourceLanguageNotice";

export function PersonaProfilePage() {
  const t = useT();
  const { lang } = useLang();
  const { id } = useParams({ from: "/personas/$id" });
  const [profile, setProfile] = useState<PersonaProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shadow = useShadow(id);
  const inCompare = usePersonaCompareStore((s) => s.ids.includes(id));
  const toggleCompare = usePersonaCompareStore((s) => s.toggle);
  const { data: imageManifest } = usePersonaImages();
  const imageSrc = (() => {
    const img = imageManifest?.entries?.[id];
    if (!img || (img.status !== "ok" && img.status !== "cached")) return null;
    if (!img.src) return null;
    return `/${img.src}`;
  })();

  useEffect(() => {
    setProfile(null);
    setError(null);
    fetch(`/data/personas/${id}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`status ${r.status}`);
        return r.json();
      })
      .then(setProfile)
      .catch((e: Error) => setError(e.message));
  }, [id]);

  if (error) {
    return (
      <ProfileShell>
        <div className="bg-[var(--warn)]/10 border border-[var(--warn)]/40 rounded-[2px] p-4 text-[var(--warn)] text-sm font-mono">
          {t("routes-personas-$id.load_error_prefix")} <strong>{id}</strong>: {error}
        </div>
      </ProfileShell>
    );
  }

  if (!profile) {
    return (
      <ProfileShell>
        <div className="space-y-4">
          <div className="flex items-start gap-4">
            <div className="skeleton w-20 h-20 shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="skeleton h-3 w-40" />
              <div className="skeleton h-6 w-3/4" />
              <div className="skeleton h-4 w-2/3" />
            </div>
          </div>
          <ListSkeleton rows={6} />
        </div>
      </ProfileShell>
    );
  }

  // Falls back to the ISO3 only for a code in neither roster — out-of-roster
  // profiles (BRB/BHS/USA) resolve to a real name.
  const country = countryName(profile.iso3, lang) || profile.iso3;
  const ask = profile.tailored_ask.default;

  return (
    <ProfileShell>
      <article className="space-y-8">
        <SourceLanguageNotice noticeKey="routes-personas.source_lang_notice" />
        <header className="flex flex-wrap items-start gap-4 pb-5 border-b border-[var(--hairline)]">
          <PersonaAvatar name={profile.name} imageSrc={imageSrc} size="lg" />
          <div className="flex-1 min-w-[200px]">
            <p className="kicker">
              {t("routes-personas-$id.layer_label")} {profile.layer} · {profile.multilateral ? t("routes-personas-$id.multilateral") : country}
              {profile.role_since && ` · ${t("routes-personas-$id.in_role_since", { year: profile.role_since })}`}
            </p>
            <h1 className="text-2xl text-[var(--ink)] font-light leading-tight mt-1">
              {profile.name}
            </h1>
            <p className="text-[14px] text-[var(--ink-2)] mt-1">{profile.title}</p>
            <p className="text-[12px] font-mono text-[var(--ink-3)] uppercase tracking-wider mt-1">
              {profile.agency}
            </p>
            {(profile as ExtendedPersona).additional_roles?.map((r, i) => (
              <div key={i} className="mt-2 pl-2 border-l-2 border-[var(--hairline)]">
                <p className="text-[11px] text-[var(--ink-3)] uppercase tracking-wider">
                  {t("routes-personas-$id.also_serves_as")}
                </p>
                <p className="text-[13px] text-[var(--ink-2)]">{r.title}</p>
                <p className="text-[12px] font-mono text-[var(--ink-3)] uppercase tracking-wider">
                  {r.agency}
                </p>
              </div>
            ))}
          </div>
          <div className="shrink-0 flex flex-col items-end gap-2">
            <EngagementChip personaId={profile.id} />
            <button
              onClick={() => toggleCompare(profile.id)}
              className={`tap-target px-2 text-[11px] font-mono rounded-[2px] border transition-colors ${
                inCompare
                  ? "bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-contrast)]"
                  : "border-[var(--hairline)] text-[var(--ink-3)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              }`}
            >
              {inCompare ? t("routes-personas-$id.in_compare") : t("routes-personas-$id.add_compare")}
            </button>
          </div>
        </header>

        {shadow && (
          <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <p className="kicker">{t("routes-personas-$id.daemon_shadow")}</p>
              <p
                className={`text-[10px] font-mono ${
                  isStale(shadow.computed_at) ? "text-[var(--warn)]" : "text-[var(--good)]"
                }`}
              >
                {isStale(shadow.computed_at) ? t("routes-personas-$id.stale") : t("routes-personas-$id.fresh")} · {shadow.computed_at.slice(0, 10)}
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-[12px]">
              <div>
                <p className="kicker mb-1">{t("routes-personas-$id.readiness")}</p>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-2 bg-[var(--paper-2)] rounded-[1px] overflow-hidden">
                    <div
                      className={`h-full ${BAND_BG_CLASS[readinessBand(shadow.readiness)]}`}
                      style={{ width: `${shadow.readiness}%` }}
                    />
                  </div>
                  <span className="font-mono text-[var(--ink)]">{shadow.readiness}/100</span>
                </div>
                <p className="mt-1 text-[10px] font-mono text-[var(--ink-3)]">
                  {t("routes-personas-$id.relationship_label")}: {shadow.relationship_status}
                </p>
              </div>
              <div>
                <p className="kicker mb-1">{t("routes-personas-$id.mandate_window")}</p>
                <p className="font-mono text-[var(--ink)] text-base">
                  {fmtMandate(shadow.mandate_days_left, lang)}
                </p>
                {shadow.mandate_days_left != null && (
                  <p className="text-[10px] font-mono text-[var(--ink-3)]">
                    {t("routes-personas-$id.days_remaining", { count: shadow.mandate_days_left })}
                  </p>
                )}
              </div>
              <div>
                <p className="kicker mb-1">{t("routes-personas-$id.top_blocker")}</p>
                {shadow.top_blocker ? (
                  <p className="px-2 py-1 bg-[var(--warn)]/10 border border-[var(--warn)]/30 text-[var(--warn)] rounded-[2px] text-[12px]">
                    ⚠ {shadow.top_blocker}
                  </p>
                ) : (
                  <p className="text-[var(--ink-3)] italic font-mono text-[11px]">{t("routes-personas-$id.no_blocker")}</p>
                )}
              </div>
            </div>
            {(shadow.boosts.length > 0 || shadow.blockers.length > 0) && (
              <div className="mt-3 pt-3 border-t border-[var(--hairline-2)] grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                {shadow.boosts.length > 0 && (
                  <div>
                    <p className="kicker mb-1 text-[var(--good)]">{t("routes-personas-$id.boosts")}</p>
                    <ul className="space-y-0.5">
                      {shadow.boosts.map((b, i) => (
                        <li key={i} className="font-mono text-[var(--ink-2)]">
                          + {b.delta} · {b.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {shadow.blockers.length > 0 && (
                  <div>
                    <p className="kicker mb-1 text-[var(--warn)]">{t("routes-personas-$id.blockers")}</p>
                    <ul className="space-y-0.5">
                      {shadow.blockers.map((b, i) => (
                        <li key={i} className="font-mono text-[var(--ink-2)]">
                          {b.delta} · {b.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
            {shadow.active_hooks.length > 0 && (
              <div className="mt-3 pt-3 border-t border-[var(--hairline-2)]">
                <p className="kicker mb-1">{t("routes-personas-$id.active_hooks")}</p>
                <ul className="text-[12px] text-[var(--ink-2)] list-disc list-inside marker:text-[var(--ink-3)]">
                  {shadow.active_hooks.map((h, i) => <li key={i}>{h}</li>)}
                </ul>
              </div>
            )}
          </section>
        )}

        <section>
          <p className="text-[14px] text-[var(--ink-2)] leading-relaxed max-w-3xl">
            {profile.bio}
          </p>
          {profile.parameter_affinity.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {profile.parameter_affinity.map((slug) => {
                const p = paramBySlug(slug);
                if (!p) return null;
                return (
                  <span
                    key={slug}
                    className="text-[11px] px-2 py-0.5 font-mono bg-[var(--paper-2)] text-[var(--ink-2)] border border-[var(--hairline)] rounded-[2px]"
                  >
                    {p.icon} {paramName(slug, lang)}
                  </span>
                );
              })}
            </div>
          )}
        </section>

        {profile.why_now && (
          <section className="bg-[var(--paper-2)] border-l-2 border-[var(--accent)] px-4 py-3">
            <p className="kicker text-[var(--accent)]">{t("routes-personas-$id.why_now")}</p>
            <p className="text-[14px] text-[var(--ink)] mt-1 leading-relaxed">
              {profile.why_now}
            </p>
            {profile.why_now_date && (
              <p className="text-[11px] font-mono text-[var(--ink-3)] mt-1">
                · {t("routes-personas-$id.trigger_event_label")}: {profile.why_now_date}
              </p>
            )}
          </section>
        )}

        <section>
          <h2 className="kicker mb-2">{t("routes-personas-$id.suggested_ask")}</h2>
          <div className="bg-[var(--paper)] border border-[var(--accent)]/40 rounded-[2px] p-4">
            <p className="text-[14px] text-[var(--ink)] leading-relaxed italic">
              «{ask}»
            </p>
            <p className="text-[10px] font-mono text-[var(--ink-3)] mt-2 uppercase tracking-wider">
              {t("routes-personas-$id.change_lens_hint")}
            </p>
          </div>
        </section>

        <PersonaBiography profile={profile as ExtendedPersona} />

        <section>
          <h2 className="kicker mb-3">{t("routes-personas-$id.public_record")}</h2>
          <PublicRecordTimeline events={profile.public_record} />
        </section>

        <section>
          <h2 className="kicker mb-3">{t("routes-personas-$id.declared_positions")}</h2>
          <PositionsMatrix positions={profile.positions} />
        </section>

        {(() => {
          const ext = profile as ExtendedPersona;
          if (!ext.parameter_positions || ext.parameter_positions.length === 0)
            return null;
          return (
            <section>
              <h2 className="kicker mb-3">{t("routes-personas-$id.parameter_positions")}</h2>
              <ul className="space-y-2">
                {ext.parameter_positions.map((p, i) => (
                  <li
                    key={i}
                    className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-3 py-2"
                  >
                    <div className="flex items-center gap-3 mb-1">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] flex-1">
                        {p.parameter}
                      </span>
                      <span
                        className="font-mono text-[12px] tabular-nums"
                        style={{
                          color:
                            p.score > 0
                              ? "var(--good)"
                              : p.score < 0
                                ? "var(--bad)"
                                : "var(--ink-3)",
                        }}
                      >
                        {p.score > 0 ? "+" : ""}
                        {p.score}
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--ink-2)] italic">"{p.citation}"</p>
                    <p className="text-[10px] font-mono text-[var(--ink-3)] mt-1">
                      {p.source}
                      {p.date ? ` · ${p.date}` : ""}
                      {p.url ? (
                        <>
                          {" · "}
                          <a
                            href={p.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[var(--accent)] hover:text-[var(--accent-2)]"
                          >
                            ↗
                          </a>
                        </>
                      ) : null}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          );
        })()}

        {(() => {
          const ext = profile as ExtendedPersona;
          if (!ext.voting_record || ext.voting_record.length === 0) return null;
          return (
            <section>
              <h2 className="kicker mb-3">{t("routes-personas-$id.voting_record")}</h2>
              <ul className="text-[12px] space-y-1">
                {ext.voting_record.map((v, i) => (
                  <li
                    key={i}
                    className="font-mono text-[var(--ink-2)] flex flex-wrap gap-2"
                  >
                    <span className="text-[var(--ink-3)] tabular-nums">{v.date}</span>
                    <span className="text-[var(--accent)] uppercase">{v.vote}</span>
                    <span className="flex-1">
                      {v.bill_title ?? v.bill_id}
                      {v.url ? (
                        <a
                          href={v.url}
                          target="_blank"
                          rel="noreferrer"
                          className="ml-2 text-[var(--accent)] hover:text-[var(--accent-2)]"
                        >
                          ↗
                        </a>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })()}

        {(() => {
          const ext = profile as ExtendedPersona;
          if (!ext.conflicts_of_interest || ext.conflicts_of_interest.length === 0)
            return null;
          return (
            <section>
              <h2 className="kicker mb-3">{t("routes-personas-$id.conflicts_of_interest")}</h2>
              <ul className="text-[12px] space-y-2">
                {ext.conflicts_of_interest.map((c, i) => (
                  <li
                    key={i}
                    className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-3 py-2 text-[var(--ink-2)]"
                  >
                    <span className="font-mono uppercase tracking-wider text-[10px] text-[var(--warn)] mr-2">
                      {c.kind}
                    </span>
                    {c.description}
                    {c.url ? (
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noreferrer"
                        className="ml-2 text-[var(--accent)] hover:text-[var(--accent-2)] font-mono"
                      >
                        ↗
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          );
        })()}

        <PersonaSimulator profile={profile} shadow={shadow} />

        {profile.influence.length > 0 && (
          <section>
            <h2 className="kicker mb-3">{t("routes-personas-$id.influence_radius")}</h2>
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {profile.influence.map((edge, i) => (
                <li
                  key={i}
                  className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-3 py-2 text-[13px]"
                >
                  <p className="text-[var(--ink)]">
                    {edge.to_slug ? (
                      <Link
                        to="/personas/$id"
                        params={{ id: edge.to_slug }}
                        className="hover:text-[var(--accent)] underline-offset-2 hover:underline"
                      >
                        {edge.to_name}
                      </Link>
                    ) : (
                      edge.to_name
                    )}
                  </p>
                  <p className="text-[11px] text-[var(--ink-3)] font-mono mt-0.5">
                    {edge.to_role ? `${edge.to_role} · ` : ""}{edge.relation}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h2 className="kicker mb-2">{t("routes-personas-$id.sources")}</h2>
          <ul className="space-y-1 text-[12px] font-mono text-[var(--ink-2)]">
            {profile.sources.map((s, i) => (
              <li key={i}>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="text-[var(--accent)] hover:text-[var(--accent-2)] underline-offset-2 hover:underline"
                >
                  ↗ {s.label}
                </a>
                <span className="text-[var(--ink-3)]"> · {t("routes-personas-$id.accessed", { date: s.retrieved_at })}</span>
              </li>
            ))}
          </ul>
        </section>

        {profile.unknowns && profile.unknowns.length > 0 && (
          <section className="border-t border-[var(--hairline)] pt-4">
            <p className="kicker mb-1.5">{t("routes-personas-$id.unverified_fields")}</p>
            <ul className="text-[12px] text-[var(--ink-3)] font-mono list-disc list-inside space-y-0.5">
              {profile.unknowns.map((u, i) => <li key={i}>{u}</li>)}
            </ul>
          </section>
        )}
      </article>
    </ProfileShell>
  );
}

function ProfileShell({ children }: { children: React.ReactNode }) {
  const t = useT();
  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav
        crumb={
          <Link
            to="/personas"
            className="tap-target text-[var(--accent)] hover:text-[var(--accent-2)]"
          >
            {t("routes-personas-$id.back_to_personas")}
          </Link>
        }
      />
      <main className="flex-1 px-4 sm:px-5 py-6 pb-24 md:pb-12 max-w-[960px] mx-auto w-full">
        {children}
      </main>
    </div>
  );
}
