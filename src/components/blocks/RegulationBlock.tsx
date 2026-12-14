import { useEffect, useState } from "react";
import { useT, useLang } from "@/i18n/I18nProvider";
import { pickLocalized } from "@/lib/localize-geo";
import { Block } from "./Block";
import { fetchRegulationCell } from "../../lib/api";
import { externalReferences, type RegExternalRef } from "../../lib/regulation-references";
import type {
  RegulationCell,
  RegulationInstrument,
  RegStatus,
  RegInstrumentType,
} from "../../types/regulation";

/**
 * RegulationBlock — the Regulatory Observatory, embedded on each country×pillar
 * parameter page. Fetches its own (pillar × country) cell baked by
 * scripts/bake-regulation.ts and renders the catalog of instruments
 * (laws / decrees / strategies / bills / constitutional processes) plus a
 * rolled-up framework status. Honesty: a missing cell renders as "sin marco",
 * and instruments without a verifiable source url show [no verificado].
 *
 * Takes parameterSlug + geographyId (not a payload): it self-fetches so it
 * works regardless of the parameter-cache state.
 */
const STATUS_TONE: Record<RegStatus, { color: string; labelKey: string }> = {
  "in-effect": { color: "text-good", labelKey: "status_in_effect" },
  partial: { color: "text-accent", labelKey: "status_partial" },
  proposed: { color: "text-warn", labelKey: "status_proposed" },
  draft: { color: "text-warn", labelKey: "status_draft" },
  repealed: { color: "text-ink-mute", labelKey: "status_repealed" },
  none: { color: "text-ink-dim", labelKey: "status_none" },
};

const TYPE_LABEL: Record<RegInstrumentType, string> = {
  constitution: "type_constitution",
  law: "type_law",
  code: "type_code",
  decree: "type_decree",
  regulation: "type_regulation",
  resolution: "type_resolution",
  strategy: "type_strategy",
  treaty: "type_treaty",
  standard: "type_standard",
  bill: "type_bill",
};

function StatusDot({ status }: { status: RegStatus }) {
  const t = useT();
  const s = STATUS_TONE[status];
  return (
    <span className={`inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider ${s.color}`}>
      <span className="inline-block w-1.5 h-1.5 rounded-full bg-current" />
      {t(`components-blocks-RegulationBlock.${s.labelKey}`)}
    </span>
  );
}

function InstrumentRow({ i }: { i: RegulationInstrument }) {
  const t = useT();
  const { lang } = useLang();
  const year = i.enacted ? String(i.enacted).match(/\b(19|20)\d{2}\b/)?.[0] : null;
  return (
    <li className="py-2.5 border-b border-line/60 last:border-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[13px] text-ink leading-snug">
            {i.title}
            {i.synthetic && (
              <span className="ml-2 font-mono text-[9px] uppercase tracking-wider text-warn align-middle">
                {t("components-blocks-RegulationBlock.unverified")}
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] uppercase tracking-wider text-ink-dim">
            <span>{TYPE_LABEL[i.type] ? t(`components-blocks-RegulationBlock.${TYPE_LABEL[i.type]}`) : i.type}</span>
            {i.reference && <span className="text-ink-mute normal-case tracking-normal">{i.reference}</span>}
            {year && <span>{year}</span>}
            {i.authority && <span className="normal-case tracking-normal text-ink-mute truncate max-w-[16rem]">{i.authority}</span>}
          </div>
          {i.summary && (
            <p className="mt-1 text-[12px] leading-5 text-ink-mute line-clamp-2">{pickLocalized(i, "summary", lang)}</p>
          )}
        </div>
        <div className="shrink-0 flex flex-col items-end gap-1">
          <StatusDot status={i.status} />
          {i.url && (
            <a
              href={i.url}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-[10px] uppercase tracking-wider text-accent hover:text-good"
            >
              {t("components-blocks-RegulationBlock.source_link")} ↗
            </a>
          )}
        </div>
      </div>
    </li>
  );
}

function ExternalRefs({ refs }: { refs: RegExternalRef[] }) {
  const t = useT();
  if (!refs.length) return null;
  return (
    <div className="mt-3 pt-3 border-t border-line/60">
      <div className="font-mono text-[10px] uppercase tracking-wider text-ink-dim mb-1.5">
        {t("components-blocks-RegulationBlock.external_legal_bases")}
      </div>
      <div className="flex flex-wrap gap-2">
        {refs.map((r) => (
          <a
            key={r.key}
            href={r.url}
            target="_blank"
            rel="noreferrer"
            title={r.note}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] bg-bg-soft border border-line text-[11px] text-ink-mute hover:text-accent hover:border-accent/50 transition-colors"
          >
            {r.name} ↗
          </a>
        ))}
      </div>
    </div>
  );
}

