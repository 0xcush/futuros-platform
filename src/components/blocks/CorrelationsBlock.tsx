import { useEffect, useMemo, useState } from "react";
import { Block } from "./Block";
import type { ParameterPayload } from "../../types/parameter";
import { useT, useLang, type Lang } from "../../i18n/I18nProvider";
import { Traced } from "../Traced";
import { paramAbbrev, paramName } from "../../lib/localize-geo";
import {
  loadTrendsBundle,
  latestPoint,
  TREND_ISO_ROSTER,
  TREND_PARAM_SLUGS,
  type TrendBundle,
} from "../../lib/trends-bundle";
import {
  correlationMatrix,
  laggedCorrelation,
  correlationColor,
  describeCorrelation,
  type TopPair,
} from "../../lib/correlations";

// The ejes, the roster and the loader all come from the shared bundle module:
// this block used to carry its own copy of all three, plus twenty i18n label
// keys that had already drifted from the canonical names.
const PARAM_SLUGS = TREND_PARAM_SLUGS;
const ISO_ROSTER = TREND_ISO_ROSTER;

type View = "strip" | "detail" | "lagged";

/** One partner eje's relationship to the focus eje. */
interface FocusCell {
  j: number;          // index in PARAM_SLUGS
  slug: string;
  r: number;
  n: number;
}

export function CorrelationsBlock({ payload }: { payload: ParameterPayload }) {
  const t = useT();
  const { lang } = useLang();

  // Scope everything to the eje of the page we're on.
  const focus = payload.parameter;
  const focusIdx = Math.max(0, PARAM_SLUGS.indexOf(focus));
  const focusShort = paramAbbrev(focus, lang);

  const [view, setView] = useState<View>("strip");
  const [method, setMethod] = useState<"pearson" | "spearman">("pearson");
  const [bundle, setBundle] = useState<TrendBundle | null>(null);
  const [lag, setLag] = useState(5);

  useEffect(() => {
    let cancelled = false;
    loadTrendsBundle().then((b) => { if (!cancelled) setBundle(b); });
    return () => { cancelled = true; };
  }, []);

  const crossSectional = useMemo(() => {
    if (!bundle) return null;
    const values: Record<string, (number | null)[]> = {};
    for (const p of PARAM_SLUGS) {
      values[p] = ISO_ROSTER.map((iso) => latestPoint(bundle[p]?.[iso])?.value ?? null);
    }
    return values;
  }, [bundle]);

  const matrix = useMemo(() => {
    if (!crossSectional) return null;
    return correlationMatrix(crossSectional, PARAM_SLUGS, method);
  }, [crossSectional, method]);

  // The focus row, in canonical order, excluding the diagonal (self = 1.00).
  // This is what the strip renders.
  const cells = useMemo<FocusCell[]>(() => {
    if (!matrix) return [];
    const out: FocusCell[] = [];
    for (let j = 0; j < PARAM_SLUGS.length; j++) {
      if (j === focusIdx) continue;
      out.push({ j, slug: PARAM_SLUGS[j], r: matrix.matrix[focusIdx][j], n: matrix.n[focusIdx][j] });
    }
    return out;
  }, [matrix, focusIdx]);

  // Same pairs, oriented focus→partner and sorted strongest-first. Powers the
  // detail cards (prose reads "Países con mayor <focus> …") and the insights.
  const focusPairs = useMemo<TopPair[]>(() => {
    const out: TopPair[] = [];
    for (const c of cells) {
      if (!Number.isFinite(c.r)) continue;
      out.push({ i: focusIdx, j: c.j, paramA: focus, paramB: c.slug, r: c.r, n: c.n });
    }
    out.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
    return out;
  }, [cells, focusIdx, focus]);

  // Time-lagged: focus in year N → each other eje in year N+lag.
  const focusLagged = useMemo<(TopPair & { lag: number })[]>(() => {
    if (!bundle) return [];
    const yearMaps: Record<string, Record<string, Record<number, number>>> = {};
    for (const p of PARAM_SLUGS) {
      yearMaps[p] = {};
      for (const iso of ISO_ROSTER) {
        const f = bundle[p]?.[iso];
        if (!f) continue;
        const m: Record<number, number> = {};
        for (const pt of f.series) m[pt.year] = pt.value;
        yearMaps[p][iso] = m;
      }
    }
    const pairs: (TopPair & { lag: number })[] = [];
    for (let j = 0; j < PARAM_SLUGS.length; j++) {
      if (j === focusIdx) continue;
      const { r, n } = laggedCorrelation(yearMaps, focus, PARAM_SLUGS[j], ISO_ROSTER, lag);
      if (!Number.isFinite(r) || n < 25) continue;
      pairs.push({ i: focusIdx, j, paramA: focus, paramB: PARAM_SLUGS[j], r, n, lag });
    }
    pairs.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
    return pairs;
  }, [bundle, lag, focusIdx, focus]);

  const subtitle =
    view === "strip"
      ? `${focusShort} · ${method === "pearson" ? "Pearson" : "Spearman"} · ${t("block.correlations.with_other")}`
      : view === "detail"
        ? t("components-blocks-CorrelationsBlock.subtitle_detail", { focus: focusShort })
        : t("components-blocks-CorrelationsBlock.subtitle_lagged", { focus: focusShort, lag });

  return (
    <Block
      title={t("block.correlations.title")}
      subtitle={subtitle}
      right={
        <div className="flex items-center gap-3 text-xs font-mono flex-wrap justify-end">
          <Segmented
            value={view}
            onChange={(v) => setView(v as View)}
            options={[
              { value: "strip", label: t("components-blocks-CorrelationsBlock.view_links") },
              { value: "detail", label: t("components-blocks-CorrelationsBlock.view_detail") },
              { value: "lagged", label: t("components-blocks-CorrelationsBlock.view_time") },
            ]}
          />
          {view !== "lagged" && (
            <Segmented
              value={method}
              onChange={(m) => setMethod(m as "pearson" | "spearman")}
              options={[
                { value: "pearson", label: "pearson" },
                { value: "spearman", label: "spearman" },
              ]}
            />
          )}
          {view === "lagged" && (
            <Segmented
              value={String(lag)}
              onChange={(L) => setLag(Number(L))}
              options={[1, 3, 5, 10].map((L) => ({ value: String(L), label: `${L}y` }))}
            />
          )}
        </div>
      }
    >
      {view === "strip" && (
        <FocusStripView
          cells={cells}
          focusPairs={focusPairs}
          focusIdx={focusIdx}
          focus={focus}
          loading={!bundle}
          lang={lang}
        />
      )}
      {view === "detail" && (
        <TopPairsView pairs={focusPairs} loading={!bundle} lang={lang} />
      )}
      {view === "lagged" && (
        <TopPairsView pairs={focusLagged} loading={!bundle} lang={lang} laggedLabel />
      )}
    </Block>
  );
}

