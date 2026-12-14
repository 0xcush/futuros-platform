// Grounded inline data-visualizations for chat answers.
//
// The model emits a fenced ```futuros:viz { …json… } ``` block; ChatMarkdown
// parses it and renders one of these. The whole point is GROUNDED visuals:
// every bar / point / cell / stat carries a citation_id that resolves to the
// exact source record (a CitationChip), so a chart here is auditable in a way a
// general LLM's charts never are. Unknown/short on data → render nothing (the
// prose lead the prompt also requires carries the answer), never throw.

import { Component, useMemo, useState, type ReactNode } from "react";
import { CiteRef } from "@/components/citations/CiteRef";
import { useT, useLang } from "@/i18n/I18nProvider";
import type { Lang } from "@/i18n/I18nProvider";
import { ChatMap, isoForLabel, useAtlasShapes, type MapDatum } from "./ChatMap";
import { CHAT_STRINGS } from "./strings";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

/* ── spec shape (lenient; the model is LLM output) ────────────────────── */

interface Point {
  label?: string;
  value?: number;
  cite?: string;
  iso?: string;
}
interface SeriesPoint {
  x: number | string;
  y: number;
  cite?: string;
}
interface Series {
  label?: string;
  color?: string;
  points: SeriesPoint[];
}
interface MatrixRow {
  label: string;
  cells: Array<{ value?: number | string; cite?: string }>;
}
export interface VizSpec {
  /** `map` is the same payload as `bar` (labelled, cited country values) drawn
   *  geographically. The server may emit it explicitly; a `bar` whose labels all
   *  resolve to countries also offers the map as a second VIEW of one spec, so
   *  no answer has to choose the visual form for the reader. */
  kind: "bar" | "line" | "stat" | "matrix" | "contradiction" | "map";
  title?: string;
  unit?: string;
  good?: "up" | "down";
  note?: string;
  // bar
  points?: Point[];
  // line
  series?: Series[];
  // stat
  stats?: Array<{ label: string; value: number | string; unit?: string; delta?: number; cite?: string }>;
  // matrix
  cols?: string[];
  rows?: MatrixRow[];
  // contradiction
  claim_a?: { text: string; source?: string; cite?: string };
  claim_b?: { text: string; source?: string; cite?: string };
  resolution?: string;
}

/* ── spec sanitizing (valid JSON is not a valid spec) ─────────────────── */

// JSON.parse only guarantees JSON, not shape: the model can emit `"points": {…}`
// or a label that is itself an object, and either would throw in a child's
// render body (`.filter` on a non-array, an object as a React child) — outside
// any try/catch around JSX construction. Coerce every field to the shape the
// renderers assume, dropping what doesn't fit; the per-kind empty-guards then
// render nothing, and the prose lead carries the answer.

const VIZ_KINDS: ReadonlySet<string> = new Set(["bar", "line", "stat", "matrix", "contradiction", "map"]);

const asStr = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const asFinite = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const asObjArray = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null) : [];

// A series `color` is model-emitted text that we hand to the browser as a raw
// CSS value (a Line `stroke`, a legend swatch `background`) — and a share link
// lets a STRANGER choose it, since the whole spec round-trips through the URL.
// CSS values fetch: `url(https://tracker.example/x.png)` on a background is an
// external beacon that leaks the reader's IP, User-Agent and the futuros.xyz
// referer to a third party the moment a shared answer renders, with nothing on
// screen to show it happened. Escaping can't help (there is no escape that
// makes `url()` inert), so the value is ALLOWLISTED: a literal hex color, or a
// bare `var(--token)` reference to one of the app's own palette custom
// properties. The var form deliberately rejects a fallback argument
// (`var(--x, url(…))`) — that comma is exactly where a payload would hide.
// Anything else is dropped, and the series falls back to its slot in
// SERIES_COLORS, so a bogus color costs a color, never a leak.
const HEX_COLOR_RE = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const VAR_COLOR_RE = /^var\(--[a-z0-9-]{1,40}\)$/;

