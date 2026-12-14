// Sala de Situación — the pure assembly core. Given already-fetched baked JSON,
// each selector lifts the single TOP item from one analytical layer into a
// cited SalaCard, and rankCards orders them by a deterministic salience score.
// No fetching, no React, no LLM, no wall-clock (now is injected) → the whole
// safety net is unit-testable.
//
// CITATION INTEGRITY (the load-bearing contract): a figure carries `cite` ONLY
// when the underlying datapoint has a real citation_id. Derived indices
// (instability score, composite) and open/uncrawled signals (elections,
// Wikipedia attention) carry `cite: undefined` + a `badge`, so the renderer
// shows them plainly and NEVER fakes a citation marker.

import type { Lang } from "@/i18n/I18nProvider";
import { countryName, pickSuffixed } from "@/lib/localize-geo";

export type SalaKind = "instability" | "mover" | "anomaly" | "contradiction" | "forecast" | "election" | "attention";

/** Fixed priority for deterministic tie-breaking at equal salience. */
export const KIND_ORDER: SalaKind[] = ["instability", "mover", "anomaly", "contradiction", "forecast", "election", "attention"];

export interface SalaFigure {
  /** Pre-formatted display string. */
  text: string;
  value?: number;
  unit?: string;
  year?: number;
  /** Real citation_id, or undefined for a derived/uncited figure. */
  cite?: string;
}

export interface SalaCard {
  kind: SalaKind;
  salience: number;
  /** Headline figure. */
  primary: SalaFigure;
  /** Localized "why it matters" line. */
  why: string;
  /** Optional supporting figure (instability driver, contradiction's 2nd claim). */
  extra?: SalaFigure;
  /** Uncited/derived framing so the renderer never wraps it in a fake citation. */
  badge?: "index" | "open-signal" | "scheduled";
  deepLinkTo: string;
  deepLinkSearch?: Record<string, string>;
  /** Scoped question for the optional "profundizar en el chat" action. */
  chatPrompt: string;
}

/* ── number formatting ────────────────────────────────────────────────── */

// This module has no React context, so the reader's language is threaded in
// from each selector (which already receives it) rather than pinned.
function fmt(v: number | null | undefined, lang: Lang): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a >= 10000) return Math.round(v).toLocaleString(lang);
  if (a >= 100) return v.toLocaleString(lang, { maximumFractionDigits: 1 });
  return v.toLocaleString(lang, { maximumFractionDigits: 2 });
}
const sigma = (sd: number) => `${sd > 0 ? "+" : ""}${sd.toFixed(1)}σ`;

/* ── layer input shapes (the slices we read) ──────────────────────────── */

export interface InstabilityEntry { iso3: string; name_es: string; score: number; confidence?: string; top_driver_es?: string; rank?: number }
export interface InstabilityFile {
  score: number;
  components?: Array<{ score: number; label_es?: string; indicators?: Array<{ id: string; label_es?: string; value?: number; unit?: string; pressure?: number; year?: number; citation_id?: string }> }>;
}
// `label`/`unit` on Mover/Outlier are display strings: the caller keys on the
// metric `id` to overlay the registry's EN/PT text before assembly (this module
// can't use hooks).
export interface Mover { iso: string; id?: string; label: string; unit?: string; citation_id?: string; to?: number; to_year?: number; from_year?: number; delta_sd?: number; improving?: boolean }
export interface Outlier { iso: string; id?: string; label: string; unit?: string; citation_id?: string; value?: number; year?: number; z?: number; good?: boolean }
export interface Contradiction { geography_iso: string; parameter?: string; claim_a: { text: string; source?: string; cite_id?: string }; claim_b: { text: string; source?: string; cite_id?: string }; delta?: string; why_it_matters_es?: string; why_it_matters_en?: string; why_it_matters_pt?: string; resolution_status?: string; detected_at?: string }
export interface Forecast { geography_iso: string; prediction_es?: string; prediction_en?: string; prediction_pt?: string; resolves_at?: string; confidence?: number; citations?: string[] }
export interface ElectionEntry { iso3: string; title: string; date: string; level?: string; status?: string; official_url?: string }
export interface AttentionFigure { persona_id?: string; name: string; role?: string; views?: number; trend?: string; velocity?: number }