function Segmented({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="inline-flex rounded-md border border-line bg-bg-soft p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`px-2.5 py-1 rounded transition-colors ${
            value === o.value
              ? "bg-accent-soft text-accent"
              : "text-ink-mute hover:text-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Single-row heatmap strip: the focus eje vs each of the other 9.
 * Hover a cell to inspect, click to pin. Insight cards on the side pick out
 * the strongest ally, strongest tension, and best-covered partner.
 */
function FocusStripView({
  cells,
  focusPairs,
  focusIdx,
  focus,
  loading,
  lang,
}: {
  cells: FocusCell[];
  focusPairs: TopPair[];
  focusIdx: number;
  focus: string;
  loading: boolean;
  lang: Lang;
}) {
  const t = useT();
  const [hovered, setHovered] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const selected = pinned ?? hovered;

  const highlights = useMemo(() => {
    let pos: { i: number; j: number; r: number } | null = null;
    let neg: { i: number; j: number; r: number } | null = null;
    let cov: { i: number; j: number; n: number } | null = null;
    for (const p of focusPairs) {
      if (!pos || p.r > pos.r) pos = { i: p.i, j: p.j, r: p.r };
      if (!neg || p.r < neg.r) neg = { i: p.i, j: p.j, r: p.r };
      if (!cov || p.n > cov.n) cov = { i: p.i, j: p.j, n: p.n };
    }
    return { pos, neg, cov };
  }, [focusPairs]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
          {Array.from({ length: 9 }).map((_, i) => (
            <div key={i} className="skeleton aspect-square" />
          ))}
        </div>
        <div className="skeleton h-20" />
      </div>
    );
  }

  if (!cells.length) {
    return (
      <div className="panel-soft p-6 text-xs text-ink-mute text-center">
        {t("components-blocks-CorrelationsBlock.empty_no_dimensions")}
      </div>
    );
  }

  const sel = selected != null ? cells.find((c) => c.j === selected) ?? null : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-col xl:flex-row xl:items-start gap-3">
        <div className="flex-1 min-w-0 space-y-3">
          <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
            {cells.map((c) => {
              const isSel = selected === c.j;
              const finite = Number.isFinite(c.r);
              const textColor = finite && Math.abs(c.r) > 0.55 ? "var(--accent-contrast, #ffffff)" : "var(--color-ink)";
              return (
                <button
                  key={c.j}
                  onMouseEnter={() => setHovered(c.j)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(c.j)}
                  onBlur={() => setHovered(null)}
                  onClick={() => setPinned((p) => (p === c.j ? null : c.j))}
                  className="group flex flex-col items-center gap-1.5 outline-none"
                  title={paramName(c.slug, lang)}
                >
                  <div
                    className="w-full aspect-square rounded-md flex items-center justify-center font-mono text-sm transition-all"
                    style={{
                      background: correlationColor(c.r),
                      color: textColor,
                      boxShadow: isSel ? "0 0 0 2px var(--color-accent)" : undefined,
                      opacity: selected != null && !isSel ? 0.6 : 1,
                      fontWeight: isSel ? 700 : 400,
                    }}
                  >
                    {finite ? c.r.toFixed(2) : "—"}
                  </div>
                  <span
                    className="text-[11px] leading-tight text-center transition-colors"
                    style={{
                      color: isSel ? "var(--color-accent)" : "var(--color-ink-mute)",
                      fontWeight: isSel ? 600 : 400,
                    }}
                  >
                    {paramAbbrev(c.slug, lang)}
                  </span>
                </button>
              );
            })}
          </div>

          <SelectedDetail sel={sel} focus={focus} focusIdx={focusIdx} lang={lang} />
        </div>

        <div className="xl:w-64 xl:shrink-0">
          <InsightStrip
            highlights={highlights}
            onPick={(_i, j) => setPinned(j)}
            active={pinned != null ? { i: focusIdx, j: pinned } : null}
          />
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-[11px] font-mono text-ink-dim">
        <Legend />
        <div className="flex items-center gap-4">
          {pinned != null && (
            <button
              onClick={() => setPinned(null)}
              className="px-2 py-1 rounded border border-line hover:border-accent/40 hover:text-ink transition-colors"
            >
              {t("components-blocks-CorrelationsBlock.clear_selection")}
            </button>
          )}
          <span>
            {t("components-blocks-CorrelationsBlock.hint_click_hover")}
          </span>
        </div>
      </div>
    </div>
  );
}

