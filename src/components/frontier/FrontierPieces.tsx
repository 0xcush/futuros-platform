import { useMemo, useState } from "react";
import { Traced } from "@/components/Traced";
import { ScrollableX } from "@/components/ui/ScrollableX";
import { useT, type Lang } from "@/i18n/I18nProvider";
import { countryName, pickSuffixed } from "@/lib/localize-geo";
import {
  frontierDisplay,
  frontierNumber,
  frontierUnit,
  readingsFor,
  tally,
  type AbsenceFinding,
  type CountryReading,
  type FrontierCorpus,
  type FrontierIndicator,
} from "@/lib/frontier";

/**
 * The visual language of `/frontera`, in one place.
 *
 * The corpus has three states and the page's whole job is that a reader can
 * tell them apart without reading a word:
 *
 *   ■ solid fill   a value the source returned
 *   □ flat wash    a ZERO the source itself returned. Present, measured, real.
 *   ▨ dashed hatch no source publishes it. Nothing was retrieved.
 *
 * Fill / wash / hatch is a texture difference, not only a colour difference, so
 * it survives greyscale printing and colour blindness. The states are never
 * collapsed: a fetched zero renders as "0" with its citation attached, an
 * absence renders as "—" with no citation, because there is nothing to cite.
 */

/* ───────────────────────────────────────────────────────────── the states ─── */

export function stateOf(ind: FrontierIndicator): "value" | "zero" | "none" {
  if (ind.status === "no-source" || ind.value === null) return "none";
  return ind.value === 0 ? "zero" : "value";
}

/** One cell of the state language: same markup for the legend and the strips. */
export function StateMark({
  state,
  size = 12,
  intensity = 1,
  title,
}: {
  state: "value" | "zero" | "none";
  size?: number;
  /** 0–1 magnitude rank inside the indicator; only tints the "value" state. */
  intensity?: number;
  title?: string;
}) {
  const step = Math.min(13, Math.max(4, Math.round(4 + intensity * 9)));
  const style =
    state === "value"
      ? { background: `var(--seq-${step})`, border: "1px solid var(--seq-11)" }
      : state === "zero"
        ? { background: "var(--bg-soft)", border: "1px solid var(--hairline)" }
        : {
            border: "1px dashed var(--ink-3)",
            background:
              "repeating-linear-gradient(45deg, transparent, transparent 2px, var(--hairline) 2px, var(--hairline) 3px)",
          };
  return (
    <span
      aria-hidden
      title={title}
      className="inline-block rounded-[2px] shrink-0 align-middle"
      style={{ width: size, height: size, ...style }}
    />
  );
}