/** Allowlist a model/share-supplied series color, or undefined to use the default palette. */
export function safeSeriesColor(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const c = v.trim();
  return HEX_COLOR_RE.test(c) || VAR_COLOR_RE.test(c) ? c : undefined;
}

function sanitizeClaim(v: unknown): VizSpec["claim_a"] {
  if (typeof v !== "object" || v === null) return undefined;
  const o = v as Record<string, unknown>;
  const text = asStr(o.text);
  if (!text) return undefined;
  return { text, source: asStr(o.source), cite: asStr(o.cite) };
}

function sanitizeSeriesPoints(v: unknown): SeriesPoint[] {
  const out: SeriesPoint[] = [];
  for (const p of asObjArray(v)) {
    const x = typeof p.x === "string" ? p.x : asFinite(p.x);
    const y = asFinite(p.y);
    if (x === undefined || y === undefined) continue;
    out.push({ x, y, cite: asStr(p.cite) });
  }
  return out;
}

/** Coerce parsed LLM JSON into a render-safe VizSpec, or null if it isn't one.
 *  Only the fields the kind's renderer reads are populated. */
export function sanitizeVizSpec(raw: unknown): VizSpec | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.kind !== "string" || !VIZ_KINDS.has(o.kind)) return null;
  const spec: VizSpec = {
    kind: o.kind as VizSpec["kind"],
    title: asStr(o.title),
    unit: asStr(o.unit),
    good: o.good === "up" || o.good === "down" ? o.good : undefined,
    note: asStr(o.note),
  };
  switch (spec.kind) {
    case "map":
    case "bar":
      spec.points = asObjArray(o.points).map((p) => ({
        label: asStr(p.label),
        value: asFinite(p.value),
        cite: asStr(p.cite),
        iso: asStr(p.iso),
      }));
      break;
    case "line": {
      const series = asObjArray(o.series)
        .map((s) => ({ label: asStr(s.label), color: safeSeriesColor(s.color), points: sanitizeSeriesPoints(s.points) }))
        .filter((s) => s.points.length > 0);
      // LineViz also accepts a bare top-level `points` array of {x,y} as a
      // single anonymous series — keep that shape working post-sanitize.
      spec.series = series.length ? series : undefined;
      if (!series.length) {
        const fallback = sanitizeSeriesPoints(o.points);
        if (fallback.length) spec.series = [{ points: fallback }];
      }
      break;
    }
    case "stat": {
      const stats: NonNullable<VizSpec["stats"]> = [];
      for (const st of asObjArray(o.stats)) {
        const value = typeof st.value === "string" ? st.value : asFinite(st.value);
        if (value === undefined) continue;
        stats.push({ label: asStr(st.label) ?? "", value, unit: asStr(st.unit), delta: asFinite(st.delta), cite: asStr(st.cite) });
      }
      spec.stats = stats;
      break;
    }
    case "matrix":
      spec.cols = Array.isArray(o.cols) ? o.cols.filter((c): c is string => typeof c === "string") : [];
      spec.rows = asObjArray(o.rows).map((r) => ({
        label: asStr(r.label) ?? "",
        cells: asObjArray(r.cells).map((c) => ({
          value: typeof c.value === "string" ? c.value : asFinite(c.value),
          cite: asStr(c.cite),
        })),
      }));
      break;
    case "contradiction":
      spec.claim_a = sanitizeClaim(o.claim_a);
      spec.claim_b = sanitizeClaim(o.claim_b);
      spec.resolution = asStr(o.resolution);
      break;
  }
  return spec;
}

const SERIES_COLORS = ["var(--color-accent)", "var(--color-cite)", "var(--color-warn)", "var(--color-accent-2)", "var(--color-bad)"];

// ChatViz is mounted globally by the chat launcher, so these value labels show
// up on every route: format them in the reader's language, never a pinned one.
function fmt(v: number | string | undefined, lang: Lang): string {
  if (v == null) return "—";
  if (typeof v === "string") return v;
  const abs = Math.abs(v);
  if (abs >= 1000) return v.toLocaleString(lang, { maximumFractionDigits: 0 });
  if (abs >= 100) return v.toLocaleString(lang, { maximumFractionDigits: 1 });
  return v.toLocaleString(lang, { maximumFractionDigits: 2 });
}

