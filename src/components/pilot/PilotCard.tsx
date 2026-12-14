import { Link } from "@tanstack/react-router";
import { fmtUsd } from "@/lib/pilot-engine";
import { paramBySlug } from "@/data/parameters";
import { useT, useLang } from "@/i18n/I18nProvider";
import { countryName, paramAbbrev } from "@/lib/localize-geo";
import { pilotName, pilotPitchParts } from "@/lib/pilot-i18n";
import { investmentTier, tierMeta, type InvestmentTier } from "@/lib/investment-stage";
import { fieldStatusLabelKey, isFieldStatus } from "@/lib/pilot-stage";
import type { FieldStatus } from "@/types/pilot";
import { usePilotCompareStore } from "@/store/pilotCompareStore";
import { OutcomeImpactBlock } from "./OutcomeImpactBlock";

export interface PilotOutcomeLink {
  /** Localized label for the indicator this pilot moves (e.g. "Mortalidad infantil"). */
  indicator_label: string;
  indicator_label_en?: string;
  indicator_label_pt?: string;
  /** Baseline value for the indicator in the pilot's primary country. */
  baseline_value: number;
  baseline_unit: string;          // "/1k", "%", "años", "/100k", etc.
  baseline_year: number;
  baseline_cite: string;          // citation_id from research/sources
  /** Projected end value at horizon (signed: lower or higher than baseline). */
  horizon_value: number;
  horizon_year: number;
  /** Signed % change from baseline → horizon (e.g., -2.5 for a 2.5% reduction). */
  delta_pct: number;
  /** Whether a decrease in the indicator is the desired direction (mortality, etc.). */
  direction: "lower-is-better" | "higher-is-better";
  /** Single freeform precondition phrase to qualify the projection. */
  coverage_condition: string;
  coverage_condition_en?: string;
  coverage_condition_pt?: string;
  /** Peer benchmark anchoring the projection (label + cite). */
  benchmark_label: string;
  benchmark_cite: string;
  /** Optional uncertainty band — populated when available. */
  delta_p10_pct?: number;
  delta_p90_pct?: number;
  /** Optional structured dependency chain — surfaced in expand/tooltip later. */
  dependency_chain?: string[];
}

export interface PilotIndexEntry {
  slug: string;
  name_es: string;
  name_en?: string;
  name_pt?: string;
  pitch_es: string;
  pitch_en?: string;
  pitch_pt?: string;
  parameter_primary: string;
  parameter_tags: string[];
  country_primary_iso3: string;
  country_alternates_iso3: string[];
  owner: string;
  /** Lossy re-encoding of `field_status`; retired from the /pilotos UI. */
  maturity: "concept" | "mvp" | "scaling";
  /** $/$$/$$$ rollup of capex cut at different thresholds than the ticket bands; not read here. */
  capital_tier: "low" | "medium" | "high";
  readiness: "12mo" | "24mo" | "36mo";
  time_to_first_impact_months: number;
  capex_base_usd: number;
  impact_unit: string;
  impact_base: number;
  decision_maker_count: number;
  /** Optional — when present, the card renders the outcome-impact line
      (indicator baseline → horizon value with peer benchmark). This was
      declared and documented here but never rendered; the block only existed
      on the PilotsForParam micro-cards. Now wired below. */
  outcome_link?: PilotOutcomeLink;
  /** Extensions. Optional — chips hide when absent. */
  field_status?: FieldStatus;
  real_or_designed?: "real" | "designed";
  source_url_count?: number;
}

/**
 * Readiness is a data status, so it wears the status tokens (STYLE_GUIDE §1,
 * anti-pattern 12), never the brand accent: ready → --good, in development →
 * --warn, concept → --ink-3. Kept here rather than in investment-stage.ts's
 * tierMeta, whose accent-coloured `tone`/`accentVar` other surfaces still read.
 */
export const TIER_STATUS_VAR: Record<InvestmentTier, string> = {
  "investment-ready": "var(--good)",
  "in-development": "var(--warn)",
  concept: "var(--ink-3)",
};

const TIER_STATUS_TONE: Record<InvestmentTier, string> = {
  "investment-ready": "text-[var(--good)] border-[var(--good)]",
  "in-development": "text-[var(--warn)] border-[var(--warn)]",
  concept: "text-[var(--ink-3)] border-[var(--hairline)]",
};

const READINESS_LABEL: Record<string, string> = { "12mo": "12 m", "24mo": "24 m", "36mo": "36 m" };

