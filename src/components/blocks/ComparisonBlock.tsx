import { useCallback, useMemo, useState } from "react";
import { Block } from "./Block";
import type { ComparisonRow, ParameterPayload } from "../../types/parameter";
import { useLang, useT, type Lang } from "../../i18n/I18nProvider";
import { fmtNumber } from "../../lib/format";
import { countryName } from "../../lib/localize-geo";
import { useMetricL10n } from "../../lib/metric-l10n";
import { Traced } from "../Traced";

/**
 * Comparison strip — focus-country callout + deterministic peer summary +
 * a single shared-axis ranked plot. Every comparator sits on ONE common scale
 * (low → high by value, left→right — the focus line + connector tints carry
 * which way is "better", so it reads for up- and down-is-better indicators
 * alike), so cross-peer reading is one glance instead of mentally rescaling
 * two independent columns. An accent reference
 * line marks the focus country on every row; each peer's dot plus its tinted
 * connector show the gap to the focus (accent = focus leads, warn = focus
 * trails). Labels stay in the left gutter — one per row — so they never
 * collide on the axis (the failure mode that retired the earlier free-floating
 * dot-axis chart). The earlier two-column bar grid is gone: it broke the shared
 * axis and the fill-from-left bars implied a false zero baseline.
 */
/**
 * Comparison rows are baked with a single ES `label` and no `_en` / `_pt` sibling (verified
 * across all 1,810 rows in the 260 cells), so every gutter label, the focus callout, the
 * axis caption, the vs-best chip and the prose summary rendered Spanish in EN and PT.
 *
 * The row's `geography_id` is the recoverable key: ISO3 rows resolve through countryName(),
 * and the handful of aggregates/subregions carry a fixed ES label that maps to a translation
 * key. The ES value of every key below is byte-identical to the baked string, so Spanish
 * output is unchanged. Rows the map doesn't know fall back to their baked label.
 *
 * A Map, not an object literal: the lookup key comes straight from the payload, and an
 * object literal would resolve inherited names ("constructor", "toString") to a function.
 */
const AGGREGATE_LABEL_KEYS = new Map<string, string>([
  // Baked aggregates + subregions (their geography_id is the ES name itself).
  ["LATAM (promedio)", "blocks.compare.geo.latam"],
  ["OCDE (referencia)", "blocks.compare.geo.oecd"],
  ["Mundo", "blocks.compare.geo.world"],
  ["América Latina y el Caribe", "atlas.region_title"],
  ["Cono Sur", "blocks.compare.geo.cono_sur"],
  ["Andina", "blocks.compare.geo.andina"],
  ["Caribe", "blocks.compare.geo.caribe"],
  ["Centroamérica", "blocks.compare.geo.centroamerica"],
  ["Norteamérica", "blocks.compare.geo.norteamerica"],
  // Rows synthesized by the not-generated mock payload.
  ["Promedio OCDE", "block.comparison.oecd"],
  ["Pares Sudeste Asiático", "block.comparison.sea_peers"],
  ["Promedio mundial", "block.comparison.world"],
  // Also the ES prefixes of "Mejor regional · Costa Rica" / "Peor regional · Honduras".
  ["Mejor regional", "block.comparison.regional_best"],
  ["Peor regional", "block.comparison.regional_worst"],
]);

type Translate = (k: string, params?: Record<string, string | number>) => string;

/** Resolve one geography name: known aggregate → key, ISO3 → registry, else the baked text. */
function localizeGeoName(geographyId: string, raw: string, lang: Lang, t: Translate): string {
  const key = AGGREGATE_LABEL_KEYS.get(raw);
  if (key) return t(key);
  // countryName() returns "" for a non-country id (the LATAM aggregate has no ISO3 row),
  // so the baked label always backs it up — never undefined, empty or "null".
  if (/^[A-Z]{3}$/.test(geographyId)) return countryName(geographyId, lang) || raw;
  return raw;
}

/** Localized display label for a comparison row, incl. the "Mejor regional · X" form. */
function localizeRowLabel(row: ComparisonRow, lang: Lang, t: Translate): string {
  const raw = row.label || row.geography_id;
  const sep = raw.indexOf("·");
  if (sep > 0) {
    const prefixRaw = raw.slice(0, sep).trim();
    const prefixKey = AGGREGATE_LABEL_KEYS.get(prefixRaw);
    const tailRaw = raw.slice(sep + 1).trim();
    return `${prefixKey ? t(prefixKey) : prefixRaw} · ${localizeGeoName(row.geography_id, tailRaw, lang, t)}`;
  }
  return localizeGeoName(row.geography_id, raw, lang, t);
}