/** Compact instruments-by-year sparkline for the cell (no chart dep). */
function YearSpark({ instruments }: { instruments: RegulationInstrument[] }) {
  const t = useT();
  const hist: Record<number, number> = {};
  for (const i of instruments) {
    const m = i.enacted ? String(i.enacted).match(/\b(19|20)\d{2}\b/) : null;
    // Keep the full enactment range — archival laws (pre-1995) belong on the
    // timeline; dropping them collapses early gaps and misreads density.
    if (m) { const y = Number(m[0]); hist[y] = (hist[y] || 0) + 1; }
  }
  const years = Object.keys(hist).map(Number).sort((a, b) => a - b);
  if (years.length < 3) return null;
  const minY = years[0];
  const maxY = years[years.length - 1];
  // Calendar-complete series so bar x-position is proportional to year, not
  // to “years that happen to have an instrument” (equal index spacing).
  const data: { y: number; c: number }[] = [];
  for (let y = minY; y <= maxY; y++) data.push({ y, c: hist[y] || 0 });
  const max = Math.max(...data.map((d) => d.c), 1);
  const H = 28, W = 100, gap = 0.15;
  const bw = Math.max(0.35, (W - gap * (data.length - 1)) / data.length);
  return (
    <div className="mb-3">
      <div className="font-mono text-[10px] uppercase tracking-wider text-ink-dim mb-1">{t("components-blocks-RegulationBlock.instruments_by_year")}</div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full text-accent" style={{ height: H }}>
        {data.map((d, i) => {
          if (d.c === 0) return null;
          const h = (d.c / max) * (H - 1);
          return <rect key={d.y} x={i * (bw + gap)} y={H - h} width={bw} height={h} fill="currentColor" opacity={0.4 + 0.6 * (d.c / max)}><title>{d.y}: {d.c}</title></rect>;
        })}
      </svg>
      <div className="flex justify-between font-mono text-[9px] text-ink-dim mt-0.5">
        <span>{minY}</span><span>{maxY}</span>
      </div>
    </div>
  );
}

const MAX_SHOWN = 8;

