import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useLang, useT } from "@/i18n/I18nProvider";
import { TopNav } from "@/components/TopNav";
import { COUNTRIES } from "@/data/geographies";
import { PARAMETERS } from "@/data/parameters";
import { getPillar } from "@/lib/scores-data";
import { countryName, paramName } from "@/lib/localize-geo";

/**
 * /prioridades — the user-weightable composite index.
 *
 * The baked Futuros composite (public/data/scores.json) weights all 10 pillars
 * equally. But equal weighting is itself an editorial choice. This page lets a
 * stakeholder set their own pillar weights and watch the regional ranking
 * recompute live — borrowing the OECD Better Life Index mechanic, which
 * deliberately publishes NO single authoritative ranking and instead shows how
 * the order moves with the weights. The "movement vs. equal-weight" column is
 * the whole point: there is no one true ranking.
 *
 * All math is client-side over the in-memory scores cache (loaded at bootstrap
 * via main.tsx → loadScores()), so the page is purely additive — no data files,
 * no API. Weights round-trip through the ?w= URL param for shareable links.
 */

type Lang = "es" | "en" | "pt";
type Slug = (typeof PARAMETERS)[number]["slug"];

const SLUGS: Slug[] = PARAMETERS.map((p) => p.slug);
const MAX_W = 10;
const DEFAULT_W = 5;

// === preset priority profiles (raw 0–10 weights; normalized at compute time) ===
interface Preset {
  key: string;
  label: Record<Lang, string>;
  weights: Partial<Record<Slug, number>>; // unlisted pillars fall back to `base`
  base: number;
}

const PRESETS: Preset[] = [
  {
    key: "equitativo",
    label: { es: "Equitativo", en: "Equal", pt: "Equitativo" },
    base: DEFAULT_W,
    weights: {},
  },
  {
    key: "crecimiento",
    label: { es: "Crecimiento", en: "Growth", pt: "Crescimento" },
    base: 2,
    weights: {
      "trabajo-economia": 10,
      "innovacion-soberania-tecnologica": 9,
      infraestructura: 8,
      educacion: 6,
    },
  },
  {
    key: "equidad",
    label: { es: "Equidad humana", en: "Human equity", pt: "Equidade humana" },
    base: 2,
    weights: {
      "cohesion-social-inclusion": 10,
      salud: 9,
      educacion: 9,
      "trabajo-economia": 5,
    },
  },
  {
    key: "sostenibilidad",
    label: { es: "Sostenibilidad", en: "Sustainability", pt: "Sustentabilidade" },
    base: 3,
    weights: {
      "medio-ambiente-clima": 10,
      salud: 7,
      infraestructura: 6,
    },
  },
  {
    key: "soberania",
    label: { es: "Soberanía", en: "Sovereignty", pt: "Soberania" },
    base: 2,
    weights: {
      "innovacion-soberania-tecnologica": 10,
      infraestructura: 8,
      "gobernanza-democratica": 7,
      "trabajo-economia": 5,
    },
  },
  {
    key: "estado-derecho",
    label: { es: "Estado de derecho", en: "Rule of law", pt: "Estado de direito" },
    base: 2,
    weights: {
      "justicia-estado-derecho": 10,
      seguridad: 9,
      "gobernanza-democratica": 9,
    },
  },
];

function presetWeights(p: Preset): Record<Slug, number> {
  const out = {} as Record<Slug, number>;
  for (const s of SLUGS) out[s] = p.weights[s] ?? p.base;
  return out;
}

const EQUAL: Record<Slug, number> = Object.fromEntries(
  SLUGS.map((s) => [s, DEFAULT_W]),
) as Record<Slug, number>;

// === pure scoring helpers ===
function normalize(w: Record<Slug, number>): Record<Slug, number> {
  const sum = SLUGS.reduce((a, s) => a + Math.max(0, w[s] ?? 0), 0) || 1;
  const out = {} as Record<Slug, number>;
  for (const s of SLUGS) out[s] = Math.max(0, w[s] ?? 0) / sum;
  return out;
}

interface Row {
  iso3: string;
  score: number;
  rank: number;
}