const L = (lang: Lang, es: string, en: string, pt: string) => (lang === "en" ? en : lang === "pt" ? pt : es);

/* ── selectors (each returns the layer's top card, or null) ───────────── */

export function pickInstability(entries: InstabilityEntry[], file: InstabilityFile | null, iso: string | null, lang: Lang): SalaCard | null {
  const entry = iso ? entries.find((e) => e.iso3 === iso) : entries[0];
  if (!entry || typeof entry.score !== "number") return null;
  // Cited driver: the top-scoring component's highest-pressure indicator.
  let extra: SalaFigure | undefined;
  const comp = (file?.components ?? []).slice().sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
  const ind = (comp?.indicators ?? []).slice().sort((a, b) => (b.pressure ?? 0) - (a.pressure ?? 0))[0];
  if (ind?.citation_id && typeof ind.value === "number") {
    extra = { text: `${ind.label_es}: ${fmt(ind.value, lang)}${ind.unit ? ` ${ind.unit}` : ""}`, value: ind.value, unit: ind.unit, year: ind.year, cite: ind.citation_id };
  }
  const driver = entry.top_driver_es ?? comp?.label_es ?? "";
  const name = countryName(entry.iso3, lang) || entry.name_es;
  return {
    kind: "instability",
    salience: entry.score / 100,
    primary: { text: `${entry.score}`, unit: "/100" },
    badge: "index",
    why: L(
      lang,
      `Presión de inestabilidad${entry.rank ? ` · N.º ${entry.rank} de la región` : ""}${driver ? ` · principal factor: ${driver}` : ""}.`,
      `Instability pressure${entry.rank ? ` · #${entry.rank} in the region` : ""}${driver ? ` · top driver: ${driver}` : ""}.`,
      `Pressão de instabilidade${entry.rank ? ` · N.º ${entry.rank} da região` : ""}${driver ? ` · principal fator: ${driver}` : ""}.`,
    ),
    extra,
    deepLinkTo: "/inestabilidad",
    chatPrompt: L(lang, `¿Qué explica la presión de inestabilidad de ${name}?`, `What explains ${name}'s instability pressure?`, `O que explica a pressão de instabilidade de ${name}?`),
  };
}

export function pickMover(movers: Mover[], iso: string | null, lang: Lang): SalaCard | null {
  const pool = iso ? movers.filter((m) => m.iso === iso) : movers;
  const m = pool.reduce<Mover | null>((best, x) => (best == null || Math.abs(x.delta_sd ?? 0) > Math.abs(best.delta_sd ?? 0) ? x : best), null);
  if (!m || m.delta_sd == null) return null;
  const dir = m.improving ? L(lang, "mejora", "improvement", "melhora") : L(lang, "deterioro", "deterioration", "deterioração");
  return {
    kind: "mover",
    salience: Math.min(1, Math.abs(m.delta_sd) / 6),
    primary: { text: `${fmt(m.to, lang)}${m.unit ? ` ${m.unit}` : ""}`, value: m.to, unit: m.unit, year: m.to_year, cite: m.citation_id },
    why: L(
      lang,
      `Mayor movimiento interanual: ${m.label} (${dir} ${sigma(m.delta_sd)}, ${m.from_year}→${m.to_year}).`,
      `Biggest year-on-year move: ${m.label} (${dir} ${sigma(m.delta_sd)}, ${m.from_year}→${m.to_year}).`,
      `Maior movimento interanual: ${m.label} (${dir} ${sigma(m.delta_sd)}, ${m.from_year}→${m.to_year}).`,
    ),
    deepLinkTo: "/movimientos",
    chatPrompt: L(lang, `¿Por qué cambió tanto ${m.label}?`, `Why did ${m.label} change so much?`, `Por que ${m.label} mudou tanto?`),
  };
}

