import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid,
} from "recharts";
import { TopNav } from "@/components/TopNav";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { ProvenanceFooter } from "@/components/governance/ProvenanceFooter";
import { MiniLineChart } from "@/components/MiniLineChart";
import { deepLinkFor } from "@/lib/source-registry";
import { pickSuffixed } from "@/lib/localize-geo";

/**
 * /accion-climatica — Índice de Acción Climática (IAC).
 *
 * Embeds the "México por el Clima" (MPC) platform thesis — *visibility as the
 * engine of climate action* — applied to all 25 LATAM countries. The MPC
 * platform is Mexico-only; "apply to all countries" = re-frame the platform's
 * existing primitives (directory=/personas, graph=/personas/red, territory=
 * /atlas) through the MPC theory of change, anchored by a real, cited Índice de
 * Acción Climática computed from 15 already-baked climate indicators.
 *
 * The index/detail mechanics mirror /soberania-computo (ISC): ranking rail +
 * component bars + cited inputs + binding constraint + methodology. ES-primary,
 * collision-free (new file, reads only the baked index). No actor self-ID gate
 * (the actor taxonomy is presented descriptively, never as a chooser).
 */

/**
 * The baked index carries `_en` / `_pt` siblings next to every `_es` string
 * (100% coverage on labels/notes as of the 2026-06 bake). These interfaces MUST
 * declare them — a shape that lists only `_es` makes the translations invisible
 * to the compiler and is how this page regressed to Spanish-only. Every read
 * below goes through pickSuffixed(obj, base, lang), never `.foo_es` directly.
 */
interface LocalizedLabel { label_es: string; label_en?: string; label_pt?: string }
interface LocalizedName { name_es: string; name_en?: string; name_pt?: string }
interface CompInput extends LocalizedLabel {
  key: string; value: number; unit: string;
  direction: "up" | "down"; normalized: number; citation_id: string;
  source: string; component: string;
}
interface CompScore extends LocalizedLabel { key: string; weight: number; score: number | null; }
interface RiskItem extends LocalizedLabel {
  key: string; value: number; unit: string;
  direction: "up" | "down" | "neutral"; scored: boolean;
  citation_id: string; source: string;
  note_es: string; note_en?: string; note_pt?: string;
  vintage_year: number;
}
interface ActionInstrument extends LocalizedName { slug: string; issuer: string; type: string; ticket_range_label?: string; application_url?: string; }
interface ActionPilot extends LocalizedName { slug: string; is_primary: boolean; capex_usd: number | null; impact_unit: string; themes: string[]; instruments: ActionInstrument[]; }
interface ActorMix { policy: number; regulator: number; funder: number; implementer: number; civic: number; total: number; }
interface Action {
  pilots: ActionPilot[]; actor_mix: ActorMix;
  bottleneck_es: string | null; bottleneck_en?: string | null; bottleneck_pt?: string | null;
}
interface IACRecord {
  geography_iso: string; country_name: string; iac: number; rank: number;
  components: CompScore[]; binding_constraint: (LocalizedLabel & { key: string; score: number }) | null;
  inputs: CompInput[]; risk_profile: RiskItem[]; action: Action | null;
}
interface DataSource extends LocalizedLabel { key: string; source: string; source_url: string; }
interface TPoint { year: number; value: number; }
interface Mover { geography_iso: string; country_name: string; from: number; to: number; delta: number; base_year: number; end_year: number; }
interface Trajectory extends LocalizedLabel {
  base_year: number; end_year: number; years: number[];
  note_es: string; note_en?: string; note_pt?: string;
  regional_mean: TPoint[]; series: Record<string, TPoint[]>;
  sigma: { cv_first: number; cv_last: number; cv_change_pct: number | null; verdict: string; series: { year: number; cv: number }[] };
  beta: { slope: number; r2: number; n: number; verdict: string };
  movers: Mover[];
}
interface IACIndex {
  title_es: string; title_en?: string; title_pt?: string;
  description_es: string; description_en?: string; description_pt?: string;
  methodology_es: string; methodology_en?: string; methodology_pt?: string;
  weights: (LocalizedLabel & { key: string; weight: number })[];
  n_countries: number; sources: DataSource[]; trajectory: Trajectory | null;
  climate_instruments: ActionInstrument[]; records: IACRecord[];
  generated_at: string;
}