function SelectedDetail({
  sel,
  focus,
  focusIdx,
  lang,
}: {
  sel: FocusCell | null;
  focus: string;
  focusIdx: number;
  lang: Lang;
}) {
  const t = useT();
  if (!sel) {
    return (
      <div className="panel-soft p-3 text-xs text-ink-dim">
        {t("components-blocks-CorrelationsBlock.selected_hint")}
      </div>
    );
  }
  const labelsLong: Record<string, string> = {};
  for (const s of PARAM_SLUGS) labelsLong[s] = paramName(s, lang);
  const pair: TopPair = { i: focusIdx, j: sel.j, paramA: focus, paramB: sel.slug, r: sel.r, n: sel.n };
  const finite = Number.isFinite(sel.r);
  return (
    <div className="panel-soft p-3 text-xs">
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <div className="font-mono uppercase tracking-wider text-[10px] text-ink-dim">
          {paramName(focus, lang)} × {paramName(sel.slug, lang)}
        </div>
        <div className="font-mono text-base whitespace-nowrap" style={{ color: correlationColor(sel.r) }}>
          {finite ? `r = ${sel.r.toFixed(2)}` : "—"}
        </div>
      </div>
      {finite && (
        <p className="text-ink-mute leading-snug">
          {describeCorrelation(pair, labelsLong, lang)}
        </p>
      )}
      <div className="flex items-center justify-between text-[10px] text-ink-dim font-mono uppercase tracking-wider pt-2 mt-2 border-t border-line/60">
        <Traced
          cite={`corr-${focus}-${sel.slug}`}
          display={`n = ${sel.n}`}
          label={t("components-blocks-CorrelationsBlock.trace_label_cross_country")}
        />
      </div>
    </div>
  );
}