export function pickAnomaly(outliers: Outlier[], iso: string | null, lang: Lang): SalaCard | null {
  const pool = iso ? outliers.filter((o) => o.iso === iso) : outliers;
  const o = pool.reduce<Outlier | null>((best, x) => (best == null || Math.abs(x.z ?? 0) > Math.abs(best.z ?? 0) ? x : best), null);
  if (!o || o.z == null) return null;
  return {
    kind: "anomaly",
    salience: Math.min(1, Math.abs(o.z) / 5),
    primary: { text: `${fmt(o.value, lang)}${o.unit ? ` ${o.unit}` : ""}`, value: o.value, unit: o.unit, year: o.year, cite: o.citation_id },
    why: L(
      lang,
      `Mayor anomalía regional: ${o.label} está a ${o.z.toFixed(1)}σ de la media (${o.year}).`,
      `Biggest regional anomaly: ${o.label} is ${o.z.toFixed(1)}σ from the mean (${o.year}).`,
      `Maior anomalia regional: ${o.label} está a ${o.z.toFixed(1)}σ da média (${o.year}).`,
    ),
    deepLinkTo: "/movimientos",
    chatPrompt: L(lang, `¿Es real o un problema de datos el valor atípico de ${o.label}?`, `Is ${o.label}'s outlier real or a data issue?`, `O valor atípico de ${o.label} é real ou um problema de dados?`),
  };
}

export function pickContradiction(contras: Contradiction[], iso: string | null, lang: Lang): SalaCard | null {
  const pool = (iso ? contras.filter((c) => c.geography_iso === iso) : contras).slice();
  if (!pool.length) return null;
  // open first, then most recently detected
  pool.sort((a, b) => {
    const ao = a.resolution_status === "open" ? 0 : 1;
    const bo = b.resolution_status === "open" ? 0 : 1;
    if (ao !== bo) return ao - bo;
    return (b.detected_at ?? "").localeCompare(a.detected_at ?? "");
  });
  const c = pool[0];
  return {
    kind: "contradiction",
    salience: c.resolution_status === "open" ? 0.8 : 0.5,
    primary: { text: c.claim_a.text, cite: c.claim_a.cite_id },
    extra: { text: c.claim_b.text, cite: c.claim_b.cite_id },
    why: c.why_it_matters_es || c.why_it_matters_en
      ? (pickSuffixed(c, "why_it_matters", lang) || c.why_it_matters_en || "")
      : L(lang, `Las fuentes discrepan (${c.delta ?? ""}).`, `Sources disagree (${c.delta ?? ""}).`, `As fontes discordam (${c.delta ?? ""}).`),
    deepLinkTo: "/atlas",
    deepLinkSearch: iso ? { country: iso } : undefined,
    chatPrompt: L(lang, `¿Cómo se reconcilian las cifras en conflicto de ${c.parameter ?? "este tema"}?`, `How do the conflicting figures on ${c.parameter ?? "this topic"} reconcile?`, `Como se reconciliam os números em conflito de ${c.parameter ?? "este tema"}?`),
  };
}

export function pickForecast(forecasts: Forecast[], iso: string | null, lang: Lang, nowIso: string): SalaCard | null {
  const pool = (iso ? forecasts.filter((f) => f.geography_iso === iso) : forecasts).filter((f) => (f.resolves_at ?? "") > nowIso);
  if (!pool.length) return null;
  pool.sort((a, b) => (a.resolves_at ?? "").localeCompare(b.resolves_at ?? ""));
  const f = pool[0];
  const days = Math.max(0, Math.round((Date.parse(f.resolves_at ?? nowIso) - Date.parse(nowIso)) / 86_400_000));
  const conf = typeof f.confidence === "number" ? f.confidence : 0.5;
  const pred = pickSuffixed(f, "prediction", lang) || f.prediction_en || "";
  return {
    kind: "forecast",
    salience: Math.max(0, 1 - days / 90) * conf,
    // A forecast is a projection, not an observed datapoint: no Traced headline.
    primary: { text: pred },
    badge: "index",
    why: L(
      lang,
      `Previsión falsable · se resuelve en ~${days} días · confianza ${(conf * 100).toFixed(0)}%.`,
      `Falsifiable forecast · resolves in ~${days} days · confidence ${(conf * 100).toFixed(0)}%.`,
      `Previsão falseável · resolve em ~${days} dias · confiança ${(conf * 100).toFixed(0)}%.`,
    ),
    deepLinkTo: "/foresight",
    chatPrompt: L(lang, `¿En qué se basa esta previsión?`, `What is this forecast based on?`, `Em que se baseia esta previsão?`),
  };
}