const ACTOR_META: { key: keyof ActorMix; tone: string }[] = [
  { key: "funder", tone: "#c98500" },
  { key: "implementer", tone: "#1baf7a" },
  { key: "regulator", tone: "#3471ba" },
  { key: "policy", tone: "#4a3aa7" },
  { key: "civic", tone: "#eb6834" },
];
function fmtUsd(v: number | null, t: ReturnType<typeof useT>): string {
  if (!v) return "—";
  if (v >= 1e9) return `US$${(v / 1e9).toFixed(1)} ${t("routes-accion-climatica.unit_billion")}`;
  if (v >= 1e6) return `US$${Math.round(v / 1e6)} M`;
  if (v >= 1e3) return `US$${Math.round(v / 1e3)} k`;
  return `US$${v}`;
}

const VERDICT_TONE: Record<string, { suffix: string; tone: string }> = {
  convergencia: { suffix: "verdict_convergencia", tone: "var(--good)" },
  divergencia: { suffix: "verdict_divergencia", tone: "#b3251f" },
  estable: { suffix: "verdict_estable", tone: "#c98500" },
  "sin-señal": { suffix: "verdict_sin_senal", tone: "#4d545e" },
  "muestra-insuficiente": { suffix: "verdict_muestra_insuficiente", tone: "#4d545e" },
};

const COMP_COLOR: Record<string, string> = {
  transicion: "#1baf7a",
  huella: "#c98500",
  capital_natural: "#3471ba",
  acceso: "#4a3aa7",
  adaptacion: "#eb6834",
};
function srcOf(cid: string): string { return (cid || "").split("-")[0].toUpperCase(); }
// UI language → BCP-47 locale for number formatting. Explicit three-way map: a
// pinned "es" gives EN readers "1.234", and "es-419" would be byte-identical to
// en-US (wrong for pt-BR).
const NUM_LOCALE: Record<Lang, string> = { es: "es", en: "en-US", pt: "pt-BR" };

// Compact numeric format: thousands → grouped int; |v|<10 → 2 decimals (keeps
// ND-GAIN 0–1 indices legible); otherwise 1 decimal.
function fmtVal(v: number, lang: Lang): string {
  if (v >= 1000) return Math.round(v).toLocaleString(NUM_LOCALE[lang]);
  if (Math.abs(v) < 10) return Number.isInteger(v) ? String(v) : v.toFixed(2);
  return v.toFixed(1);
}

// MPC's 4 progressive modules, re-mapped to Futuros primitives. Presented as an
// ecosystem narrative — no self-ID gate (memory: feedback_no_persona_chooser).
const MODULES: { n: string; to?: string }[] = [
  { n: "M1", to: "/personas" },
  { n: "M2", to: "/personas/red" },
  { n: "M3", to: "/atlas" },
  { n: "M4" },
];

// MPC actor taxonomy (PDF p.6) — described, not gated. What visibility does for each.
const ECOSYSTEM_ACTORS = ["empresas", "fondos", "ong", "gobierno", "academia", "desarrolladores", "emprendedores"];

