import { useEffect, useMemo, useState } from "react";
import { Link, useSearch } from "@tanstack/react-router";
import { TopNav } from "@/components/TopNav";
import { PARAMETERS } from "@/data/parameters";
import { countryName, paramName } from "@/lib/localize-geo";
import type {
  PersonaProfile,
  PersonaShadow,
  Sentiment,
} from "@/types/persona-profile";
import type { ParameterSlug } from "@futuros/shared";
import {
  PERSONA_COMPARE_MAX,
  usePersonaCompareStore,
} from "@/store/personaCompareStore";
import {
  fmtMandate,
  isStale,
  readinessBand,
  BAND_BG_CLASS,
} from "@/lib/shadow-store";
import { useLang, useT } from "@/i18n/I18nProvider";

const SENT_TONE: Record<Sentiment, string> = {
  favorable: "bg-[var(--accent)]/15 text-[var(--accent)] border-[var(--accent)]/50",
  neutral:   "bg-[var(--paper-2)] text-[var(--ink-2)] border-[var(--hairline)]",
  skeptical: "bg-[var(--warn)]/10 text-[var(--warn)] border-[var(--warn)]/40",
  unknown:   "bg-[var(--paper-2)] text-[var(--ink-3)] border-[var(--hairline)] border-dashed",
};

const SENT_GLYPH: Record<Sentiment, string> = {
  favorable: "▲",
  neutral:   "○",
  skeptical: "▽",
  unknown:   "·",
};