/* ── card chrome ──────────────────────────────────────────────────────── */

function VizCard({ title, unit, children, note, action }: { title?: string; unit?: string; children: React.ReactNode; note?: string; action?: React.ReactNode }) {
  return (
    <figure className="chat-viz my-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-3)] px-3 pt-2.5 pb-3">
      {(title || unit || action) && (
        <figcaption className="mb-2 flex items-baseline justify-between gap-2">
          {/* Only render the subhead when there IS a title: .subhead::after
              always paints the accent underline bar, so an empty span would
              show an orphan bar next to the unit on title-less specs. */}
          {title ? <span className="subhead leading-tight">{title}</span> : <span />}
          <span className="flex shrink-0 items-baseline gap-2">
            {unit && <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">{unit}</span>}
            {action}
          </span>
        </figcaption>
      )}
      {children}
      {note && <p className="mt-2 text-[11px] leading-snug text-[var(--ink-3)]">{note}</p>}
    </figure>
  );
}

/** Small three-state sort control (original → desc → asc → original). */
type SortDir = "none" | "desc" | "asc";
function SortToggle({ dir, onCycle, title }: { dir: SortDir; onCycle: () => void; title?: string }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onCycle}
      title={title}
      className={`font-mono text-[11px] leading-none ${dir === "none" ? "text-[var(--ink-3)] hover:text-[var(--ink-2)]" : "text-[var(--color-accent)]"}`}
      aria-label={t("components-chat-ChatViz.sort_aria")}
    >
      {dir === "asc" ? "↑" : dir === "desc" ? "↓" : "⇅"}
    </button>
  );
}

/** Parse a cell/point value as a number when possible (for sorting). */
function asNum(v: number | string | undefined): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return null;
}

/* ── bar (ranking / comparison) + its map view ────────────────────────── */

/**
 * A ranking of countries is a ranking AND a map: the same cited points, two
 * readings. Rather than making the model choose, any bar spec whose labels
 * resolve to ISO3 gets a second view, and an explicit `kind:"map"` spec opens on
 * it. Clicking an entity in either view hands it back to the conversation
 * (`onAsk`), which is what turns a chart into a way to narrow the question
 * instead of a picture to look at.
 */