export function PilotCard({ p }: { p: PilotIndexEntry }) {
  const t = useT();
  const { lang } = useLang();
  const param = paramBySlug(p.parameter_primary);
  const pitch = pilotPitchParts(p, lang);
  const compareSlugs = usePilotCompareStore((s) => s.slugs);
  const toggleCompare = usePilotCompareStore((s) => s.toggle);
  const inCompare = compareSlugs.includes(p.slug);
  const tier = investmentTier(p);
  const tm = tierMeta(tier);

  const stage: FieldStatus | null = isFieldStatus(p.field_status) ? p.field_status : null;
  const provenanceTitle =
    p.real_or_designed === "real"
      ? t("components-pilot-PilotCard.real_title", { n: p.source_url_count ?? 0 })
      : p.real_or_designed === "designed"
        ? t("components-pilot-PilotCard.designed_title")
        : "";

  return (
    <div className="relative group">
      <Link
        to="/pilotos/$slug"
        params={{ slug: p.slug }}
        className="tap-bounce block bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 hover:border-[var(--accent)]/60 hover:bg-[var(--paper-2)] transition-colors"
      >
        <div className="flex items-start justify-between gap-2 mb-2 pr-7">
          <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)]">
            <span className="text-[var(--accent)]">{param?.icon ?? "○"}</span>
            <span>{paramAbbrev(p.parameter_primary, lang)}</span>
          </div>
          <span
            className="text-[10px] font-mono text-[var(--ink-3)]"
            title={countryName(p.country_primary_iso3, lang)}
          >
            {p.country_primary_iso3}
          </span>
        </div>
        {/* One status mark per card (design review #5). It used to be three —
            tier chip, real/designed chip and field-status chip — so a designed
            pilot read DISEÑADO twice, and all three wore the brand accent, which
            STYLE_GUIDE §1 reserves for interaction. Now: the canonical
            field_status label, prefixed by the tier glyph the catalog summary
            and filters use, coloured by the tier's data-status token. The tier
            name and the real/designed provenance move into the tooltip and an
            sr-only prefix, so nothing is lost, only de-duplicated. */}
        <div className="mb-2">
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] font-mono uppercase tracking-wider rounded-[2px] border ${TIER_STATUS_TONE[tier]}`}
            title={[t(tm.labelKey), provenanceTitle].filter(Boolean).join(" · ")}
          >
            <span aria-hidden>{tm.glyph}</span>
            <span className="sr-only">{t(tm.labelKey)} · </span>
            {stage ? t(fieldStatusLabelKey(stage)) : t(tm.labelKey)}
          </span>
        </div>
        <h3 className="text-[var(--ink)] text-sm leading-snug mb-2 group-hover:text-[var(--accent-2)] transition-colors line-clamp-2">
          {pilotName(p, lang)}
        </h3>
        {/* Lead sentence only — the full spec lives on the detail hero as chips.
            Keeps the card grid scannable instead of three lines of buried prose. */}
        <p className="text-[var(--ink-2)] text-xs leading-snug mb-3 line-clamp-2">
          {pitch.lead}
        </p>
        {/* Capex and time-to-deploy only. "Madurez" restated the stage chip above
            through a lossier vocabulary and "Capital" restated the capex through a
            coarser one — both retired. */}
        {/* Outcome-impact line: which indicator this pilot moves, from a cited
            baseline to a horizon value, anchored on a peer benchmark. Hidden
            when the record carries no outcome_link. */}
        {p.outcome_link ? (
          <OutcomeImpactBlock link={p.outcome_link} lang={lang} t={t} />
        ) : null}
        <div className="grid grid-cols-2 gap-1 pt-2 border-t border-[var(--hairline-2)] text-[10px] font-mono">
          <Stat label={t("pilots.card.capex")} value={fmtUsd(p.capex_base_usd).replace("US$", "")} />
          <Stat label={t("pilots.card.ready")} value={READINESS_LABEL[p.readiness]} />
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 text-[10px] font-mono text-[var(--ink-3)]">
          {/* Named counterparts only. The count used to read 5 on 334 of 337 cards
              because the generator filled the roster with a fixed template literal;
              a chip that never varies is not a finding. */}
          {p.decision_maker_count > 0 ? (
            <span>{t("pilots.card.decisores", { n: p.decision_maker_count })}</span>
          ) : (
            <span />
          )}
          <span className="text-[var(--accent-2)]">{t("pilots.card.tags", { n: p.parameter_tags?.length ?? 0 })}</span>
        </div>
      </Link>
      {/* Tap-target wrapper extends hit area to 44×44 on mobile while the
          visible chip stays 20×20 (density). The wrapper is anchored top-right
          and centers its visible inner glyph; offset chosen so the chip sits
          roughly where it used to (top-3 right-3). */}
      <button
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleCompare(p.slug); }}
        aria-pressed={inCompare}
        title={inCompare ? t("pilots.compare.remove") : t("pilots.compare.add")}
        aria-label={inCompare ? t("pilots.compare.remove") : t("pilots.compare.add")}
        className="tap-target absolute top-0 right-0 -mr-1 -mt-1"
      >
        <span
          aria-hidden
          className={`w-5 h-5 rounded-[2px] border text-[10px] font-mono leading-[18px] text-center transition-colors flex items-center justify-center ${
            inCompare
              ? "bg-[var(--accent)] border-[var(--accent)] text-[var(--paper)]"
              : "border-[var(--hairline)] text-[var(--ink-3)] group-hover:border-[var(--accent)]/60"
          }`}
        >
          {inCompare ? "✓" : "+"}
        </span>
      </button>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider">{label}</div>
      <div className="text-[var(--ink)] text-xs">{value}</div>
    </div>
  );
}
