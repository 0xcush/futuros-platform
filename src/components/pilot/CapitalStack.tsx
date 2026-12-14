import { useEffect, useMemo, useState } from "react";
import type {
  FinancingInstrumentIndexEntry,
  FinancingInstrumentType,
} from "@/types/financing-instrument";
import { useFinancingInstrumentsIndex } from "@/lib/queries";
import { fmtUsd } from "@/lib/pilot-engine";
import { useT } from "@/i18n/I18nProvider";

/**
 * Capital stack — the DFI / blended-finance lens on a pilot's financing.
 *
 * The Sankey above shows where money flows; this answers the question an
 * investment committee actually asks: who takes first loss, and what tranche
 * is open to private, returns-seeking capital? It re-reads the live slider
 * shares (multilateral / sovereign / private) and splits them into two roles:
 *
 *   • Catalytic / first-loss — multilateral + sovereign capital, plus
 *     grant / concessional / guarantee / blended instruments. De-risks the deal.
 *   • Senior / commercial    — the private share, anchored by equity /
 *     commercial-loan instruments. This is the tranche an LP can write.
 *
 * Tranches are indicative (derived from the configured structure + instrument
 * type), explicitly not an offer — the note says so.
 */

const CATALYTIC_TYPES = new Set<FinancingInstrumentType>([
  "grant",
  "concessional-loan",
  "guarantee",
  "blended",
]);

const TYPE_LABEL_KEY: Record<string, string> = {
  grant: "type_grant",
  "concessional-loan": "type_concessional_loan",
  blended: "type_blended",
  guarantee: "type_guarantee",
  equity: "type_equity",
  "commercial-loan": "type_commercial_loan",
};

export function CapitalStack({
  dfiShare,
  privShare,
  pubShare,
  instrumentSlugs,
  parameterSlug,
  capex,
}: {
  dfiShare: number;
  privShare: number;
  pubShare: number;
  instrumentSlugs?: string[];
  parameterSlug: string;
  capex: number;
}) {
  const t = useT();
  const { data: index } = useFinancingInstrumentsIndex();
  const [resolved, setResolved] = useState<FinancingInstrumentIndexEntry[]>([]);

  // Mirror FinancingInstruments' resolution: explicit slugs first, else a
  // sector + ticket heuristic against the 50-instrument catalog.
  useEffect(() => {
    if (!index) { setResolved([]); return; }
    if (instrumentSlugs && instrumentSlugs.length > 0) {
      const set = new Set(instrumentSlugs);
      setResolved(index.filter((i) => set.has(i.slug)));
    } else {
      setResolved(
        index
          .filter((i) => i.sectors.includes(parameterSlug) || i.sectors.includes("cross-cutting"))
          .filter((i) => capex >= i.ticket_min_usd * 0.5 && capex <= i.ticket_max_usd * 1.5)
          .slice(0, 8),
      );
    }
  }, [index, instrumentSlugs, parameterSlug, capex]);

  const catalyticPct = Math.round(dfiShare + pubShare);
  const seniorPct = Math.max(0, 100 - catalyticPct);

  const { catalyticInstr, seniorInstr } = useMemo(() => {
    const catalyticInstr = resolved.filter((i) => CATALYTIC_TYPES.has(i.type));
    const seniorInstr = resolved.filter((i) => !CATALYTIC_TYPES.has(i.type));
    return { catalyticInstr, seniorInstr };
  }, [resolved]);

  const sources = [
    { label: t("pilots.capstack.multilateral"), pct: Math.round(dfiShare), role: "catalytic" as const },
    { label: t("pilots.capstack.public"), pct: Math.round(pubShare), role: "catalytic" as const },
    { label: t("pilots.capstack.private"), pct: Math.round(privShare), role: "senior" as const },
  ].filter((s) => s.pct > 0);

  // Indicative tranche sizes in USD, from capex × share.
  const catalyticUsd = capex * (catalyticPct / 100);
  const seniorUsd = capex * (seniorPct / 100);

  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 md:p-5">
      <header className="mb-3">
        <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)]">
          {t("pilots.section.capital_stack")}
        </h3>
        <p className="text-[11px] text-[var(--ink-3)] mt-1 leading-snug">
          {t("pilots.capstack.subtitle")}
        </p>
      </header>

      {/* Stacked tranche bar */}
      <div className="flex h-8 rounded-[2px] overflow-hidden border border-[var(--hairline-2)] mb-2">
        {catalyticPct > 0 && (
          <div
            className="flex items-center justify-center text-[10px] font-mono text-[var(--paper)] tabular-nums"
            style={{ width: `${catalyticPct}%`, background: "var(--series-1)" }}
            title={t("pilots.capstack.catalytic")}
          >
            {catalyticPct >= 12 ? `${catalyticPct}%` : ""}
          </div>
        )}
        {seniorPct > 0 && (
          <div
            className="flex items-center justify-center text-[10px] font-mono text-[var(--paper)] tabular-nums"
            style={{ width: `${seniorPct}%`, background: "var(--series-2)" }}
            title={t("pilots.capstack.senior")}
          >
            {seniorPct >= 12 ? `${seniorPct}%` : ""}
          </div>
        )}
      </div>

      {/* Two role columns */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
        <RoleColumn
          accent="var(--series-1)"
          title={t("pilots.capstack.catalytic")}
          tagline={t("pilots.capstack.first_loss")}
          pct={catalyticPct}
          usd={catalyticUsd}
          sources={sources.filter((s) => s.role === "catalytic")}
          instruments={catalyticInstr}
          anchoredLabel={t("pilots.capstack.anchored_by")}
        />
        <RoleColumn
          accent="var(--series-2)"
          title={t("pilots.capstack.senior")}
          tagline={t("pilots.capstack.private_open")}
          pct={seniorPct}
          usd={seniorUsd}
          sources={sources.filter((s) => s.role === "senior")}
          instruments={seniorInstr}
          anchoredLabel={t("pilots.capstack.anchored_by")}
        />
      </div>

      <p className="text-[10px] font-mono text-[var(--ink-3)] mt-3 leading-snug">
        {t("pilots.capstack.note")}
      </p>
    </section>
  );
}