/** The key. Mounted once near the top of the page, before any data is read. */
export function StateLegend({ className = "" }: { className?: string }) {
  const t = useT();
  const rows = [
    { state: "value" as const, label: t("components-frontier-FrontierPieces.state_value"), help: t("components-frontier-FrontierPieces.state_value_help") },
    { state: "zero" as const, label: t("components-frontier-FrontierPieces.state_zero"), help: t("components-frontier-FrontierPieces.state_zero_help") },
    { state: "none" as const, label: t("components-frontier-FrontierPieces.state_none"), help: t("components-frontier-FrontierPieces.state_none_help") },
  ];
  return (
    <div
      className={`border border-[var(--hairline)] bg-[var(--paper)] rounded-[2px] p-3 ${className}`}
    >
      <div className="kicker text-[var(--ink-3)] mb-2">{t("components-frontier-FrontierPieces.legend_title")}</div>
      <ul className="grid sm:grid-cols-3 gap-x-4 gap-y-2">
        {rows.map((r) => (
          <li key={r.state} className="flex items-start gap-2 min-w-0">
            <span className="mt-[3px]">
              <StateMark state={r.state} size={12} />
            </span>
            <span className="min-w-0">
              <span className="block text-[12px] text-[var(--ink)] leading-tight">{r.label}</span>
              <span className="block text-[11px] text-[var(--ink-3)] leading-snug mt-0.5">
                {r.help}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────── cited figure ─── */

/**
 * A figure and its citation, as one anchor. A fetched zero is a figure and gets
 * the same treatment; an absence gets no citation, because none exists.
 */
export function FrontierValue({
  ind,
  iso3,
  lang,
  className = "",
}: {
  ind: FrontierIndicator;
  /** ISO3 the reading belongs to, or "LATAM" for the regional row. */
  iso3: string;
  lang: Lang;
  className?: string;
}) {
  const t = useT();
  const state = stateOf(ind);
  const label = pickSuffixed(ind, "label", lang);

  if (state === "none" || !ind.citation_id) {
    return (
      <span
        className={`font-mono tabular-nums text-[var(--ink-3)] ${className}`}
        title={t("components-frontier-FrontierPieces.state_none_help")}
      >
        —
      </span>
    );
  }
  return (
    <Traced
      cite={ind.citation_id}
      display={
        <span className="font-mono tabular-nums">
          {frontierNumber(ind, lang)}{" "}
          <span className="text-[var(--ink-3)]">{frontierUnit(ind, lang)}</span>
        </span>
      }
      value={frontierDisplay(ind, lang)}
      geography={iso3}
      label={label}
      className={className}
    />
  );
}

/** "cero de fuente" / "sin fuente" tag. Never rendered next to a real value. */
export function StateChip({ state }: { state: "zero" | "none" }) {
  const t = useT();
  return (
    <span
      className="kicker text-[var(--ink-3)] border border-[var(--hairline)] px-1 py-0.5 leading-none whitespace-nowrap"
      title={state === "zero" ? t("components-frontier-FrontierPieces.state_zero_help") : t("components-frontier-FrontierPieces.state_none_help")}
    >
      {state === "zero" ? t("components-frontier-FrontierPieces.zero_short") : t("components-frontier-FrontierPieces.no_source_short")}
    </span>
  );
}

/* ────────────────────────────────────────────────────────── country strip ─── */

/**
 * 25 cells, one per country, in the corpus order the caller hands over. The
 * whole distribution of an indicator at a glance: how much is measured, how
 * much is a measured zero, how much nobody publishes.
 */
export function CountryStrip({
  readings,
  lang,
  onPick,
}: {
  readings: CountryReading[];
  lang: Lang;
  onPick?: (iso3: string) => void;
}) {
  const t = useT();
  const max = useMemo(
    () => readings.reduce((m, r) => Math.max(m, r.ind.value ?? 0), 0),
    [readings],
  );
  return (
    <div className="flex flex-wrap gap-[3px]">
      {readings.map((r) => {
        const state = stateOf(r.ind);
        const name = countryName(r.iso3, lang) || r.iso3;
        const title =
          state === "none"
            ? `${name}: ${t("components-frontier-FrontierPieces.no_source_short")}`
            : `${name}: ${frontierDisplay(r.ind, lang)}`;
        const cell = (
          <StateMark
            state={state}
            size={14}
            intensity={max > 0 && r.ind.value ? r.ind.value / max : 0}
          />
        );
        return onPick ? (
          <button
            key={r.iso3}
            type="button"
            onClick={() => onPick(r.iso3)}
            title={title}
            aria-label={title}
            className="leading-none hover:opacity-70 transition-opacity"
          >
            {cell}
          </button>
        ) : (
          <span key={r.iso3} title={title} aria-label={title} className="leading-none">
            {cell}
          </span>
        );
      })}
    </div>
  );
}

/* ──────────────────────────────────────────────────────── indicator block ─── */

/**
 * One indicator, fully: what it measures, who publishes it, the distribution
 * across the 25 countries, the countries that carry a value as labelled bars,
 * and — on request — every country's row in a table that scrolls inside itself.
 */
export function IndicatorBlock({
  indicatorId,
  corpus,
  lang,
  onPickCountry,
  sourceUrl,
}: {
  indicatorId: string;
  corpus: FrontierCorpus;
  lang: Lang;
  onPickCountry?: (iso3: string) => void;
  sourceUrl?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const readings = useMemo(
    () => readingsFor(corpus, indicatorId, lang, countryName),
    [corpus, indicatorId, lang],
  );
  const counts = useMemo(() => tally(readings), [readings]);
  const sample = readings.find((r) => r.ind.status !== "no-source")?.ind ?? readings[0]?.ind;
  if (!sample) return null;

  const holders = readings.filter((r) => r.ind.value);
  const max = holders[0]?.ind.value ?? 0;
  const top = holders.slice(0, 8);

  return (
    <li className="border border-[var(--hairline)] bg-[var(--paper)] rounded-[2px] p-3">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h4 className="text-[13px] text-[var(--ink)] leading-snug">
            {pickSuffixed(sample, "label", lang)}
          </h4>
          <div className="kicker text-[var(--ink-3)] mt-1 normal-case tracking-normal font-mono text-[10px]">
            {frontierUnit(sample, lang)}
            {sample.as_of ? ` · ${sample.as_of}` : ""} ·{" "}
            {sourceUrl ? (
              <a
                href={sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="text-[var(--cite)] hover:underline"
              >
                {sample.source_name} ↗
              </a>
            ) : (
              sample.source_name
            )}
          </div>
        </div>
        <div className="font-mono text-[10px] text-[var(--ink-3)] whitespace-nowrap">
          {t("components-frontier-FrontierPieces.tally", {
            nonZero: counts.nonZero,
            zero: counts.zero,
            noSource: counts.noSource,
          })}
        </div>
      </div>

      <div className="mt-2.5">
        <CountryStrip readings={readings} lang={lang} onPick={onPickCountry} />
      </div>

      {top.length > 0 && (
        <div className="mt-3">
          <ul className="space-y-1">
            {top.map((r) => (
              <li
                key={r.iso3}
                className="grid grid-cols-[minmax(72px,1fr)_2fr_auto] items-center gap-x-2"
              >
                <span className="text-[11px] text-[var(--ink-2)] truncate">
                  {countryName(r.iso3, lang) || r.iso3}
                </span>
                <span className="h-2 bg-[var(--hairline)] rounded-[2px] overflow-hidden">
                  <span
                    className="block h-full rounded-[2px]"
                    style={{
                      width: `${max > 0 ? Math.max(2, ((r.ind.value ?? 0) / max) * 100) : 0}%`,
                      background: "var(--seq-9)",
                    }}
                  />
                </span>
                <span className="text-[11px] text-right whitespace-nowrap">
                  <FrontierValue ind={r.ind} iso3={r.iso3} lang={lang} />
                </span>
              </li>
            ))}
          </ul>
          {/* Labelled axis: the bars above are read against this scale. */}
          <div className="grid grid-cols-[minmax(72px,1fr)_2fr_auto] gap-x-2 mt-1">
            <span />
            <span className="flex items-center justify-between border-t border-[var(--hairline)] pt-0.5 font-mono text-[9px] text-[var(--ink-3)]">
              <span>0</span>
              <span>
                {frontierNumber({ ...sample, value: max }, lang)} {frontierUnit(sample, lang)}
              </span>
            </span>
            <span />
          </div>
        </div>
      )}

      {holders.length === 0 && counts.withValue > 0 && (
        <p className="mt-2.5 text-[12px] text-[var(--ink-2)] leading-snug">
          {t("components-frontier-FrontierPieces.all_zero", { zero: counts.zero })}
        </p>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="mt-2.5 kicker text-[var(--accent)] hover:underline"
      >
        {open ? t("components-frontier-FrontierPieces.hide_all") : t("components-frontier-FrontierPieces.see_all", { n: readings.length })}
      </button>

      {open && (
        <ScrollableX className="mt-2 max-h-[320px] overflow-y-auto scroll-thin">
          <table className="w-full min-w-[380px] text-[11px] border-collapse">
            <thead>
              <tr className="text-left">
                <th className="kicker text-[var(--ink-3)] font-normal py-1 pr-2">
                  {t("components-frontier-FrontierPieces.col_country")}
                </th>
                <th className="kicker text-[var(--ink-3)] font-normal py-1 pr-2 text-right">
                  {t("components-frontier-FrontierPieces.col_value")}
                </th>
                <th className="kicker text-[var(--ink-3)] font-normal py-1">
                  {t("components-frontier-FrontierPieces.col_state")}
                </th>
              </tr>
            </thead>
            <tbody>
              {readings.map((r) => {
                const state = stateOf(r.ind);
                return (
                  <tr key={r.iso3} className="border-t border-[var(--hairline-2)]">
                    <td className="py-1 pr-2 text-[var(--ink-2)]">
                      <span className="inline-flex items-center gap-1.5">
                        <StateMark state={state} size={9} />
                        {countryName(r.iso3, lang) || r.iso3}
                      </span>
                    </td>
                    <td className="py-1 pr-2 text-right whitespace-nowrap">
                      <FrontierValue ind={r.ind} iso3={r.iso3} lang={lang} />
                    </td>
                    <td className="py-1">
                      {state === "value" ? (
                        <span className="kicker text-[var(--ink-3)]">
                          {r.ind.as_of ?? ""}
                        </span>
                      ) : (
                        <StateChip state={state} />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollableX>
      )}
    </li>
  );
}

/* ────────────────────────────────────────────────────────── absence board ─── */

/**
 * A measured absence, as a card. The number in the headline is a count of
 * COUNTRIES whose source answered zero, never an average of anything, and the
 * card names the countries that did report a value so "nobody" and "only three"
 * never read the same.
 */
export function AbsenceCard({
  finding,
  lang,
  onPickDomain,
}: {
  finding: AbsenceFinding;
  lang: Lang;
  onPickDomain?: (domain: string) => void;
}) {
  const t = useT();
  const { sample, zero, withValue, holders } = finding;
  return (
    <li className="border border-[var(--hairline)] bg-[var(--paper)] rounded-[2px] p-3 flex flex-col min-w-0 overflow-hidden">
      <div className="flex items-baseline gap-2 min-w-0 flex-wrap">
        <span className="font-mono text-[26px] leading-none tabular-nums text-[var(--ink)]">
          {zero}
        </span>
        <span className="font-mono text-[11px] text-[var(--ink-3)] min-w-0">
          {t("components-frontier-FrontierPieces.of_countries", { total: withValue })}
        </span>
      </div>
      <p className="text-[12px] text-[var(--ink-2)] leading-snug mt-1.5 break-words">
        {pickSuffixed(sample, "label", lang)}
      </p>
      <div className="mt-2 pt-2 border-t border-[var(--hairline-2)] text-[11px] leading-snug break-words">
        {holders.length === 0 ? (
          <span className="text-[var(--ink-3)]">{t("components-frontier-FrontierPieces.holders_none")}</span>
        ) : (
          <span className="text-[var(--ink-3)]">
            {t("components-frontier-FrontierPieces.holders_label")}{" "}
            {holders.map((h, i) => (
              <span key={h.iso3}>
                {i > 0 && <span className="text-[var(--ink-3)]"> · </span>}
                <span className="text-[var(--ink-2)]">{countryName(h.iso3, lang) || h.iso3}</span>{" "}
                <FrontierValue ind={h.ind} iso3={h.iso3} lang={lang} />
              </span>
            ))}
          </span>
        )}
      </div>
      <div className="mt-auto pt-2 flex items-center justify-between gap-2 min-w-0">
        <span className="kicker text-[var(--ink-3)] truncate min-w-0">{sample.source_name}</span>
        {onPickDomain && (
          <button
            type="button"
            onClick={() => onPickDomain(finding.domain)}
            className="kicker text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
          >
            {t("components-frontier-FrontierPieces.open_domain")}
          </button>
        )}
      </div>
    </li>
  );
}