export function AccionClimaticaPage() {
  const t = useT();
  const { lang } = useLang();
  const [data, setData] = useState<IACIndex | null>(null);
  const [iso, setIso] = useState<string>("URY");

  useEffect(() => {
    fetch("/data/climate-action/_index.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: IACIndex | null) => { setData(d); if (d?.records?.[0]) setIso(d.records[0].geography_iso); })
      .catch(() => setData(null));
  }, []);

  const sel = useMemo(() => data?.records.find((r) => r.geography_iso === iso) ?? null, [data, iso]);

  // binding-constraint distribution
  const bottlenecks = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of data?.records ?? []) {
      const b = pickSuffixed(r.binding_constraint ?? undefined, "label", lang);
      if (b) m.set(b, (m.get(b) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [data, lang]);

  return (
    <div className="min-h-[100svh] bg-bg text-ink flex flex-col">
      <TopNav crumb={t("nav.accion_climatica")} />
      <main className="w-full max-w-[1100px] mx-auto px-5 sm:px-6 py-6 sm:py-8 pb-24 md:pb-12">
        <header className="mb-7">
          <div className="kicker text-ink-dim mb-2">{t("routes-accion-climatica.kicker_hero")}</div>
          <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-3">
            {t("routes-accion-climatica.hero_title")}
          </h1>
          <p className="text-ink-mute leading-relaxed max-w-3xl">
            {t("routes-accion-climatica.hero_p_1")}{" "}
            <strong className="text-ink">{t("routes-accion-climatica.hero_p_fragmentado")}</strong>
            {t("routes-accion-climatica.hero_p_2")}
            <strong className="text-ink">{t("routes-accion-climatica.hero_p_coordinacion")}</strong>
            {t("routes-accion-climatica.hero_p_3")}
            <em>{t("routes-accion-climatica.hero_p_iac")}</em>
            {t("routes-accion-climatica.hero_p_4")}
            <strong className="text-ink">{t("routes-accion-climatica.hero_p_mit_adap")}</strong>
            {t("routes-accion-climatica.hero_p_5")}
          </p>
        </header>

        {/* Theory of change — 3 premises */}
        <section className="mb-6">
          <div className="kicker text-ink-dim mb-2">{t("routes-accion-climatica.toc_kicker")}</div>
          <div className="grid sm:grid-cols-3 gap-3">
            {[{ n: "01" }, { n: "02" }, { n: "03" }].map((p) => (
              <div key={p.n} className="panel-soft p-4">
                <div className="font-mono text-[11px] text-accent mb-1.5">{p.n}</div>
                <div className="text-sm text-ink mb-1.5 leading-snug">{t(`routes-accion-climatica.premise_${p.n}_h`)}</div>
                <p className="text-xs text-ink-mute leading-relaxed">{t(`routes-accion-climatica.premise_${p.n}_b`)}</p>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-ink-dim leading-relaxed mt-2">
            {t("routes-accion-climatica.toc_footnote")}
          </p>
        </section>

        {!data ? (
          <div className="panel-soft p-8 text-center text-ink-mute text-sm">{t("routes-accion-climatica.loading")}</div>
        ) : (
          <>
            {/* binding-constraint distribution */}
            <div className="panel-soft p-4 mb-5">
              <div className="kicker text-ink-dim mb-2">{t("routes-accion-climatica.binding_dist_kicker")}</div>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5">
                {bottlenecks.map(([label, n]) => (
                  <span key={label} className="text-xs text-ink-mute">
                    <span className="font-mono text-ink text-sm">{n}</span> · {label}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid lg:grid-cols-[300px_1fr] gap-5">
              {/* ranking rail */}
              <aside className="lg:border-r lg:border-line lg:pr-4">
                <div className="kicker text-ink-dim mb-2">{t("routes-accion-climatica.ranking_kicker", { n: data.n_countries })}</div>
                <ul className="space-y-0.5 max-h-[72vh] overflow-y-auto scroll-thin">
                  {data.records.map((r) => {
                    const s = r.geography_iso === iso;
                    return (
                      <li key={r.geography_iso}>
                        <button type="button" onClick={() => setIso(r.geography_iso)}
                          className={`w-full text-left px-2 py-1.5 rounded-[2px] flex items-center gap-2 ${s ? "bg-accent/10" : "hover:bg-bg-soft"}`}>
                          <span className="font-mono text-[10px] text-ink-dim w-5 text-right">{r.rank}</span>
                          <span className={`text-xs truncate flex-1 ${s ? "text-accent" : "text-ink"}`}>{r.country_name}</span>
                          <span className="h-1.5 rounded-full" style={{ width: `${Math.max(4, r.iac * 0.6)}px`, background: s ? "var(--accent)" : "var(--ink-3)" }} />
                          <span className="font-mono text-[10px] tabular-nums text-ink-mute w-8 text-right">{r.iac}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </aside>

              {/* detail */}
              <section className="min-w-0">
                {sel && <IACDetail rec={sel} best={data.records[0]} />}
              </section>
            </div>

            {/* conexiones — diagnosis → acción */}
            {sel?.action && <ConexionesSection rec={sel} />}

            {/* trayectorias + convergencia */}
            {data.trajectory && sel && (
              <TrajectorySection t={data.trajectory} iso={sel.geography_iso} countryName={sel.country_name} />
            )}

            {/* capas de datos */}
            <section className="panel-soft p-4 mt-5">
              <div className="kicker text-ink-dim mb-3">{t("routes-accion-climatica.datalayers_kicker")}</div>
              <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5">
                {data.sources.map((s) => (
                  <li key={s.key} className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="text-ink-mute truncate">{pickSuffixed(s, "label", lang)}</span>
                    <a href={s.source_url} target="_blank" rel="noopener noreferrer"
                      className="font-mono text-[10px] text-accent hover:text-accent-2 whitespace-nowrap shrink-0">
                      {s.source} ↗
                    </a>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-ink-dim leading-relaxed mt-3">
                {t("routes-accion-climatica.datalayer_p_1")}<span style={{ color: COMP_COLOR.adaptacion }}>{t("routes-accion-climatica.datalayer_adaptacion")}</span>
                {t("routes-accion-climatica.datalayer_p_2")}
                <span className="text-ink-mute">World Bank CCKP</span>{t("routes-accion-climatica.datalayer_p_3")}<span className="text-ink-mute">ND-GAIN</span>
                {t("routes-accion-climatica.datalayer_p_4")}
              </p>
            </section>

            {/* 4 modules + actor ecosystem */}
            <section className="mt-6">
              <div className="kicker text-ink-dim mb-2">{t("routes-accion-climatica.modules_kicker")}</div>
              <div className="grid sm:grid-cols-2 gap-3">
                {MODULES.map((m) => (
                  <div key={m.n} className="panel-soft p-4 flex flex-col">
                    <div className="flex items-baseline gap-2 mb-1.5">
                      <span className="font-mono text-[11px] text-accent">{m.n}</span>
                      <span className="text-sm text-ink">{t(`routes-accion-climatica.module_${m.n.toLowerCase()}_name`)}</span>
                    </div>
                    <p className="text-xs text-ink-mute leading-relaxed flex-1">{t(`routes-accion-climatica.module_${m.n.toLowerCase()}_desc`)}</p>
                    {m.to && (
                      <Link to={m.to} className="text-[11px] font-mono text-accent hover:text-accent-2 mt-2">
                        {t(`routes-accion-climatica.module_${m.n.toLowerCase()}_cta`)}
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section className="panel-soft p-4 mt-5">
              <div className="kicker text-ink-dim mb-2">{t("routes-accion-climatica.ecosystem_kicker")}</div>
              <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5">
                {ECOSYSTEM_ACTORS.map((a) => (
                  <li key={a} className="text-xs leading-relaxed">
                    <span className="text-ink">{t(`routes-accion-climatica.eco_${a}_label`)}</span>
                    <span className="text-ink-mute"> · {t(`routes-accion-climatica.eco_${a}_gain`)}</span>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-ink-dim leading-relaxed mt-3">
                {t("routes-accion-climatica.ecosystem_footnote")}
              </p>
            </section>

            <details className="panel-soft p-4 mt-5">
              <summary className="cursor-pointer text-sm text-ink-mute hover:text-ink">{t("routes-accion-climatica.methodology_summary")}</summary>
              <p className="text-xs text-ink-mute leading-relaxed mt-3">{pickSuffixed(data, "methodology", lang)}</p>
              <p className="text-xs text-ink-mute leading-relaxed mt-2">{pickSuffixed(data, "description", lang)}</p>
              <div className="flex flex-wrap gap-3 mt-3 font-mono text-[11px]">
                {data.weights.map((w) => (
                  <span key={w.key} className="text-ink-mute">
                    <span style={{ color: COMP_COLOR[w.key] }}>■</span> {pickSuffixed(w, "label", lang)} {Math.round(w.weight * 100)}%
                  </span>
                ))}
              </div>
            </details>

            <ProvenanceFooter
              model="claude-opus-4-7"
              ranAt={data.generated_at}
            />
          </>
        )}
      </main>
    </div>
  );
}

function IACDetail({ rec, best }: { rec: IACRecord; best: IACRecord }) {
  const t = useT();
  const { lang } = useLang();
  return (
    <div className="space-y-5">
      <div className="flex items-baseline justify-between flex-wrap gap-2">
        <h2 className="text-xl font-medium text-ink">
          #{rec.rank} {rec.country_name} · <span className="font-mono text-accent">{t("routes-accion-climatica.iac_acronym")} {rec.iac}</span>
        </h2>
        {rec.binding_constraint && (
          <span className="font-mono text-[10px] uppercase tracking-wide px-2 py-0.5 border rounded-[2px]"
            style={{ color: COMP_COLOR[rec.binding_constraint.key], borderColor: `color-mix(in srgb, ${COMP_COLOR[rec.binding_constraint.key]} 40%, transparent)` }}
            title={t("routes-accion-climatica.binding_title")}>
            {t("routes-accion-climatica.cuello_prefix")} {pickSuffixed(rec.binding_constraint, "label", lang)} ({rec.binding_constraint.score})
          </span>
        )}
      </div>

      {/* component bars */}
      <div className="panel-soft p-4 space-y-3">
        <div className="kicker text-ink-dim">{t("routes-accion-climatica.subindices_kicker")}</div>
        {rec.components.map((c) => {
          const color = COMP_COLOR[c.key] ?? "var(--ink-3)";
          const isBind = rec.binding_constraint?.key === c.key;
          return (
            <div key={c.key} className="grid grid-cols-[1fr_2.5fr_auto] items-center gap-x-3">
              <span className={`text-xs ${isBind ? "text-ink" : "text-ink-mute"}`}>
                {pickSuffixed(c, "label", lang)} <span className="text-ink-dim font-mono text-[10px]">{Math.round(c.weight * 100)}%</span>
              </span>
              <div className="h-2.5 bg-bg-soft rounded-[2px] overflow-hidden">
                <div className="h-full rounded-[2px]" style={{ width: `${c.score ?? 0}%`, background: color, opacity: isBind ? 1 : 0.7 }} />
              </div>
              <span className="font-mono text-[11px] tabular-nums text-right w-10" style={{ color }}>{c.score ?? "—"}</span>
            </div>
          );
        })}
      </div>

      {/* cited inputs */}
      <div className="panel-soft p-4">
        <div className="kicker text-ink-dim mb-3">{t("routes-accion-climatica.inputs_kicker")}</div>
        <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5">
          {rec.inputs.map((i) => (
            <li key={i.key} className="flex items-baseline justify-between gap-2 text-xs">
              <span className="text-ink-mute truncate">
                {pickSuffixed(i, "label", lang)}
                <span className="text-ink-dim ml-1" title={i.direction === "down" ? t("routes-accion-climatica.dir_down") : t("routes-accion-climatica.dir_up")}>
                  {i.direction === "down" ? "↓" : "↑"}
                </span>
              </span>
              <a href={deepLinkFor(i.citation_id)} target="_blank" rel="noopener noreferrer"
                className="font-mono tabular-nums text-ink whitespace-nowrap hover:text-accent" title={i.citation_id}>
                {fmtVal(i.value, lang)}
                <span className="text-ink-dim ml-1.5 text-[9px]">{srcOf(i.citation_id)} ↗</span>
              </a>
            </li>
          ))}
        </ul>
      </div>

      {/* climate-risk profile (CCKP projections + ND-GAIN) */}
      {rec.risk_profile?.length > 0 && (
        <div className="panel-soft p-4" style={{ borderColor: `color-mix(in srgb, ${COMP_COLOR.adaptacion} 22%, transparent)` }}>
          <div className="kicker mb-1" style={{ color: COMP_COLOR.adaptacion }}>{t("routes-accion-climatica.risk_kicker")}</div>
          <p className="text-[11px] text-ink-dim leading-relaxed mb-3">
            {t("routes-accion-climatica.risk_intro_1")}<span className="text-ink-mute">●</span>{t("routes-accion-climatica.risk_intro_2")}
          </p>
          <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5">
            {rec.risk_profile.map((ri) => (
              <li key={ri.key} className="flex items-baseline justify-between gap-2 text-xs" title={pickSuffixed(ri, "note", lang)}>
                <span className="text-ink-mute truncate">
                  {ri.scored && <span className="mr-1" style={{ color: COMP_COLOR.adaptacion }}>●</span>}
                  {pickSuffixed(ri, "label", lang)}
                  {ri.direction !== "neutral" && (
                    <span className="text-ink-dim ml-1">{ri.direction === "down" ? "↓" : "↑"}</span>
                  )}
                </span>
                <a href={deepLinkFor(ri.citation_id)} target="_blank" rel="noopener noreferrer"
                  className="font-mono tabular-nums text-ink whitespace-nowrap hover:text-accent" title={ri.citation_id}>
                  {fmtVal(ri.value, lang)}<span className="text-ink-dim ml-1 text-[9px]">{ri.unit}</span>
                  <span className="text-ink-dim ml-1.5 text-[9px]">{srcOf(ri.citation_id)} ↗</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {rec.rank > 1 && (
        <p className="text-[11px] text-ink-dim font-mono leading-relaxed">
          {t("routes-accion-climatica.gap_line", {
            leader: best.country_name,
            iac: best.iac,
            country: rec.country_name,
            gap: Math.round((best.iac - rec.iac) * 10) / 10,
            constraint: pickSuffixed(rec.binding_constraint ?? undefined, "label", lang).toLocaleLowerCase(lang),
          })}
        </p>
      )}
    </div>
  );
}

function ConexionesSection({ rec }: { rec: IACRecord }) {
  const t = useT();
  const { lang } = useLang();
  const action = rec.action!;
  const mix = action.actor_mix;
  const constraintKey = rec.binding_constraint?.key;
  // pilots that address the binding constraint first, then the rest
  const pilots = useMemo(() => {
    const rel = action.pilots.filter((p) => constraintKey && p.themes.includes(constraintKey));
    const other = action.pilots.filter((p) => !(constraintKey && p.themes.includes(constraintKey)));
    return [...rel, ...other];
  }, [action.pilots, constraintKey]);
  const relCount = constraintKey ? action.pilots.filter((p) => p.themes.includes(constraintKey)).length : 0;

  return (
    <section className="mt-6">
      <div className="kicker text-ink-dim mb-2">{t("routes-accion-climatica.conexiones_kicker")}</div>
      <p className="text-ink-mute text-sm leading-relaxed max-w-3xl mb-4">
        {t("routes-accion-climatica.conexiones_p_1")}
        <strong className="text-ink">{rec.country_name}</strong>
        {rec.binding_constraint && <> (<span style={{ color: COMP_COLOR[rec.binding_constraint.key] }}>{pickSuffixed(rec.binding_constraint, "label", lang)}</span>)</>}{" "}
        {t("routes-accion-climatica.conexiones_p_2")}
      </p>

      <div className="grid lg:grid-cols-2 gap-4">
        {/* actor mix */}
        <div className="panel-soft p-4">
          <div className="kicker text-ink-dim mb-1">{t("routes-accion-climatica.actor_mix_kicker", { total: mix.total })}</div>
          <p className="text-[11px] text-ink-dim leading-relaxed mb-3">
            {t("routes-accion-climatica.actor_mix_note_1")}<em>{t("routes-accion-climatica.actor_mix_note_inferida")}</em>{t("routes-accion-climatica.actor_mix_note_2")}
          </p>
          {mix.total > 0 ? (
            <>
              <div className="flex h-3 rounded-[2px] overflow-hidden mb-2">
                {ACTOR_META.map((a) => {
                  const n = mix[a.key] as number;
                  return n > 0 ? <div key={a.key} style={{ width: `${(n / mix.total) * 100}%`, background: a.tone }} title={`${t(`routes-accion-climatica.actor_${a.key}`)}: ${n}`} /> : null;
                })}
              </div>
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {ACTOR_META.map((a) => (
                  <li key={a.key} className="text-xs text-ink-mute">
                    <span className="inline-block w-2 h-2 rounded-[1px] mr-1 align-middle" style={{ background: a.tone }} />
                    {t(`routes-accion-climatica.actor_${a.key}`)} <span className="font-mono text-ink">{mix[a.key] as number}</span>
                  </li>
                ))}
              </ul>
              {action.bottleneck_es && (
                <p className="text-xs text-ink-mute leading-relaxed mt-3 pt-3 border-t border-line-soft">
                  <span className="text-warn">⚠</span> {pickSuffixed(action, "bottleneck", lang)}
                </p>
              )}
            </>
          ) : (
            <p className="text-xs text-ink-dim">{t("routes-accion-climatica.no_actors")}</p>
          )}
          <Link to="/personas/red" className="text-[11px] font-mono text-accent hover:text-accent-2 mt-3 inline-block">
            {t("routes-accion-climatica.open_network")}
          </Link>
        </div>

        {/* pilots + instruments */}
        <div className="panel-soft p-4">
          <div className="kicker text-ink-dim mb-1">{t("routes-accion-climatica.pilots_kicker", { n: action.pilots.length })}</div>
          <p className="text-[11px] text-ink-dim leading-relaxed mb-3">
            {relCount > 0 && rec.binding_constraint
              ? <>{t("routes-accion-climatica.pilots_marked_pre")}<span style={{ color: COMP_COLOR[rec.binding_constraint.key] }}>●</span>{t("routes-accion-climatica.pilots_marked_post")}</>
              : t("routes-accion-climatica.pilots_country_note")}
          </p>
          {action.pilots.length > 0 ? (
            <ul className="space-y-2.5 max-h-[360px] overflow-y-auto scroll-thin">
              {pilots.slice(0, 8).map((p) => {
                const hits = constraintKey && p.themes.includes(constraintKey);
                return (
                  <li key={p.slug} className="border-b border-line-soft pb-2.5 last:border-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <Link to="/pilotos/$slug" params={{ slug: p.slug }} className="text-xs text-ink hover:text-accent leading-snug">
                        {hits && rec.binding_constraint && <span className="mr-1" style={{ color: COMP_COLOR[rec.binding_constraint.key] }}>●</span>}
                        {pickSuffixed(p, "name", lang)}
                      </Link>
                      <span className="font-mono text-[10px] text-ink-mute whitespace-nowrap shrink-0">{fmtUsd(p.capex_usd, t)}</span>
                    </div>
                    {p.instruments.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {p.instruments.map((it) => (
                          <a key={it.slug} href={it.application_url || undefined} target="_blank" rel="noopener noreferrer"
                            title={`${pickSuffixed(it, "name", lang)} · ${it.issuer} · ${it.ticket_range_label ?? it.type}`}
                            className="font-mono text-[9px] text-ink-mute hover:text-accent border border-line rounded-[2px] px-1 py-px">
                            {it.issuer}{it.application_url ? " ↗" : ""}
                          </a>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-xs text-ink-dim">{t("routes-accion-climatica.no_pilots")}</p>
          )}
          <div className="flex gap-4 mt-3">
            <Link to="/pilotos" className="text-[11px] font-mono text-accent hover:text-accent-2">{t("routes-accion-climatica.see_all_pilots")}</Link>
            <Link to="/instrumentos" className="text-[11px] font-mono text-accent hover:text-accent-2">{t("routes-accion-climatica.capital_instruments")}</Link>
          </div>
        </div>
      </div>
    </section>
  );
}

function TrajectorySection({ t, iso, countryName }: { t: Trajectory; iso: string; countryName: string }) {
  const tt = useT();
  const sigmaVm = VERDICT_TONE[t.sigma.verdict] ?? VERDICT_TONE["estable"];
  const betaVm = VERDICT_TONE[t.beta.verdict] ?? VERDICT_TONE["sin-señal"];
  // merge regional mean + selected country into one year-keyed series for the chart
  const chartData = useMemo(() => {
    const reg = new Map(t.regional_mean.map((p) => [p.year, p.value]));
    const pais = new Map((t.series[iso] ?? []).map((p) => [p.year, p.value]));
    return t.years.map((y) => ({ year: y, region: reg.get(y) ?? null, pais: pais.get(y) ?? null }));
  }, [t, iso]);
  const selMover = t.movers.find((m) => m.geography_iso === iso);
  const topMovers = t.movers.slice(0, 5);
  const laggards = t.movers.slice(-3).reverse();

  return (
    <section className="mt-6">
      <div className="kicker text-ink-dim mb-2">{tt("routes-accion-climatica.traj_kicker", { from: t.base_year, to: t.end_year })}</div>
      <p className="text-ink-mute text-sm leading-relaxed max-w-3xl mb-4">
        {tt("routes-accion-climatica.traj_intro_1")}
        <strong className="text-ink">{tt("routes-accion-climatica.traj_intro_mitigacion")}</strong>{tt("routes-accion-climatica.traj_intro_2")}
        <em>{tt("routes-accion-climatica.traj_intro_dentro")}</em>{tt("routes-accion-climatica.traj_intro_3")}
      </p>

      {/* main trajectory chart */}
      <div className="panel-soft p-4 mb-4">
        <div className="kicker text-ink-dim mb-3">
          {tt("routes-accion-climatica.chart_title", { country: countryName })}
        </div>
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={chartData} margin={{ top: 5, right: 14, bottom: 18, left: -6 }}>
            <CartesianGrid strokeDasharray="2 4" stroke="var(--hairline)" />
            <XAxis dataKey="year" tick={{ fontSize: 10, fill: "var(--ink-3)" }} stroke="var(--hairline)"
              label={{ value: tt("routes-accion-climatica.axis_year"), position: "insideBottom", offset: -8, fontSize: 10, fill: "var(--ink-3)" }} />
            <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "var(--ink-3)" }} stroke="var(--hairline)" width={42}
              label={{ value: tt("routes-accion-climatica.axis_iac_mitig"), angle: -90, position: "insideLeft", offset: 14, fontSize: 10, fill: "var(--ink-3)" }} />
            <Tooltip itemSorter={() => 0} contentStyle={{ background: "var(--bg-elev)", border: "1px solid var(--hairline)", fontSize: 11 }}
              formatter={(v, n) => [typeof v === "number" ? v.toFixed(1) : "—", n === "pais" ? countryName : tt("routes-accion-climatica.region")]} />
            <Line type="monotone" dataKey="region" stroke="var(--ink-3)" strokeWidth={1.5} strokeDasharray="4 3" dot={false} connectNulls name="region" />
            <Line type="monotone" dataKey="pais" stroke="var(--accent)" strokeWidth={2} dot={false} connectNulls name="pais" />
          </LineChart>
        </ResponsiveContainer>
        {selMover && (
          <p className="text-[11px] text-ink-dim font-mono mt-1">
            {countryName}: {selMover.from} → <span className="text-ink">{selMover.to}</span>{" "}
            ({selMover.delta >= 0 ? "+" : ""}{selMover.delta} pts, {selMover.base_year}–{selMover.end_year}).
          </p>
        )}
      </div>

      <div className="grid sm:grid-cols-2 gap-4 mb-4">
        {/* σ-convergence */}
        <div className="panel-soft p-4">
          <div className="kicker text-ink-dim mb-1">{tt("routes-accion-climatica.sigma_kicker")}</div>
          <div className="text-xl font-medium mb-1" style={{ color: sigmaVm.tone }}>{tt(`routes-accion-climatica.${sigmaVm.suffix}`)}</div>
          <p className="text-xs text-ink-mute leading-relaxed mb-2">
            {tt("routes-accion-climatica.sigma_p_1")} {t.sigma.cv_change_pct != null && t.sigma.cv_change_pct < 0 ? tt("routes-accion-climatica.sigma_fell") : tt("routes-accion-climatica.sigma_rose")}{" "}
            <span className="font-mono text-ink">{t.sigma.cv_change_pct != null ? `${Math.abs(t.sigma.cv_change_pct)}%` : "—"}</span>{" "}
            {tt("routes-accion-climatica.sigma_p_2", { from: t.base_year, to: t.end_year })}
          </p>
          <ResponsiveContainer width="100%" height={120}>
            <LineChart data={t.sigma.series} margin={{ top: 4, right: 10, bottom: 0, left: -10 }}>
              <CartesianGrid strokeDasharray="2 4" stroke="var(--hairline)" />
              <XAxis dataKey="year" tick={{ fontSize: 9, fill: "var(--ink-3)" }} stroke="var(--hairline)" />
              <YAxis tick={{ fontSize: 9, fill: "var(--ink-3)" }} stroke="var(--hairline)" width={40} tickFormatter={(v: number) => v.toFixed(2)} />
              <Tooltip itemSorter={() => 0} contentStyle={{ background: "var(--bg-elev)", border: "1px solid var(--hairline)", fontSize: 11 }} formatter={(v) => [typeof v === "number" ? v.toFixed(3) : String(v ?? ""), "CV"]} />
              <Line type="monotone" dataKey="cv" stroke={sigmaVm.tone} strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* β-convergence */}
        <div className="panel-soft p-4">
          <div className="kicker text-ink-dim mb-1">{tt("routes-accion-climatica.beta_kicker")}</div>
          <div className="text-xl font-medium mb-1" style={{ color: betaVm.tone }}>{tt(`routes-accion-climatica.${betaVm.suffix}`)}</div>
          <p className="text-xs text-ink-mute leading-relaxed">
            {tt("routes-accion-climatica.beta_p_intro", { year: t.base_year })}{" "}
            <span className="font-mono text-ink">{t.beta.slope}</span> · r² <span className="font-mono text-ink">{t.beta.r2}</span> · n={t.beta.n}.{" "}
            {tt("routes-accion-climatica.beta_p_tail")}
          </p>
          <div className="mt-3 border-t border-line-soft pt-3">
            <div className="kicker text-ink-dim mb-2">{tt("routes-accion-climatica.movers_kicker", { from: t.base_year, to: t.end_year })}</div>
            <ul className="space-y-1">
              {topMovers.map((m) => (
                <li key={m.geography_iso} className="grid grid-cols-[1fr_70px_auto] items-center gap-x-2 text-xs">
                  <span className="text-ink truncate">{m.country_name}</span>
                  <MiniLineChart values={(t.series[m.geography_iso] ?? []).map((p) => ({ year: p.year, score: p.value }))}
                    width={70} height={20} color="var(--good)" ariaLabel={tt("routes-accion-climatica.traj_aria", { country: m.country_name })} />
                  <span className="font-mono tabular-nums text-right text-[var(--good)]">+{m.delta}</span>
                </li>
              ))}
              {laggards.map((m) => (
                <li key={m.geography_iso} className="grid grid-cols-[1fr_70px_auto] items-center gap-x-2 text-xs">
                  <span className="text-ink-mute truncate">{m.country_name}</span>
                  <MiniLineChart values={(t.series[m.geography_iso] ?? []).map((p) => ({ year: p.year, score: p.value }))}
                    width={70} height={20} color="#b3251f" ariaLabel={tt("routes-accion-climatica.traj_aria", { country: m.country_name })} />
                  <span className="font-mono tabular-nums text-right text-[#b3251f]">{m.delta}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