function BarViz({ spec, onAsk }: { spec: VizSpec; onAsk?: (q: string) => void }) {
  const t = useT();
  const { lang } = useLang();
  const s = CHAT_STRINGS[lang];
  const [sort, setSort] = useState<SortDir>("none");
  const shapes = useAtlasShapes();
  const base = (spec.points ?? []).filter((p) => typeof p.value === "number");

  // Geo-resolution is a property of the DATA, so compute it before any early
  // return can change hook order.
  const geo = useMemo<MapDatum[]>(() => {
    const out: MapDatum[] = [];
    const seen = new Set<string>();
    for (const p of base) {
      const iso = (p.iso && p.iso.trim().toUpperCase()) || isoForLabel(p.label);
      if (!iso || seen.has(iso)) continue;
      seen.add(iso);
      out.push({ iso, label: p.label ?? iso, value: p.value as number, cite: p.cite });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.points]);

  const mappable = geo.length >= 2 && !!shapes && geo.some((g) => !!(shapes.countries ?? {})[g.iso]);
  const [view, setView] = useState<"bars" | "map">(spec.kind === "map" ? "map" : "bars");
  // An explicit map spec whose labels never resolved still has to render its
  // numbers: fall back to bars rather than showing nothing.
  const showMap = view === "map" && mappable;

  if (!base.length) return null;

  const ask = onAsk
    ? (entity: string) => onAsk(s.vizAskAbout.replace("{entity}", entity).replace("{topic}", spec.title ?? "").trim().replace(/[:·]\s*$/, ""))
    : undefined;

  // Sort is a view over the data; identity by default so old turns are unchanged.
  const points =
    sort === "none" ? base : [...base].sort((a, b) => (sort === "desc" ? (b.value as number) - (a.value as number) : (a.value as number) - (b.value as number)));
  const max = Math.max(...points.map((p) => p.value as number), 0);
  const min = Math.min(...points.map((p) => p.value as number), 0);
  const span = max - min || 1;
  const best = spec.good === "down" ? min : max;

  const viewSwitch = mappable ? (
    <span className="inline-flex overflow-hidden rounded-full border border-[var(--hairline)]" role="group" aria-label={s.vizViewSwitch}>
      {(["bars", "map"] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          onClick={() => setView(v)}
          className={`px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.12em] ${
            view === v ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "text-[var(--ink-3)] hover:text-[var(--ink-2)]"
          }`}
        >
          {v === "bars" ? s.vizViewBars : s.vizViewMap}
        </button>
      ))}
    </span>
  ) : undefined;

  const sortToggle =
    !showMap && base.length > 2 ? (
      <SortToggle dir={sort} onCycle={() => setSort(sort === "none" ? "desc" : sort === "desc" ? "asc" : "none")} title={t("components-chat-ChatViz.sort_by_value")} />
    ) : null;

  return (
    <VizCard
      title={spec.title}
      unit={spec.unit}
      note={spec.note}
      action={
        viewSwitch || sortToggle ? (
          <span className="inline-flex items-center gap-2">
            {viewSwitch}
            {sortToggle}
          </span>
        ) : undefined
      }
    >
      {showMap ? (
        <ChatMap
          data={geo}
          lang={lang}
          good={spec.good}
          unit={spec.unit}
          format={(v) => fmt(v, lang)}
          onPick={ask ? (_iso, name) => ask(name) : undefined}
          scaleLabel={s.vizMapScale}
          hintLabel={s.vizClickToAsk}
          footer={
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {geo.length < base.length && (
                <span className="font-mono text-[10px] text-[var(--ink-3)]">
                  {s.vizMapCoverage.replace("{shown}", String(geo.length)).replace("{total}", String(base.length))}
                </span>
              )}
              {Array.from(new Set(geo.map((g) => g.cite).filter(Boolean) as string[])).slice(0, 1).map((c) => (
                <CiteRef key={c} id={c} ids={Array.from(new Set(geo.map((g) => g.cite).filter(Boolean) as string[]))}>
                  {s.vizMapScale}
                </CiteRef>
              ))}
            </span>
          }
        />
      ) : (
        <div className="flex flex-col gap-1.5">
          {points.map((p, i) => {
            const v = p.value as number;
            const pct = Math.max(2, Math.round(((v - Math.min(min, 0)) / span) * 100));
            const isBest = v === best;
            const label = p.label ?? "";
            return (
              <div key={i} className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-2">
                {ask && label ? (
                  <button
                    type="button"
                    onClick={() => ask(label)}
                    title={s.vizClickToAsk}
                    className="truncate text-left text-[12px] text-[var(--ink-2)] hover:text-[var(--accent)]"
                  >
                    {label}
                  </button>
                ) : (
                  <span className="truncate text-[12px] text-[var(--ink-2)]" title={label}>{label}</span>
                )}
                <span className="relative h-[18px] overflow-hidden rounded bg-[var(--paper-2)]">
                  <span
                    className="chat-viz-bar absolute inset-y-0 left-0 rounded"
                    style={{ width: `${pct}%`, background: isBest ? "var(--color-accent)" : "color-mix(in srgb, var(--color-cite) 55%, transparent)" }}
                  />
                </span>
                <span className="flex items-center gap-1 font-mono text-[12px] tabular-nums text-[var(--ink)]">
                  {p.cite ? (
                    <CiteRef id={p.cite} figure={{ value: fmt(v, lang) }}>{fmt(v, lang)}</CiteRef>
                  ) : (
                    fmt(v, lang)
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </VizCard>
  );
}

/* ── line (trend over time, 1+ series) ────────────────────────────────── */

function LineViz({ spec }: { spec: VizSpec }) {
  const t = useT();
  const [hidden, setHidden] = useState<Set<number>>(() => new Set());
  const series = spec.series?.length ? spec.series : spec.points ? [{ points: (spec.points as unknown as SeriesPoint[]) }] : [];
  const clean = series.filter((s) => s.points?.length);
  if (!clean.length) return null;
  const multi = clean.length > 1;
  const toggle = (si: number) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(si)) next.delete(si);
      // Don't allow hiding the last visible series (nothing to show).
      else if (next.size < clean.length - 1) next.add(si);
      return next;
    });
  // Merge points onto shared x rows for recharts.
  const xs = Array.from(new Set(clean.flatMap((s) => s.points.map((p) => p.x))));
  const rows = xs.map((x) => {
    const row: Record<string, number | string> = { x };
    clean.forEach((s, si) => {
      const pt = s.points.find((p) => p.x === x);
      if (pt) row[`s${si}`] = pt.y;
    });
    return row;
  });
  const cites = Array.from(new Set(clean.flatMap((s) => s.points.map((p) => p.cite).filter(Boolean) as string[])));
  return (
    <VizCard title={spec.title} unit={spec.unit} note={spec.note}>
      <div className="h-[160px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 4, right: 8, bottom: 0, left: -12 }}>
            <CartesianGrid strokeDasharray="2 4" stroke="var(--hairline)" vertical={false} />
            <XAxis dataKey="x" tick={{ fontSize: 10, fill: "var(--ink-3)" }} tickLine={false} axisLine={{ stroke: "var(--hairline)" }} />
            <YAxis tick={{ fontSize: 10, fill: "var(--ink-3)" }} tickLine={false} axisLine={false} width={36} />
            <Tooltip itemSorter={() => 0}
              contentStyle={{ background: "var(--bg-2)", border: "1px solid var(--hairline)", borderRadius: 8, fontSize: 12 }}
              labelStyle={{ color: "var(--ink-2)" }}
              itemStyle={{ color: "var(--ink)" }}
            />
            {clean.map((s, si) =>
              hidden.has(si) ? null : (
                <Line key={si} type="monotone" dataKey={`s${si}`} name={s.label ?? t("components-chat-ChatViz.series_default_name", { number: si + 1 })} stroke={safeSeriesColor(s.color) ?? SERIES_COLORS[si % SERIES_COLORS.length]} strokeWidth={2} dot={false} connectNulls />
              ),
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {(clean.some((s) => s.label) || cites.length > 0) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          {clean.map((s, si) => {
            const seriesCites = Array.from(new Set(s.points.map((p) => p.cite).filter(Boolean) as string[]));
            const label = s.label
              ? seriesCites.length
                ? <CiteRef id={seriesCites[0]} ids={seriesCites}>{s.label}</CiteRef>
                : s.label
              : null;
            return label ? (
              multi ? (
                <button
                  key={si}
                  type="button"
                  onClick={() => toggle(si)}
                  title={t("components-chat-ChatViz.toggle_series")}
                  className={`inline-flex items-center gap-1 text-[11px] transition-opacity ${hidden.has(si) ? "text-[var(--ink-3)] opacity-45 line-through" : "text-[var(--ink-2)]"}`}
                >
                  <span className="h-[2px] w-3 rounded" style={{ background: safeSeriesColor(s.color) ?? SERIES_COLORS[si % SERIES_COLORS.length] }} />
                  {label}
                </button>
              ) : (
                <span key={si} className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-2)]">
                  <span className="h-[2px] w-3 rounded" style={{ background: safeSeriesColor(s.color) ?? SERIES_COLORS[si % SERIES_COLORS.length] }} />
                  {label}
                </span>
              )
            ) : null;
          })}
        </div>
      )}
    </VizCard>
  );
}

/* ── stat cards ───────────────────────────────────────────────────────── */

function StatViz({ spec }: { spec: VizSpec }) {
  const { lang } = useLang();
  const stats = spec.stats ?? [];
  if (!stats.length) return null;
  const grid = (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {stats.map((st, i) => (
        <div key={i} className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-3)] px-3 py-2.5">
          <div className="flex items-baseline gap-1 font-mono text-[18px] leading-none tabular-nums text-[var(--ink)]">
            {st.cite ? (
              <CiteRef id={st.cite} figure={{ value: fmt(st.value, lang), unit: st.unit }}>
                {fmt(st.value, lang)}
              </CiteRef>
            ) : (
              fmt(st.value, lang)
            )}
            {st.unit && <span className="text-[11px] text-[var(--ink-3)]">{st.unit}</span>}
          </div>
          {typeof st.delta === "number" && (
            <div className={`mt-0.5 font-mono text-[10px] ${st.delta >= 0 ? "text-[var(--color-good)]" : "text-[var(--color-bad)]"}`}>
              {st.delta >= 0 ? "▲" : "▼"} {fmt(Math.abs(st.delta), lang)}%
            </div>
          )}
          <div className="mt-1 flex items-center gap-1 text-[11px] leading-tight text-[var(--ink-2)]">
            <span className="line-clamp-2">{st.label}</span>
          </div>
        </div>
      ))}
    </div>
  );
  // The model's title/unit/note carry the "what and as-of" context a decision-
  // maker needs; wrap in the same card chrome as bar/line/matrix when present.
  // A metadata-less stat row keeps its original bare-grid look.
  if (!spec.title && !spec.unit && !spec.note) return <div className="my-3">{grid}</div>;
  return (
    <VizCard title={spec.title} unit={spec.unit} note={spec.note}>
      {grid}
    </VizCard>
  );
}

/* ── matrix (countries × indicators comparison grid) ──────────────────── */

function MatrixViz({ spec, onAsk }: { spec: VizSpec; onAsk?: (q: string) => void }) {
  // Click an indicator row to RANK the entity columns by that row's values
  // (desc → asc → original). Columns + every row's cells reorder in tandem, so
  // each cell keeps its own citation. Identity order by default. Clicking a
  // COLUMN head asks the conversation about that entity.
  const t = useT();
  const { lang } = useLang();
  const s = CHAT_STRINGS[lang];
  const [sortRow, setSortRow] = useState<number | null>(null);
  const [dir, setDir] = useState<Exclude<SortDir, "none">>("desc");
  const cols = spec.cols ?? [];
  const rows = spec.rows ?? [];
  if (!cols.length || !rows.length) return null;

  let order = cols.map((_, i) => i);
  if (sortRow != null && rows[sortRow]) {
    const cells = rows[sortRow].cells ?? [];
    order = [...order].sort((a, b) => {
      const va = asNum(cells[a]?.value);
      const vb = asNum(cells[b]?.value);
      if (va == null && vb == null) return 0;
      if (va == null) return 1; // unknown values sink
      if (vb == null) return -1;
      return dir === "desc" ? vb - va : va - vb;
    });
  }
  const clickRow = (rk: number) => {
    if (sortRow !== rk) {
      setSortRow(rk);
      setDir("desc");
    } else if (dir === "desc") setDir("asc");
    else setSortRow(null); // third click clears
  };

  return (
    <VizCard title={spec.title} unit={spec.unit} note={spec.note}>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr>
              <th className="px-2 py-1 text-left" />
              {order.map((k) => (
                <th key={k} className="border-b border-[var(--hairline)] px-2 py-1 text-right font-mono text-[10px] uppercase tracking-wider text-[var(--ink-2)]">
                  {onAsk && cols[k] ? (
                    <button
                      type="button"
                      title={s.vizClickToAsk}
                      onClick={() =>
                        onAsk(
                          s.vizAskAbout
                            .replace("{entity}", cols[k])
                            .replace("{topic}", spec.title ?? "")
                            .trim()
                            .replace(/[:·]\s*$/, ""),
                        )
                      }
                      className="uppercase text-[var(--ink-2)] hover:text-[var(--accent)]"
                    >
                      {cols[k]}
                    </button>
                  ) : (
                    cols[k]
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, rk) => {
              const active = sortRow === rk;
              return (
                <tr key={rk}>
                  <td className="border-b border-[var(--hairline-2)] px-2 py-1.5">
                    <button
                      type="button"
                      onClick={() => clickRow(rk)}
                      title={t("components-chat-ChatViz.sort_cols_by_row")}
                      className={`inline-flex items-center gap-1 text-left ${active ? "text-[var(--color-accent)]" : "text-[var(--ink-2)] hover:text-[var(--ink)]"}`}
                    >
                      {r.label}
                      <span className="font-mono text-[10px] text-[var(--ink-3)]">{active ? (dir === "desc" ? "↓" : "↑") : "⇅"}</span>
                    </button>
                  </td>
                  {order.map((k) => {
                    const cell = r.cells?.[k];
                    return (
                      <td key={k} className="border-b border-[var(--hairline-2)] px-2 py-1.5 text-right">
                        <span className="inline-flex items-center justify-end gap-1 font-mono tabular-nums text-[var(--ink)]">
                          {cell?.cite ? (
                            <CiteRef id={cell.cite} figure={{ value: fmt(cell?.value, lang) }}>
                              {fmt(cell?.value, lang)}
                            </CiteRef>
                          ) : (
                            fmt(cell?.value, lang)
                          )}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </VizCard>
  );
}

/* ── contradiction (the signature "sources disagree" callout) ─────────── */

function ContradictionViz({ spec }: { spec: VizSpec }) {
  const t = useT();
  const a = spec.claim_a;
  const b = spec.claim_b;
  if (!a || !b) return null;
  return (
    <div className="my-3 rounded-xl border border-[color-mix(in_srgb,var(--color-warn)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-warn)_8%,transparent)] px-3 py-2.5">
      <div className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-warn)]">
        <span aria-hidden>⚠</span> {spec.title ?? t("components-chat-ChatViz.contradiction_title")}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
        {[a, b].map((claim, i) => (
          <div key={i} className="flex-1 rounded-lg border border-[var(--hairline)] bg-[var(--bg-2)] px-2.5 py-2">
            <p className="text-[12.5px] leading-snug text-[var(--ink)]">
              {claim.cite ? <CiteRef id={claim.cite}>{claim.text}</CiteRef> : claim.text}
            </p>
            <div className="mt-1 flex items-center gap-1.5">
              {claim.source && <span className="font-mono text-[10px] text-[var(--ink-3)]">{claim.source}</span>}
            </div>
          </div>
        ))}
      </div>
      {spec.resolution && <p className="mt-2 text-[11.5px] leading-snug text-[var(--ink-2)]"><span className="text-[var(--ink-3)]">{t("components-chat-ChatViz.resolution_label")}</span>{spec.resolution}</p>}
    </div>
  );
}

/* ── dispatcher ───────────────────────────────────────────────────────── */

function VizFallbackNotice() {
  const { lang } = useLang();
  return (
    <p className="my-2 flex items-center gap-1.5 text-[10.5px] text-[var(--ink-3)]">
      <span aria-hidden>⚠</span>
      <span>{CHAT_STRINGS[lang].vizError}</span>
    </p>
  );
}

/** Render-phase error boundary around one chart. A try/catch in the dispatcher
 *  cannot help: JSX construction never throws — the component bodies run later,
 *  inside React's render phase, and an uncaught throw there unmounts the whole
 *  React root (a white screen that destroys the visible conversation). This is
 *  the class-component boundary React requires; sanitizeVizSpec makes tripping
 *  it rare, the boundary makes tripping it harmless. */
export class VizErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) return <VizFallbackNotice />;
    return this.props.children;
  }
}

function ChatVizInner({ spec, onAsk }: { spec: VizSpec; onAsk?: (q: string) => void }) {
  switch (spec.kind) {
    case "map":
    case "bar":
      return <BarViz spec={spec} onAsk={onAsk} />;
    case "line":
      return <LineViz spec={spec} />;
    case "stat":
      return <StatViz spec={spec} />;
    case "matrix":
      return <MatrixViz spec={spec} onAsk={onAsk} />;
    case "contradiction":
      return <ContradictionViz spec={spec} />;
    default:
      return null;
  }
}

/**
 * @param onAsk feeds an interaction back into the conversation as the next
 *   question. Absent while the turn is streaming, so a chart is inert
 *   until the answer it belongs to is complete.
 */
export function ChatViz({ spec, onAsk }: { spec: VizSpec; onAsk?: (q: string) => void }) {
  return (
    <VizErrorBoundary>
      <ChatVizInner spec={spec} onAsk={onAsk} />
    </VizErrorBoundary>
  );
}