function RoleColumn({
  accent,
  title,
  tagline,
  pct,
  usd,
  sources,
  instruments,
  anchoredLabel,
}: {
  accent: string;
  title: string;
  tagline: string;
  pct: number;
  usd: number;
  sources: { label: string; pct: number }[];
  instruments: FinancingInstrumentIndexEntry[];
  anchoredLabel: string;
}) {
  const t = useT();
  return (
    <div className="border-l-2 pl-3" style={{ borderColor: accent }}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-mono text-[10px] uppercase tracking-wider" style={{ color: accent }}>
          {title}
        </span>
        <span className="font-mono text-sm text-[var(--ink)] tabular-nums">{pct}%</span>
      </div>
      <div className="text-[10px] text-[var(--ink-3)] mb-1.5">
        {tagline} · {fmtUsd(usd)}
      </div>
      {sources.length > 0 && (
        <ul className="space-y-0.5 mb-2">
          {sources.map((s) => (
            <li key={s.label} className="flex items-center justify-between text-[11px] text-[var(--ink-2)]">
              <span>{s.label}</span>
              <span className="font-mono text-[var(--ink-3)] tabular-nums">{s.pct}%</span>
            </li>
          ))}
        </ul>
      )}
      {instruments.length > 0 && (
        <div>
          <div className="text-[9px] font-mono uppercase tracking-wider text-[var(--ink-3)] mb-1">
            {anchoredLabel}
          </div>
          <div className="flex flex-wrap gap-1">
            {instruments.slice(0, 4).map((i) => (
              <a
                key={i.slug}
                href={i.application_url}
                target="_blank"
                rel="noopener noreferrer"
                title={`${i.issuer} · ${i.ticket_range_label}`}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/60 hover:text-[var(--accent-2)] transition-colors"
              >
                {i.issuer}
                <span className="text-[var(--ink-3)]">
                  ·{" "}
                  {TYPE_LABEL_KEY[i.type]
                    ? t(`components-pilot-CapitalStack.${TYPE_LABEL_KEY[i.type]}`)
                    : i.type}
                </span>
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