function rankWith(w: Record<Slug, number>, latest: Record<string, Record<Slug, number>>): Row[] {
  const nw = normalize(w);
  const scored = COUNTRIES.map((g) => {
    let total = 0;
    for (const s of SLUGS) total += (latest[g.iso3]?.[s] ?? 0) * nw[s];
    return { iso3: g.iso3, score: total };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.map((r, i) => ({ iso3: r.iso3, score: r.score, rank: i + 1 }));
}

// === URL state ===
function encodeWeights(w: Record<Slug, number>): string {
  return SLUGS.map((s) => Math.round(w[s] ?? 0)).join("-");
}
function decodeWeights(raw: string | null): Record<Slug, number> | null {
  if (!raw) return null;
  const parts = raw.split("-").map((x) => parseInt(x, 10));
  if (parts.length !== SLUGS.length || parts.some((x) => Number.isNaN(x))) return null;
  const out = {} as Record<Slug, number>;
  SLUGS.forEach((s, i) => (out[s] = Math.min(MAX_W, Math.max(0, parts[i]))));
  return out;
}

export function PrioridadesPage() {
  const { lang } = useLang() as { lang: Lang };
  const t = useT();
  const [weights, setWeights] = useState<Record<Slug, number>>(EQUAL);
  const [selected, setSelected] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Latest pillar score for every (country, pillar) — read once from the cache.
  const latest = useMemo(() => {
    const out: Record<string, Record<Slug, number>> = {};
    for (const g of COUNTRIES) {
      const row = {} as Record<Slug, number>;
      for (const s of SLUGS) row[s] = getPillar(g.iso3, s)?.latest ?? 0;
      out[g.iso3] = row;
    }
    return out;
  }, []);

  // Read ?w= on mount.
  useEffect(() => {
    const fromUrl = decodeWeights(new URLSearchParams(window.location.search).get("w"));
    if (fromUrl) setWeights(fromUrl);
  }, []);

  // Keep ?w= in sync (replaceState — no history spam).
  useEffect(() => {
    const u = new URL(window.location.href);
    const enc = encodeWeights(weights);
    if (u.searchParams.get("w") === enc) return;
    // Drop the param entirely when it's the equal default — keeps the URL clean.
    if (enc === encodeWeights(EQUAL)) u.searchParams.delete("w");
    else u.searchParams.set("w", enc);
    window.history.replaceState({}, "", u);
  }, [weights]);

  const norm = useMemo(() => normalize(weights), [weights]);
  const ranked = useMemo(() => rankWith(weights, latest), [weights, latest]);
  const baseline = useMemo(() => rankWith(EQUAL, latest), [latest]);
  const baseRank = useMemo(() => {
    const m: Record<string, number> = {};
    baseline.forEach((r) => (m[r.iso3] = r.rank));
    return m;
  }, [baseline]);

  // movement = baselineRank − currentRank  (positive ⇒ moved up)
  const movement = (iso3: string, rank: number) => (baseRank[iso3] ?? rank) - rank;

  const movers = useMemo(() => {
    let climber: { iso3: string; d: number } | null = null;
    let faller: { iso3: string; d: number } | null = null;
    for (const r of ranked) {
      const d = movement(r.iso3, r.rank);
      if (d > 0 && (!climber || d > climber.d)) climber = { iso3: r.iso3, d };
      if (d < 0 && (!faller || d < faller.d)) faller = { iso3: r.iso3, d };
    }
    return { climber, faller };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ranked, baseRank]);

  const maxScore = ranked[0]?.score ?? 100;

  function setOne(slug: Slug, v: number) {
    setWeights((w) => ({ ...w, [slug]: v }));
  }
  function applyPreset(p: Preset) {
    setWeights(presetWeights(p));
  }
  function activePreset(): string | null {
    const enc = encodeWeights(weights);
    for (const p of PRESETS) if (encodeWeights(presetWeights(p)) === enc) return p.key;
    return null;
  }
  async function share() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked — no-op */
    }
  }

  const active = activePreset();
  const sel = selected;
  const selRow = sel ? ranked.find((r) => r.iso3 === sel) : null;

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <TopNav crumb={t("routes-prioridades.crumb")} />
      <main className="max-w-[1180px] mx-auto px-6 py-10 pb-24 w-full">
        {/* Header */}
        <header className="max-w-3xl">
          <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-4">{t("routes-prioridades.title")}</h1>
          <p className="text-[15px] text-[var(--ink-2)] leading-relaxed">{t("routes-prioridades.lede")}</p>
          <p className="text-xs text-[var(--ink-3)] mt-4 leading-relaxed border-l-2 border-[var(--accent)] pl-3">
            {t("routes-prioridades.no_ranking")}
          </p>
        </header>

        <div className="grid lg:grid-cols-[minmax(320px,400px)_1fr] gap-8 mt-10 items-start">
          {/* ── Controls ── */}
          <div className="lg:sticky lg:top-16 flex flex-col gap-6">
            {/* Presets */}
            <section>
              <div className="kicker text-[var(--ink-3)] mb-2">{t("routes-prioridades.presets")}</div>
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map((p) => {
                  const on = active === p.key;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => applyPreset(p)}
                      aria-pressed={on}
                      className={`font-mono text-[11px] tracking-[0.04em] px-2.5 py-1.5 rounded-[2px] border transition-colors ${
                        on
                          ? "border-[var(--accent)] text-[var(--accent)] bg-[var(--paper-2)]"
                          : "border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)]"
                      }`}
                    >
                      {t(`routes-prioridades.preset_${p.key}`)}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Sliders */}
            <section>
              <div className="flex items-center justify-between mb-3">
                <div className="kicker text-[var(--ink-3)]">{t("routes-prioridades.weights")}</div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setWeights(EQUAL)}
                    className="font-mono text-[10px] tracking-[0.1em] uppercase text-[var(--ink-3)] hover:text-[var(--accent)] transition-colors"
                  >
                    {t("routes-prioridades.reset")}
                  </button>
                  <button
                    type="button"
                    onClick={share}
                    className="font-mono text-[10px] tracking-[0.1em] uppercase text-[var(--accent)] hover:text-[var(--ink)] transition-colors"
                  >
                    {copied ? t("routes-prioridades.shared") : t("routes-prioridades.share")}
                  </button>
                </div>
              </div>
              <div className="flex flex-col gap-2.5">
                {PARAMETERS.map((p) => {
                  const v = weights[p.slug] ?? 0;
                  const pct = Math.round(norm[p.slug] * 100);
                  return (
                    <div key={p.slug} className="flex items-center gap-3">
                      <label
                        htmlFor={`w-${p.slug}`}
                        className="text-[12px] text-[var(--ink-2)] w-[40%] shrink-0 leading-tight flex items-center gap-1.5"
                      >
                        <span className="font-mono text-[var(--ink-3)] text-[11px]" aria-hidden>
                          {p.icon}
                        </span>
                        {paramName(p.slug, lang)}
                      </label>
                      <input
                        id={`w-${p.slug}`}
                        type="range"
                        min={0}
                        max={MAX_W}
                        step={1}
                        value={v}
                        onChange={(e) => setOne(p.slug, Number(e.target.value))}
                        className="flex-1 accent-[var(--accent)] cursor-pointer"
                        aria-valuetext={`${pct}%`}
                      />
                      <span className="font-mono text-[11px] text-[var(--ink-3)] w-9 text-right tabular-nums">
                        {pct}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Movers summary */}
            <section className="border-t border-[var(--hairline)] pt-4 flex flex-col gap-2">
              {movers.climber ? (
                <div className="flex items-center justify-between text-[12px]">
                  <span className="kicker text-[var(--ink-3)]">{t("routes-prioridades.climber")}</span>
                  <span className="text-[var(--ink)]">
                    {countryName(movers.climber.iso3, lang)}{" "}
                    <span className="font-mono text-[var(--accent)]">▲{movers.climber.d}</span>
                  </span>
                </div>
              ) : null}
              {movers.faller ? (
                <div className="flex items-center justify-between text-[12px]">
                  <span className="kicker text-[var(--ink-3)]">{t("routes-prioridades.faller")}</span>
                  <span className="text-[var(--ink)]">
                    {countryName(movers.faller.iso3, lang)}{" "}
                    <span className="font-mono" style={{ color: "#b3251f" }}>
                      ▼{Math.abs(movers.faller.d)}
                    </span>
                  </span>
                </div>
              ) : null}
              {!movers.climber && !movers.faller ? (
                <div className="text-[12px] text-[var(--ink-3)]">{t("routes-prioridades.no_move")}</div>
              ) : null}
            </section>
          </div>

          {/* ── Ranking ── */}
          <div>
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="kicker text-[var(--ink-3)]">{t("routes-prioridades.ranking")}</h2>
              <span className="text-[10px] text-[var(--ink-3)]">{t("routes-prioridades.movement_help")}</span>
            </div>
            <ol className="flex flex-col">
              {ranked.map((r) => {
                const d = movement(r.iso3, r.rank);
                const isSel = sel === r.iso3;
                const w = maxScore > 0 ? (r.score / maxScore) * 100 : 0;
                return (
                  <li key={r.iso3}>
                    <button
                      type="button"
                      onClick={() => setSelected(isSel ? null : r.iso3)}
                      aria-expanded={isSel}
                      className={`w-full text-left grid grid-cols-[2rem_1fr_auto_3.5rem] items-center gap-3 py-2 border-b border-[var(--hairline)] transition-colors hover:bg-[var(--paper-2)] ${
                        isSel ? "bg-[var(--paper-2)]" : ""
                      }`}
                    >
                      <span className="font-mono text-[12px] text-[var(--ink-3)] tabular-nums text-right">
                        {r.rank}
                      </span>
                      <span className="min-w-0">
                        <span className="text-[14px] text-[var(--ink)] truncate block">
                          {countryName(r.iso3, lang)}
                        </span>
                        <span className="block h-1 mt-1 rounded-full bg-[var(--hairline)] overflow-hidden">
                          <span
                            className="block h-full bg-[var(--accent)]"
                            style={{ width: `${w}%` }}
                          />
                        </span>
                      </span>
                      <span className="font-mono text-[14px] text-[var(--ink)] tabular-nums">
                        {Math.round(r.score)}
                      </span>
                      <span className="font-mono text-[12px] tabular-nums text-right">
                        {d > 0 ? (
                          <span className="text-[var(--accent)]">▲{d}</span>
                        ) : d < 0 ? (
                          <span style={{ color: "#b3251f" }}>▼{Math.abs(d)}</span>
                        ) : (
                          <span className="text-[var(--ink-3)]">—</span>
                        )}
                      </span>
                    </button>

                    {/* Per-country breakdown */}
                    {isSel ? (
                      <div className="px-3 py-4 bg-[var(--paper)] border-b border-[var(--hairline)]">
                        <div className="kicker text-[var(--ink-3)] mb-3">{t("routes-prioridades.breakdown")}</div>
                        <div className="grid grid-cols-[1fr_3.5rem_3rem_3.5rem] gap-x-3 gap-y-1.5 text-[12px]">
                          <span className="kicker text-[var(--ink-3)]">{t("routes-prioridades.pillar")}</span>
                          <span className="kicker text-[var(--ink-3)] text-right">{t("routes-prioridades.pillar_score")}</span>
                          <span className="kicker text-[var(--ink-3)] text-right">{t("routes-prioridades.weight_pct")}</span>
                          <span className="kicker text-[var(--ink-3)] text-right">{t("routes-prioridades.contribution")}</span>
                          {[...PARAMETERS]
                            .map((p) => ({
                              p,
                              s: latest[r.iso3]?.[p.slug] ?? 0,
                              w: norm[p.slug],
                            }))
                            .sort((a, b) => b.s * b.w - a.s * a.w)
                            .map(({ p, s, w: pw }) => (
                              <PillarRow
                                key={p.slug}
                                name={paramName(p.slug, lang)}
                                icon={p.icon}
                                score={s}
                                weightPct={Math.round(pw * 100)}
                              />
                            ))}
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ol>
            {selRow ? null : (
              <p className="text-[11px] text-[var(--ink-3)] mt-3">{t("routes-prioridades.breakdown_hint")}</p>
            )}
          </div>
        </div>

        {/* Method note */}
        <footer className="mt-14 border-t border-[var(--hairline)] pt-6 max-w-3xl">
          <p className="text-[11px] text-[var(--ink-3)] leading-relaxed">{t("routes-prioridades.method")}</p>
          <Link
            to="/metodologia"
            className="inline-block mt-2 font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--accent)] hover:text-[var(--ink)] transition-colors"
          >
            {t("routes-prioridades.method_link")} →
          </Link>
        </footer>
      </main>
    </div>
  );
}

function PillarRow({
  name,
  icon,
  score,
  weightPct,
}: {
  name: string;
  icon: string;
  score: number;
  weightPct: number;
}) {
  const contribution = Math.round((score * weightPct) / 100);
  return (
    <>
      <span className="text-[var(--ink-2)] flex items-center gap-1.5 min-w-0">
        <span className="font-mono text-[var(--ink-3)] text-[11px]" aria-hidden>
          {icon}
        </span>
        <span className="truncate">{name}</span>
      </span>
      <span className="font-mono text-[var(--ink)] text-right tabular-nums">{Math.round(score)}</span>
      <span className="font-mono text-[var(--ink-3)] text-right tabular-nums">{weightPct}%</span>
      <span className="font-mono text-[var(--ink)] text-right tabular-nums">{contribution}</span>
    </>
  );
}