export function RegulationBlock({
  parameterSlug,
  geographyId,
}: {
  parameterSlug: string;
  geographyId: string;
}) {
  const t = useT();
  const { lang } = useLang();
  const [cell, setCell] = useState<RegulationCell | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);

  const head = geographyId.split("-")[0];
  const isCountry = /^[A-Z]{3}$/.test(head);
  const externalRefs = isCountry ? externalReferences(parameterSlug, head) : [];

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setCell(null);
    if (!isCountry) {
      setLoading(false);
      return;
    }
    fetchRegulationCell(parameterSlug, geographyId)
      .then((c) => { if (!cancelled) { setCell(c); setLoading(false); } })
      .catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [parameterSlug, geographyId, isCountry]);

  const matrixLink = (
    <a
      href="/gobernanza/regulacion"
      className="font-mono text-[10px] uppercase tracking-wider text-accent hover:text-good"
    >
      {t("components-blocks-RegulationBlock.matriz_link_text")} →
    </a>
  );

  // Regional view (LATAM) — point to the cross-country matrix.
  if (!isCountry) {
    return (
      <Block title={t("components-blocks-RegulationBlock.block_title")} right={matrixLink}>
        <p className="text-xs text-ink-mute">
          {t("components-blocks-RegulationBlock.regional_intro_prefix")}
          <a href="/gobernanza/regulacion" className="text-accent hover:text-good">{t("components-blocks-RegulationBlock.matriz_link_text")}</a>
          {t("components-blocks-RegulationBlock.regional_intro_suffix")}
        </p>
      </Block>
    );
  }

  if (loading) {
    return (
      <Block title={t("components-blocks-RegulationBlock.block_title")}>
        <div className="skeleton w-full" style={{ height: 120 }} />
      </Block>
    );
  }

  // No cell baked for this (pillar × country) — honest coverage gap.
  if (!cell || cell.instrument_count === 0) {
    return (
      <Block
        title={t("components-blocks-RegulationBlock.block_title")}
        right={<StatusDot status="none" />}
      >
        <p className="text-xs text-ink-mute">
          {t("components-blocks-RegulationBlock.empty_state")}
        </p>
        <ExternalRefs refs={externalRefs} />
        <div className="mt-3">{matrixLink}</div>
      </Block>
    );
  }

  // Newest enactment first — a reader scanning "what's in force" wants the
  // recent frame before archival instruments (e.g. 1988 insurance law).
  const ordered = [...cell.instruments].sort((a, b) => {
    const ya = Number(String(a.enacted ?? "").match(/\b(19|20)\d{2}\b/)?.[0] ?? 0);
    const yb = Number(String(b.enacted ?? "").match(/\b(19|20)\d{2}\b/)?.[0] ?? 0);
    return yb - ya;
  });
  const shown = expanded ? ordered : ordered.slice(0, MAX_SHOWN);
  const hidden = ordered.length - shown.length;
  const summary = pickLocalized(cell, "summary", lang);
  const verified = ordered.filter((i) => Boolean(i.url) && !i.synthetic).length;

  return (
    <Block
      title={t("components-blocks-RegulationBlock.block_title")}
      right={
        <span className="inline-flex items-center gap-3">
          <span className="font-mono text-[10px] uppercase tracking-wider text-ink-dim">
            {t(
              cell.instrument_count === 1
                ? "components-blocks-RegulationBlock.instruments_count_one"
                : "components-blocks-RegulationBlock.instruments_count_other",
              { count: cell.instrument_count },
            )}
          </span>
          <StatusDot status={cell.framework_status} />
        </span>
      }
    >
      {summary && (
        <p className="text-[13px] text-ink-mute leading-snug mb-3">{summary}</p>
      )}
      <div className="font-mono text-[10px] uppercase tracking-wider text-ink-dim mb-3">
        {t("components-blocks-RegulationBlock.verified_count", {
          verified,
          total: ordered.length,
        })}
      </div>
      <YearSpark instruments={ordered} />

      {cell.authorities.length > 0 && (
        <div className="mb-3 panel-soft p-3 text-xs">
          <div className="text-ink-dim uppercase tracking-wide font-mono text-[10px] mb-1">{t("components-blocks-RegulationBlock.authority")}</div>
          {cell.authorities.map((a) => (
            <div key={a.name} className="text-ink">
              {a.name}
              {a.url && (
                <>
                  {" · "}
                  <a href={a.url} target="_blank" rel="noreferrer" className="text-accent hover:text-good font-mono text-[10px] uppercase tracking-wider">
                    {t("components-blocks-RegulationBlock.site_link")} ↗
                  </a>
                </>
              )}
              {/* Authority summaries are not in the translated corpus yet (the regulation spec
                  covers the cell summary and instruments[].summary only), so this stays Spanish
                  for now rather than pretending to localize. */}
              {a.summary && <p className="text-ink-mute mt-0.5 leading-5">{a.summary}</p>}
            </div>
          ))}
        </div>
      )}

      <ul>
        {shown.map((i) => <InstrumentRow key={i.id} i={i} />)}
      </ul>

      <div className="mt-3 flex items-center justify-between">
        {hidden > 0 ? (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="font-mono text-[10px] uppercase tracking-wider text-ink-dim hover:text-ink"
          >
            {t("components-blocks-RegulationBlock.show_more", { count: hidden })}
          </button>
        ) : <span />}
        {matrixLink}
      </div>

      {cell.sources.length > 0 && (
        <div className="mt-3 pt-3 border-t border-line/60 font-mono text-[10px] uppercase tracking-wider text-ink-dim">
          {t("components-blocks-RegulationBlock.sources_label")}{" "}
          {cell.sources.map((s, idx) => (
            <span key={s.key}>
              {s.url ? (
                <a href={s.url} target="_blank" rel="noreferrer" className="text-ink-mute hover:text-accent">{s.name}</a>
              ) : (
                <span className="text-ink-mute">{s.name}</span>
              )}
              {idx < cell.sources.length - 1 ? " · " : ""}
            </span>
          ))}
        </div>
      )}

      <ExternalRefs refs={externalRefs} />
    </Block>
  );
}