export function ComparisonBlock({ payload }: { payload: ParameterPayload }) {
  const t = useT();
  const { lang } = useLang();
  const metric = useMetricL10n();
  const rows = payload.comparison;
  // indicators[].label / .unit are ES-only in the payload; the metrics registry carries the
  // EN/PT sibling for all 260 primary indicators and falls back to the ES text otherwise.
  const primary = payload.indicators[0];
  const { label: indicatorLabel, unit: primaryUnit } = metric(
    primary?.id ?? "",
    primary?.label ?? "",
    primary?.unit ?? "",
  );
  const goodDir = payload.indicators[0]?.good_direction ?? "neutral";

  const geoLabel = useCallback(
    (row: ComparisonRow) => localizeRowLabel(row, lang, t),
    [lang, t],
  );

  const [hovered, setHovered] = useState<string | null>(null);

  const valued = useMemo(
    () =>
      rows.filter((r): r is typeof r & { value: number } =>
        r.value != null && Number.isFinite(r.value),
      ),
    [rows],
  );
  const sortedAsc = useMemo(
    () => [...valued].sort((a, b) => a.value - b.value),
    [valued],
  );
  // Best first, regardless of direction — so users always read top-down from leader to laggard.
  const sortedByQuality = useMemo(
    () =>
      [...valued].sort((a, b) =>
        goodDir === "down" ? a.value - b.value : b.value - a.value,
      ),
    [valued, goodDir],
  );

  const min = sortedAsc[0]?.value ?? 0;
  const max = sortedAsc[sortedAsc.length - 1]?.value ?? 1;
  const range = max - min || 1;
  const median = useMemo(() => {
    const xs = sortedAsc.map((r) => r.value);
    const n = xs.length;
    if (n === 0) return 0;
    return n % 2 === 1 ? xs[Math.floor(n / 2)] : (xs[n / 2 - 1] + xs[n / 2]) / 2;
  }, [sortedAsc]);

  const focus = useMemo(
    () => valued.find((r) => r.geography_id === payload.geography_id) ?? null,
    [valued, payload.geography_id],
  );
  const best = goodDir === "down" ? sortedAsc[0] ?? null : sortedAsc[sortedAsc.length - 1] ?? null;
  const worst = goodDir === "down" ? sortedAsc[sortedAsc.length - 1] ?? null : sortedAsc[0] ?? null;

  // Percentile oriented so 100 = best, 0 = worst.
  const focusPercentile = useMemo(() => {
    if (!focus || valued.length < 2) return null;
    const better = valued.filter((r) =>
      goodDir === "down" ? r.value < focus.value : r.value > focus.value,
    ).length;
    const rank = better + 1; // 1 = best
    const pct = Math.round(((valued.length - rank) / (valued.length - 1)) * 100);
    return { rank, pct, total: valued.length };
  }, [focus, valued, goodDir]);

  const summary = useMemo(
    () =>
      buildSummary({
        focus,
        rows: payload.comparison,
        best,
        worst,
        focusPercentile,
        primaryUnit,
        indicatorLabel,
        geoLabel,
        t,
      }),
    [focus, payload.comparison, best, worst, focusPercentile, primaryUnit, indicatorLabel, geoLabel, t],
  );

  const missing = rows.filter((r) => r.value == null);
  const posFor = (v: number) => (v - min) / range;
  const focusColor = "var(--color-accent, #11457e)";
  const muteColor = "var(--color-ink-mute, #6d7380)";
  const focusPos = focus ? posFor(focus.value) : null;
  // Shared 3-column grid (label · axis · value). The value is the citation
  // (underlined via <Traced/>); there is no trailing source-chip column.
  const GRID =
    "grid grid-cols-[minmax(0,1fr)_minmax(72px,2.7fr)_4rem] sm:grid-cols-[minmax(0,1fr)_minmax(84px,2.7fr)_4.5rem] gap-x-2";

  return (
    <Block title={t("block.comparison.title")} subtitle={indicatorLabel || undefined}>
      <div className="space-y-4">
        {/* ── Headline: focus rank + deltas ───────────────────────── */}
        {focus && focusPercentile && (
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-3 px-3 py-3 rounded border border-[var(--hairline)] bg-[var(--bg-soft,#f5f7f9)]">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-mute">
                {geoLabel(focus)}
              </span>
              <span style={{ color: focusColor }}>
                <Traced
                  cite={focus.citation_id}
                  display={fmtNumber(focus.value, primaryUnit)}
                  className="font-mono text-[20px] tabular-nums"
                />
              </span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-ink-mute">
                {t("block.comparison.stat.rank")}
              </span>
              <span className="font-mono text-sm text-ink tabular-nums">
                #{focusPercentile.rank}
                <span className="text-ink-mute"> / {focusPercentile.total}</span>
              </span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-ink-mute">
                {t("block.comparison.stat.percentile")}
              </span>
              <span className="font-mono text-sm text-ink tabular-nums">{focusPercentile.pct}</span>
            </div>
            {best && best.geography_id !== focus.geography_id && (
              <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 max-w-full">
                <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-ink-mute">
                  {t("block.comparison.stat.vs_best")}
                </span>
                <span className="font-mono text-sm text-ink-mute tabular-nums whitespace-nowrap">
                  {fmtDeltaSigned(focus.value - best.value, primaryUnit) /* @traced-axis derived delta from cited rows */}
                </span>
                <span className="font-mono text-[11px] text-ink-mute whitespace-normal break-words">
                  ({geoLabel(best)})
                </span>
              </div>
            )}
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-ink-mute">
                {t("block.comparison.stat.vs_median")}
              </span>
              <span className="font-mono text-sm text-ink-mute tabular-nums">
                {fmtDeltaSigned(focus.value - median, primaryUnit) /* @traced-axis derived delta from cited rows */}
              </span>
            </div>
          </div>
        )}

        {/* ── Per-country narrative summary ──────────────────────── */}
        {summary && (
          <p className="text-[12px] leading-relaxed text-ink-mute px-1">
            {summary}
          </p>
        )}

        {/* ── Shared-axis comparison plot ────────────────────────────
            One common scale for every comparator (low → high by value). The
            accent line is the focus country; each dot's offset from it is the
            gap, tinted by whether the focus leads (accent) or trails (warn). */}
        <div className="space-y-1">
          {/* focus-line caption — names the accent reference line */}
          {focus && focusPos != null && (
            <div className={`${GRID} items-end`} aria-hidden>
              <span />
              <div className="relative h-3">
                <div className="absolute inset-x-[5px] inset-y-0">
                  <span
                    className="absolute bottom-0 -translate-x-1/2 whitespace-nowrap font-mono text-[9px] uppercase tracking-[0.16em] leading-none"
                    style={{ left: `${Math.max(8, Math.min(92, focusPos * 100))}%`, color: focusColor }}
                  >
                    {labelTail(geoLabel(focus))}
                  </span>
                </div>
              </div>
            </div>
          )}

          <ul className="grid grid-cols-1">
            {sortedByQuality.map((r) => {
              const isFocus = r.geography_id === payload.geography_id;
              const isHover = hovered === r.geography_id;
              const rowLabel = geoLabel(r);
              const pos = posFor(r.value);
              const lo = focusPos == null ? pos : Math.min(focusPos, pos);
              const hi = focusPos == null ? pos : Math.max(focusPos, pos);
              // Does the focus country lead this peer? (respects good_direction)
              const focusLeads =
                focus && !isFocus
                  ? goodDir === "down"
                    ? focus.value < r.value
                    : focus.value > r.value
                  : null;
              const gapColor =
                goodDir === "neutral" || focusLeads == null
                  ? muteColor
                  : focusLeads
                    ? focusColor
                    : "var(--warn, #8a5a08)";
              return (
                <li
                  key={r.geography_id}
                  onMouseEnter={() => setHovered(r.geography_id)}
                  onMouseLeave={() => setHovered(null)}
                  onClick={() => setHovered((cur) => (cur === r.geography_id ? null : r.geography_id))}
                  onFocus={() => setHovered(r.geography_id)}
                  onBlur={() => setHovered(null)}
                  tabIndex={0}
                  className={`${GRID} items-stretch py-[3px] px-2 -mx-2 rounded text-[11px] cursor-pointer transition-colors outline-none ${
                    isFocus
                      ? "text-ink font-medium bg-[var(--accent-soft,rgba(17,69,126,0.08))]"
                      : isHover
                        ? "text-ink bg-[var(--bg-soft,#f5f7f9)]"
                        : "text-ink-mute"
                  }`}
                >
                  <span className="self-center whitespace-normal break-words leading-tight" title={rowLabel}>
                    {rowLabel}
                  </span>
                  <div className="relative self-stretch min-h-[20px]" aria-hidden>
                    <div className="absolute inset-x-[5px] inset-y-0">
                      {/* baseline axis */}
                      <div
                        className="absolute top-1/2 left-0 right-0 h-px -translate-y-1/2"
                        style={{ background: muteColor, opacity: 0.16 }}
                      />
                      {/* focus reference line (same x on every row → continuous) */}
                      {focusPos != null && (
                        <div
                          className="absolute inset-y-0 w-px"
                          style={{ left: `${focusPos * 100}%`, background: focusColor, opacity: 0.5 }}
                        />
                      )}
                      {/* gap connector: focus line → this dot */}
                      {focusPos != null && !isFocus && hi - lo > 0.001 && (
                        <div
                          className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full"
                          style={{ left: `${lo * 100}%`, width: `${(hi - lo) * 100}%`, background: gapColor, opacity: 0.5 }}
                        />
                      )}
                      {/* value dot */}
                      <div
                        className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
                        style={{
                          left: `${pos * 100}%`,
                          width: isFocus ? 11 : 7,
                          height: isFocus ? 11 : 7,
                          background: isFocus ? focusColor : "var(--color-ink, #12151a)",
                          opacity: isFocus || isHover ? 1 : 0.82,
                          boxShadow: `0 0 0 ${isFocus ? 2.5 : 2}px var(--color-bg, #ffffff)`,
                        }}
                      />
                    </div>
                  </div>
                  <span className="self-center font-mono text-ink tabular-nums text-right whitespace-nowrap">
                    <Traced
                      cite={r.citation_id}
                      display={fmtNumber(r.value, primaryUnit)}
                      unit={primaryUnit}
                      geography={rowLabel}
                      label={indicatorLabel}
                    />
                  </span>
                </li>
              );
            })}
          </ul>

          {/* axis bounds — the common scale's low/high numeric endpoints */}
          <div className={GRID} aria-hidden>
            <span />
            <div className="px-[5px] flex justify-between font-mono text-[9px] text-ink-dim tabular-nums">
              <span>{fmtNumber(min, primaryUnit) /* @traced-axis worst endpoint = cited worst row */}</span>
              <span>{fmtNumber(max, primaryUnit) /* @traced-axis best endpoint = cited best row */}</span>
            </div>
          </div>
        </div>

        {missing.length > 0 && (
          <div className="text-[10px] text-ink-dim font-mono">
            {t("block.comparison.missing")}: {missing.map((m) => geoLabel(m)).join(", ")}
          </div>
        )}
      </div>
    </Block>
  );
}

// ── Helpers ──────────────────────────────────────────────────────────

function fmtDeltaSigned(delta: number, unit: string): string {
  if (!Number.isFinite(delta)) return "—";
  if (Math.abs(delta) < 0.005) return unit ? `±0 ${unit}` : "±0";
  const sign = delta > 0 ? "+" : "−";
  return `${sign}${fmtNumber(Math.abs(delta), unit) /* @traced-axis derived delta from cited rows */}`;
}

// Strip "Mejor regional · Chile" → "Chile"; pass other labels through.
function labelTail(label: string): string {
  const i = label.lastIndexOf("·");
  return i >= 0 ? label.slice(i + 1).trim() : label;
}

interface SummaryArgs {
  focus: (ComparisonRow & { value: number }) | null;
  rows: ComparisonRow[];
  best: (ComparisonRow & { value: number }) | null;
  worst: (ComparisonRow & { value: number }) | null;
  focusPercentile: { rank: number; pct: number; total: number } | null;
  primaryUnit: string;
  indicatorLabel: string;
  /** Localized display label for a row — never read `row.label` directly in here. */
  geoLabel: (row: ComparisonRow) => string;
  t: Translate;
}

function buildSummary({
  focus,
  rows,
  best,
  worst,
  focusPercentile,
  primaryUnit,
  indicatorLabel,
  geoLabel,
  t,
}: SummaryArgs): string | null {
  if (!focus) return null;

  const sentences: string[] = [];

  sentences.push(
    t("block.comparison.summary.headline", {
      country: geoLabel(focus),
      value: fmtNumber(focus.value, primaryUnit) /* @traced-axis derived delta from cited rows */,
      indicator: indicatorLabel.toLowerCase(),
    }),
  );

  if (focusPercentile) {
    sentences.push(
      t("block.comparison.summary.rank", {
        rank: focusPercentile.rank,
        total: focusPercentile.total,
        pct: focusPercentile.pct,
      }),
    );
  }

  const isFocusBest = !!best && best.geography_id === focus.geography_id;
  const isFocusWorst = !!worst && worst.geography_id === focus.geography_id;

  if (isFocusBest && worst && !isFocusWorst) {
    sentences.push(
      t("block.comparison.summary.is_best", {
        worstPeer: labelTail(geoLabel(worst)),
        worstValue: fmtNumber(worst.value, primaryUnit) /* @traced-axis derived delta from cited rows */,
        worstGap: fmtNumber(Math.abs(focus.value - worst.value), primaryUnit) /* @traced-axis derived delta from cited rows */,
      }),
    );
  } else if (isFocusWorst && best && !isFocusBest) {
    sentences.push(
      t("block.comparison.summary.is_worst", {
        bestPeer: labelTail(geoLabel(best)),
        bestValue: fmtNumber(best.value, primaryUnit) /* @traced-axis derived delta from cited rows */,
        bestGap: fmtNumber(Math.abs(focus.value - best.value), primaryUnit) /* @traced-axis derived delta from cited rows */,
      }),
    );
  } else if (best && worst && !isFocusBest && !isFocusWorst) {
    sentences.push(
      t("block.comparison.summary.best_and_worst", {
        bestPeer: labelTail(geoLabel(best)),
        bestValue: fmtNumber(best.value, primaryUnit) /* @traced-axis derived delta from cited rows */,
        bestGap: fmtNumber(Math.abs(focus.value - best.value), primaryUnit) /* @traced-axis derived delta from cited rows */,
        worstPeer: labelTail(geoLabel(worst)),
        worstValue: fmtNumber(worst.value, primaryUnit) /* @traced-axis derived delta from cited rows */,
        worstGap: fmtNumber(Math.abs(focus.value - worst.value), primaryUnit) /* @traced-axis derived delta from cited rows */,
      }),
    );
  }

  const isValuedRef = (r: ComparisonRow): r is ComparisonRow & { value: number } =>
    r.value != null && Number.isFinite(r.value);

  const latam = rows.find((r) => r.geography_id === "LATAM" && isValuedRef(r));
  const oecd = rows.find((r) => r.geography_id === "OECD" && isValuedRef(r));
  const world = rows.find((r) => r.geography_id === "WORLD" && isValuedRef(r));
  const subregion = rows.find(
    (r) =>
      r.geography_id !== "LATAM" &&
      r.geography_id !== "OECD" &&
      r.geography_id !== "WORLD" &&
      r.geography_id !== focus.geography_id &&
      r.geography_id !== best?.geography_id &&
      r.geography_id !== worst?.geography_id &&
      isValuedRef(r),
  );

  const refParts: string[] = [];
  const pushRef = (peerLabel: string, value: number) => {
    refParts.push(
      `${peerLabel} ${fmtNumber(value, primaryUnit) /* @traced-axis derived delta from cited rows */} (${fmtDeltaSigned(focus.value - value, primaryUnit)})`,
    );
  };
  if (latam && isValuedRef(latam)) pushRef(t("block.comparison.summary.peer.latam"), latam.value);
  if (subregion && isValuedRef(subregion)) pushRef(geoLabel(subregion), subregion.value);
  if (oecd && isValuedRef(oecd)) pushRef(t("block.comparison.summary.peer.oecd"), oecd.value);
  if (world && isValuedRef(world)) pushRef(t("block.comparison.summary.peer.world"), world.value);

  if (refParts.length) {
    sentences.push(
      t("block.comparison.summary.references_prefix") + " " + refParts.join("; ") + ".",
    );
  }

  return sentences.join(" ");
}