function InsightStrip({
  highlights,
  onPick,
  active,
}: {
  highlights: {
    pos: { i: number; j: number; r: number } | null;
    neg: { i: number; j: number; r: number } | null;
    cov: { i: number; j: number; n: number } | null;
  } | null;
  onPick: (i: number, j: number) => void;
  active: { i: number; j: number } | null;
}) {
  const t = useT();
  const { lang } = useLang();
  if (!highlights) return null;
  const cards: { key: string; tag: string; pair: { i: number; j: number } | null; r?: number; n?: number }[] = [
    { key: "pos", tag: t("components-blocks-CorrelationsBlock.insight_strongest_link"), pair: highlights.pos, r: highlights.pos?.r },
    { key: "neg", tag: t("components-blocks-CorrelationsBlock.insight_strongest_tension"), pair: highlights.neg, r: highlights.neg?.r },
    { key: "cov", tag: t("components-blocks-CorrelationsBlock.insight_most_coverage"), pair: highlights.cov, n: highlights.cov?.n },
  ];
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 xl:grid-cols-1 gap-2">
      {cards.map((c) => {
        if (!c.pair) {
          return <div key={c.key} className="panel-soft p-3 text-xs text-ink-dim">—</div>;
        }
        const isActive = active && active.i === c.pair.i && active.j === c.pair.j;
        const A = paramAbbrev(PARAM_SLUGS[c.pair.i], lang);
        const B = paramAbbrev(PARAM_SLUGS[c.pair.j], lang);
        return (
          <button
            key={c.key}
            onClick={() => onPick(c.pair!.i, c.pair!.j)}
            className={`panel-soft p-3 text-left text-xs transition-all ${
              isActive ? "border-accent/60 bg-accent-soft" : "hover:border-accent/30"
            }`}
          >
            <div className="font-mono uppercase tracking-wider text-[10px] text-ink-dim mb-1.5">
              {c.tag}
            </div>
            <div className="flex items-baseline justify-between gap-2 flex-wrap">
              <div className="text-ink">
                <span className="font-medium">{A}</span>
                <span className="text-ink-dim mx-1.5">×</span>
                <span className="font-medium">{B}</span>
              </div>
              <div
                className="font-mono text-base whitespace-nowrap"
                style={{
                  color: c.r != null ? correlationColor(c.r) : "var(--color-ink-mute)",
                }}
              >
                {c.r != null ? `r = ${c.r.toFixed(2)}` : `n = ${c.n}`}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function Legend() {
  return (
    <div className="flex items-center gap-2">
      <span>−1.0</span>
      <div
        className="h-2 w-48 rounded-sm relative"
        style={{
          background:
            // Diverging scale: neg (--div-neg #b3251f) → neutral grey (--div-mid #eceef1) → pos (--div-pos #11457e). Dark mode deferred for this inline JS-authored gradient.
            "linear-gradient(to right, rgb(179,37,31), rgb(236,238,241) 50%, rgb(17,69,126))",
        }}
      >
        <span className="absolute -top-3 left-1/2 -translate-x-1/2 text-[9px] text-ink-dim">
          0
        </span>
      </div>
      <span>+1.0</span>
    </div>
  );
}

function TopPairsView({
  pairs,
  loading,
  lang,
  laggedLabel,
}: {
  pairs: (TopPair & { lag?: number })[];
  loading: boolean;
  lang: Lang;
  laggedLabel?: boolean;
}) {
  const t = useT();
  const labelsLong: Record<string, string> = {};
  for (const s of PARAM_SLUGS) labelsLong[s] = paramName(s, lang);
  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="skeleton h-32" />
        ))}
      </div>
    );
  }
  if (pairs.length === 0) {
    return (
      <div className="panel-soft p-6 text-xs text-ink-mute text-center">
        {t("components-blocks-CorrelationsBlock.empty_no_pairs")}
      </div>
    );
  }
  return (
    <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {pairs.map((p, idx) => (
        <li
          key={`${p.i}-${p.j}-${p.lag ?? 0}`}
          className="panel-soft p-4 text-xs leading-relaxed transition-colors hover:border-accent/30"
        >
          <div className="flex items-baseline justify-between mb-2">
            <span className="font-mono uppercase tracking-wider text-[10px] text-ink-dim">
              #{String(idx + 1).padStart(2, "0")}
            </span>
            <span
              className="font-mono text-base"
              style={{ color: correlationColor(p.r) }}
            >
              {p.r >= 0 ? "+" : ""}
              {p.r.toFixed(2)}
              {laggedLabel && p.lag != null && (
                <span className="text-ink-dim text-[10px] ml-1.5">+{p.lag}y</span>
              )}
            </span>
          </div>
          <div className="text-ink mb-2">
            <span className="font-medium">{paramAbbrev(p.paramA, lang)}</span>
            <span className="text-ink-dim mx-1.5">↔</span>
            <span className="font-medium">{paramAbbrev(p.paramB, lang)}</span>
          </div>
          <p className="text-ink-mute mb-3">
            {describeCorrelation(p, labelsLong, lang)}
          </p>
          <div className="flex items-center justify-between text-[10px] text-ink-dim font-mono uppercase tracking-wider pt-2 border-t border-line/60">
            <Traced
              cite={`corr-${p.paramA}-${p.paramB}`}
              display={`n = ${p.n}`}
              label={t("components-blocks-CorrelationsBlock.trace_label_cross_country")}
            />
          </div>
        </li>
      ))}
    </ol>
  );
}