export function PersonasComparePage() {
  const search = useSearch({ strict: false }) as { ids?: string };
  const storeIds = usePersonaCompareStore((s) => s.ids);
  const toggle = usePersonaCompareStore((s) => s.toggle);
  const clear = usePersonaCompareStore((s) => s.clear);
  const t = useT();
  const { lang } = useLang();

  const ids = useMemo(() => {
    const fromUrl = (search.ids || "").split(",").map((s) => s.trim()).filter(Boolean);
    return fromUrl.length > 0 ? fromUrl.slice(0, PERSONA_COMPARE_MAX) : storeIds;
  }, [search.ids, storeIds]);

  const [profiles, setProfiles] = useState<Record<string, PersonaProfile | null>>({});
  const [shadows, setShadows] = useState<Record<string, PersonaShadow | null>>({});

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      ids.map(async (id) => {
        const [p, s] = await Promise.all([
          fetch(`/data/personas/${id}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch(`/data/shadows/${id}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        ]);
        return { id, p, s };
      })
    ).then((rows) => {
      if (cancelled) return;
      setProfiles(Object.fromEntries(rows.map((r) => [r.id, r.p])));
      setShadows(Object.fromEntries(rows.map((r) => [r.id, r.s])));
    });
    return () => {
      cancelled = true;
    };
  }, [ids.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  // Influence overlap: count how often each external target appears across
  // selected personas. Anything reaching ≥2 personas is shared influence.
  const sharedInfluence = useMemo(() => {
    const counter = new Map<string, { name: string; role?: string; touched: Set<string> }>();
    for (const id of ids) {
      const p = profiles[id];
      if (!p) continue;
      for (const edge of p.influence ?? []) {
        const key = edge.to_slug ?? edge.to_name;
        if (!counter.has(key)) {
          counter.set(key, { name: edge.to_name, role: edge.to_role, touched: new Set() });
        }
        counter.get(key)!.touched.add(id);
      }
    }
    return Array.from(counter.entries())
      .filter(([_, v]) => v.touched.size >= 2)
      .sort((a, b) => b[1].touched.size - a[1].touched.size);
  }, [profiles, ids]);

  // Parameter-affinity intersection across the selected personas (must appear
  // in *every* selected profile's parameter_affinity).
  const sharedAffinity = useMemo(() => {
    const lists = ids
      .map((id) => profiles[id]?.parameter_affinity)
      .filter((x): x is ParameterSlug[] => Array.isArray(x));
    if (lists.length < 2) return [] as ParameterSlug[];
    const first = lists[0];
    const rest = lists.slice(1);
    return first.filter((slug) => rest.every((l) => l.includes(slug)));
  }, [profiles, ids]);

  return (
    <div className="min-h-[100svh] bg-[var(--bg)] text-[var(--ink)]">
      <TopNav
        crumb={
          <span className="flex items-center gap-2">
            <Link
              to="/personas"
              className="tap-target text-[var(--accent)] hover:text-[var(--accent-2)]"
            >
              ← {t("routes-personas-compare.crumb_personas")}
            </Link>
            <span className="text-[var(--ink-3)]">{t("routes-personas-compare.crumb_compare")}</span>
          </span>
        }
      />

      <main className="px-4 sm:px-5 py-6 pb-24 md:pb-12 max-w-[1400px] mx-auto">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-light">{t("routes-personas-compare.heading")}</h1>
            <p className="text-[13px] text-[var(--ink-2)] mt-1">
              {t("routes-personas-compare.subtitle", { max: PERSONA_COMPARE_MAX })}
            </p>
          </div>
          {ids.length > 0 && (
            <button
              onClick={clear}
              className="px-3 py-1.5 text-[12px] font-mono text-[var(--ink-3)] border border-[var(--hairline)] rounded-[2px] hover:text-[var(--accent)] hover:border-[var(--accent)]"
            >
              {t("routes-personas-compare.clear_selection")}
            </button>
          )}
        </header>

        {ids.length < 2 ? (
          <div className="py-16 text-center text-[var(--ink-3)]">
            <p className="text-[14px] mb-2">{t("routes-personas-compare.empty_select_min")}</p>
            <p className="text-[12px] font-mono">
              {t("routes-personas-compare.empty_hint_use_button")} <span className="px-1 border border-[var(--hairline)] rounded-[2px]">+</span> {t("routes-personas-compare.empty_hint_each_card")} <Link to="/personas" className="text-[var(--accent)] hover:text-[var(--accent-2)]">{t("routes-personas-compare.empty_hint_main_page")}</Link>.
            </p>
          </div>
        ) : (
          <div
            className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0"
            style={{ WebkitOverflowScrolling: "touch" }}
          >
            <div
              className="space-y-5"
              style={{ minWidth: `calc(160px + ${ids.length} * 220px + ${ids.length * 8}px)` }}
            >
            {/* HEADER — identity row */}
            <div
              className="grid gap-2 items-stretch"
              style={{ gridTemplateColumns: `160px repeat(${ids.length}, minmax(0, 1fr))` }}
            >
              <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)] flex items-end pb-2">
                {t("routes-personas-compare.col_identity")}
              </div>
              {ids.map((id) => {
                const p = profiles[id];
                const country = p ? countryName(p.iso3, lang) || p.iso3 : null;
                return (
                  <div key={id} className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 relative">
                    <button
                      onClick={() => toggle(id)}
                      title={t("routes-personas-compare.remove_title")}
                      className="absolute top-0 right-0 p-2.5 text-[10px] font-mono text-[var(--ink-3)] hover:text-[var(--bad)]"
                    >
                      ✕
                    </button>
                    {p ? (
                      <Link to="/personas/$id" params={{ id }} className="block hover:text-[var(--accent)]">
                        <p className="kicker">
                          {p.multilateral ? t("routes-personas-compare.multilateral") : country} · L{p.layer}
                        </p>
                        <h3 className="font-medium leading-tight mt-1">{p.name}</h3>
                        <p className="text-[11px] text-[var(--ink-2)] line-clamp-2 mt-0.5">{p.title}</p>
                        <p className="text-[10px] font-mono text-[var(--ink-3)] uppercase mt-1">{p.agency}</p>
                      </Link>
                    ) : (
                      <p className="text-[11px] font-mono text-[var(--ink-3)] italic">{t("routes-personas-compare.loading_persona", { id })}</p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* SHADOW SNAPSHOT */}
            <CompareRow label={t("routes-personas-compare.row_shadow_readiness")} ids={ids}>
              {ids.map((id) => {
                const s = shadows[id];
                if (!s) return <CellMuted key={id}>{t("routes-personas-compare.no_shadow")}</CellMuted>;
                const band = readinessBand(s.readiness);
                const stale = isStale(s.computed_at);
                return (
                  <div key={id} className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2 bg-[var(--paper-2)] rounded-[1px] overflow-hidden">
                        <div className={`h-full ${BAND_BG_CLASS[band]}`} style={{ width: `${s.readiness}%` }} />
                      </div>
                      <span className="font-mono text-[12px]">{s.readiness}</span>
                    </div>
                    <p className="text-[11px] font-mono text-[var(--ink-2)]">
                      {t("routes-personas-compare.mandate_label")} <span className="text-[var(--ink)]">{fmtMandate(s.mandate_days_left, lang)}</span>
                      {" · "}
                      {t("routes-personas-compare.relationship_label")} <span className="text-[var(--ink)]">{s.relationship_status}</span>
                    </p>
                    {s.top_blocker && (
                      <p className="text-[11px] px-2 py-1 bg-[var(--warn)]/10 border border-[var(--warn)]/30 text-[var(--warn)] rounded-[2px]">
                        ⚠ {s.top_blocker}
                      </p>
                    )}
                    {s.active_hooks.length > 0 && (
                      <p className="text-[10px] font-mono text-[var(--ink-3)]">
                        {t("routes-personas-compare.hooks", { list: s.active_hooks.slice(0, 3).join(", ") })}
                      </p>
                    )}
                    <p className={`text-[10px] font-mono ${stale ? "text-[var(--warn)]" : "text-[var(--good)]"}`}>
                      {stale ? t("routes-personas-compare.shadow_stale") : t("routes-personas-compare.shadow_fresh")} · {s.computed_at.slice(0, 10)}
                    </p>
                  </div>
                );
              })}
            </CompareRow>

            {/* TAILORED ASK */}
            <CompareRow label={t("routes-personas-compare.row_ask")} ids={ids}>
              {ids.map((id) => {
                const p = profiles[id];
                return (
                  <div key={id} className="bg-[var(--paper)] border border-[var(--accent)]/40 rounded-[2px] p-3">
                    <p className="text-[12px] italic leading-snug">
                      «{p?.tailored_ask?.default ?? "—"}»
                    </p>
                  </div>
                );
              })}
            </CompareRow>

            {/* WHY NOW */}
            <CompareRow label={t("routes-personas-compare.row_why_now")} ids={ids}>
              {ids.map((id) => {
                const p = profiles[id];
                return (
                  <div key={id} className="bg-[var(--paper)] border-l-2 border-[var(--accent)] px-3 py-2">
                    <p className="text-[12px] leading-snug">
                      {p?.why_now ?? <span className="text-[var(--ink-3)] italic">{t("routes-personas-compare.no_trigger_event")}</span>}
                    </p>
                    {p?.why_now_date && (
                      <p className="text-[10px] font-mono text-[var(--ink-3)] mt-1">{p.why_now_date}</p>
                    )}
                  </div>
                );
              })}
            </CompareRow>

            {/* POSITIONS HEATMAP — one row per parameter */}
            <section>
              <h2 className="kicker mb-2">{t("routes-personas-compare.positions_by_param")}</h2>
              <div
                className="grid gap-1 items-stretch"
                style={{ gridTemplateColumns: `160px repeat(${ids.length}, minmax(0, 1fr))` }}
              >
                {PARAMETERS.map((param) => (
                  <Heatrow key={param.slug} label={`${param.icon} ${paramName(param.slug, lang)}`}>
                    {ids.map((id) => {
                      const p = profiles[id];
                      const pos = p?.positions?.find((x) => x.parameter === param.slug);
                      const sent: Sentiment = pos?.sentiment ?? "unknown";
                      return (
                        <div
                          key={id}
                          title={pos ? `${pos.excerpt} · ${pos.source}${pos.date ? `, ${pos.date}` : ""}` : t("routes-personas-compare.no_position_declared")}
                          className={`px-2 py-1.5 text-[10px] font-mono border rounded-[2px] truncate ${SENT_TONE[sent]}`}
                        >
                          <span className="mr-1">{SENT_GLYPH[sent]}</span>
                          {pos ? pos.excerpt : "—"}
                        </div>
                      );
                    })}
                  </Heatrow>
                ))}
              </div>
            </section>

            {/* SHARED PARAMETER AFFINITY */}
            {sharedAffinity.length > 0 && (
              <section>
                <h2 className="kicker mb-2">{t("routes-personas-compare.shared_affinity_title")}</h2>
                <div className="flex flex-wrap gap-1.5">
                  {sharedAffinity.map((slug) => {
                    const p = PARAMETERS.find((x) => x.slug === slug);
                    return (
                      <span
                        key={slug}
                        className="text-[11px] px-2 py-1 font-mono bg-[var(--accent)]/10 text-[var(--accent)] border border-[var(--accent)]/40 rounded-[2px]"
                      >
                        {p?.icon} {paramName(slug, lang)}
                      </span>
                    );
                  })}
                </div>
              </section>
            )}

            {/* SHARED INFLUENCE TARGETS */}
            {sharedInfluence.length > 0 && (
              <section>
                <h2 className="kicker mb-2">{t("routes-personas-compare.shared_influence_title")}</h2>
                <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {sharedInfluence.map(([key, v]) => (
                    <li
                      key={key}
                      className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-3 py-2 text-[12px]"
                    >
                      <span className="text-[var(--ink)]">{v.name}</span>
                      {v.role && <span className="text-[var(--ink-3)]"> · {v.role}</span>}
                      <span className="ml-2 px-1.5 py-0.5 text-[10px] font-mono bg-[var(--accent)]/10 text-[var(--accent)] rounded-[2px]">
                        {v.touched.size}/{ids.length}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {sharedInfluence.length === 0 && Object.values(profiles).some((x) => x) && (
              <p className="text-[12px] text-[var(--ink-3)] italic">
                {t("routes-personas-compare.no_shared_influence")}
              </p>
            )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function CompareRow({
  label,
  ids,
  children,
}: {
  label: string;
  ids: string[];
  children: React.ReactNode;
}) {
  return (
    <div
      className="grid gap-2 items-stretch"
      style={{ gridTemplateColumns: `160px repeat(${ids.length}, minmax(0, 1fr))` }}
    >
      <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)] flex items-start pt-2">
        {label}
      </div>
      {children}
    </div>
  );
}

function Heatrow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <div className="text-[11px] text-[var(--ink-2)] flex items-center pr-2 truncate">{label}</div>
      {children}
    </>
  );
}

function CellMuted({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-[var(--paper)] border border-[var(--hairline)] border-dashed rounded-[2px] p-3 text-[11px] font-mono text-[var(--ink-3)] italic">
      {children}
    </div>
  );
}