export function pickElection(entries: ElectionEntry[], iso: string | null, lang: Lang, nowIso: string): SalaCard | null {
  const day = nowIso.slice(0, 10);
  const pool = entries.filter((e) => (iso ? e.iso3 === iso : true) && e.status !== "completed" && e.date >= day);
  if (!pool.length) return null;
  pool.sort((a, b) => a.date.localeCompare(b.date));
  const e = pool[0];
  const days = Math.max(0, Math.round((Date.parse(e.date) - Date.parse(day)) / 86_400_000));
  return {
    kind: "election",
    salience: Math.max(0, 1 - days / 365),
    primary: { text: `${e.date} · ${e.title}` },
    badge: "scheduled",
    why: L(lang, `Próximo evento electoral · en ~${days} días.`, `Next electoral event · in ~${days} days.`, `Próximo evento eleitoral · em ~${days} dias.`),
    deepLinkTo: "/calendario",
    chatPrompt: L(lang, `¿Qué está en juego en ${e.title}?`, `What is at stake in ${e.title}?`, `O que está em jogo em ${e.title}?`),
  };
}

export function pickAttention(file: { figures?: AttentionFigure[] } | null, lang: Lang): SalaCard | null {
  const figs = (file?.figures ?? []).filter((f) => typeof f.velocity === "number");
  const f = figs.reduce<AttentionFigure | null>((best, x) => (best == null || (x.velocity ?? 0) > (best.velocity ?? 0) ? x : best), null);
  if (!f || (f.velocity ?? 0) <= 0) return null; // only surface genuinely rising attention
  return {
    kind: "attention",
    salience: Math.min(1, (f.velocity ?? 0) / 2) * 0.6, // un-cited penalty: never tops a cited card at equal magnitude
    primary: { text: `${f.name}${f.role ? ` · ${f.role}` : ""}` },
    badge: "open-signal",
    why: L(
      lang,
      `Atención pública en ascenso (+${((f.velocity ?? 0) * 100).toFixed(0)}% de velocidad, ${fmt(f.views, lang)} vistas/sem).`,
      `Rising public attention (+${((f.velocity ?? 0) * 100).toFixed(0)}% velocity, ${fmt(f.views, lang)} views/wk).`,
      `Atenção pública em ascensão (+${((f.velocity ?? 0) * 100).toFixed(0)}% de velocidade, ${fmt(f.views, lang)} visitas/sem).`,
    ),
    deepLinkTo: "/pulso",
    chatPrompt: L(lang, `¿Por qué sube la atención sobre ${f.name}?`, `Why is attention on ${f.name} rising?`, `Por que a atenção sobre ${f.name} está subindo?`),
  };
}

/* ── ranker + orchestrator ────────────────────────────────────────────── */

/** Sort by salience desc; ties broken by fixed layer priority for determinism. */
export function rankCards(cards: Array<SalaCard | null>): SalaCard[] {
  return cards
    .filter((c): c is SalaCard => c != null)
    .sort((a, b) => (b.salience - a.salience) || (KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)));
}

export interface SalaInputs {
  instabilityEntries: InstabilityEntry[];
  instabilityFile: InstabilityFile | null;
  movers: Mover[];
  outliers: Outlier[];
  contradictions: Contradiction[];
  forecasts: Forecast[];
  elections: ElectionEntry[];
  attentionFile: { figures?: AttentionFigure[] } | null;
}

/** Assemble the ranked situation board for a country (iso) or the region (iso=null). */
export function assembleSala(input: SalaInputs, iso: string | null, lang: Lang, nowIso: string): SalaCard[] {
  return rankCards([
    pickInstability(input.instabilityEntries, input.instabilityFile, iso, lang),
    pickMover(input.movers, iso, lang),
    pickAnomaly(input.outliers, iso, lang),
    pickContradiction(input.contradictions, iso, lang),
    pickForecast(input.forecasts, iso, lang, nowIso),
    pickElection(input.elections, iso, lang, nowIso),
    pickAttention(input.attentionFile, lang),
  ]);
}
