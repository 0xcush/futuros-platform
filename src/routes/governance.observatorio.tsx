import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { GovernanceNav } from "@/components/governance/GovernanceNav";
import { TopNav } from "@/components/TopNav";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { countryName, pickLocalized } from "@/lib/localize-geo";
import { useMetricL10n } from "@/lib/metric-l10n";
import { MiniLineChart } from "@/components/MiniLineChart";
import { Traced } from "@/components/Traced";
import {
  loadResilience,
  scoreTone,
  trajectoryMeta,
  confidenceMeta,
  type ResilienceData,
  type GeoResilience,
  type SubIndex,
  type Contributing,
} from "@/lib/democracy-index";
import {
  EconomicFreedomPanel,
  EconomicFreedomRanking,
  useEconomicFreedom,
} from "@/components/democracy/EconomicFreedom";
import { PressFreedomPanel } from "@/components/democracy/PressFreedom";
import { DigitalFreedomPanel, OpenGovPanel, HumanFreedomPanel } from "@/components/democracy/FreedomPanels";
import { DeriveAutoritariaView } from "@/components/democracy/AutoritariaDrift";

type View = "ranking" | "retrocesos" | "deriva" | "libertad" | "explorador";

interface Search {
  country?: string;
  view?: View;
  sub?: string;
}

// Sub-indices ship `label_es`/`label_en` (no `label_pt` yet); pickLocalized keys
// off a bare base, so remap before resolving. PT falls back to ES.
function subLabel(s: { label_es: string; label_en?: string }, lang: Lang): string {
  return pickLocalized({ label: s.label_es, label_en: s.label_en }, "label", lang);
}

// ── small primitives ─────────────────────────────────────────────────────

function ScoreBar({ score, width = 120 }: { score: number | null; width?: number | string }) {
  const pct = score == null ? 0 : Math.max(0, Math.min(100, score));
  return (
    <div className="relative h-1.5 rounded-full bg-[var(--hairline)]" style={{ width: width ?? "100%" }}>
      <div
        className="absolute inset-y-0 left-0 rounded-full"
        style={{ width: `${pct}%`, backgroundColor: scoreTone(score) }}
      />
    </div>
  );
}

function TrajTag({ traj }: { traj: GeoResilience["trajectory"] }) {
  const t = useT();
  const m = trajectoryMeta(traj);
  return (
    <span
      className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider"
      style={{ color: m.color }}
    >
      <span>{m.glyph}</span>
      {t(m.labelKey)}
    </span>
  );
}

function DeltaTag({ delta }: { delta: number | null }) {
  if (delta == null) return <span className="text-[var(--ink-3)] font-mono text-[11px]">—</span>;
  const color = delta > 0.5 ? "var(--good)" : delta < -0.5 ? "var(--bad)" : "var(--ink-2)";
  const sign = delta > 0 ? "+" : "";
  return (
    <span className="font-mono text-[11px]" style={{ color }}>
      {sign}
      {delta.toFixed(1)}
    </span>
  );
}

// ── regional summary strip ───────────────────────────────────────────────

function RegionalStrip({ data }: { data: ResilienceData }) {
  const t = useT();
  const { lang } = useLang();
  const r = data.regional;
  const cell = "flex flex-col gap-1 px-4 py-3 border-r border-[var(--hairline)] last:border-r-0";
  const label = "font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]";
  const val = "text-2xl font-light tabular-nums";
  return (
    <div className="grid grid-cols-2 md:grid-cols-5 border border-[var(--hairline)] rounded-lg bg-[var(--bg-soft)] mb-8">
      <div className={cell}>
        <span className={label}>{t("routes-governance-observatorio.strip_median")}</span>
        <span className={val} style={{ color: scoreTone(r.median) }}>
          {r.median ?? "—"}
        </span>
        <span className="text-[11px] text-[var(--ink-3)]">{t("routes-governance-observatorio.strip_scale")}</span>
      </div>
      <div className={cell}>
        <span className={label}>{t("routes-governance-observatorio.strip_backsliding")}</span>
        <span className={val} style={{ color: "var(--bad)" }}>
          {r.n_retroceso}
        </span>
        <span className="text-[11px] text-[var(--ink-3)]">{t("routes-governance-observatorio.strip_of_25")}</span>
      </div>
      <div className={cell}>
        <span className={label}>{t("routes-governance-observatorio.strip_improving")}</span>
        <span className={val} style={{ color: "var(--good)" }}>
          {r.n_mejora}
        </span>
        <span className="text-[11px] text-[var(--ink-3)]">{t("routes-governance-observatorio.strip_last_5y")}</span>
      </div>
      <div className={cell}>
        <span className={label}>{t("routes-governance-observatorio.strip_most_resilient")}</span>
        <span className={val} style={{ color: "var(--good)" }}>
          {r.best ? countryName(r.best, lang) || r.best : "—"}
        </span>
        <span className="text-[11px] text-[var(--ink-3)]">
          {t("routes-governance-observatorio.ird")} {r.best ? data.geographies[r.best]?.composite : "—"}
        </span>
      </div>
      <div className={cell}>
        <span className={label}>{t("routes-governance-observatorio.strip_least_resilient")}</span>
        <span className={val} style={{ color: "var(--bad)" }}>
          {r.worst ? countryName(r.worst, lang) || r.worst : "—"}
        </span>
        <span className="text-[11px] text-[var(--ink-3)]">
          {t("routes-governance-observatorio.ird")} {r.worst ? data.geographies[r.worst]?.composite : "—"}
        </span>
      </div>
    </div>
  );
}

// ── ranking table ────────────────────────────────────────────────────────

type SortKey = "composite" | "delta_5y" | "estado_derecho" | "anticorrupcion" | "integridad_democratica";

function RankingTable({
  data,
  onOpen,
}: {
  data: ResilienceData;
  onOpen: (iso: string) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const [sort, setSort] = useState<SortKey>("composite");
  const subKeys = data.subindices.map((s) => s.key);

  const rows = useMemo(() => {
    const geos = Object.keys(data.geographies).filter((g) => data.geographies[g].composite != null);
    const val = (g: string): number => {
      const d = data.geographies[g];
      if (sort === "composite") return d.composite ?? -1;
      if (sort === "delta_5y") return d.delta_5y ?? -999;
      return d.subindices[sort]?.score ?? -1;
    };
    return geos.sort((a, b) => val(b) - val(a));
  }, [data, sort]);

  const th = (key: SortKey, label: string, help?: string) => (
    <button
      onClick={() => setSort(key)}
      title={help}
      className={`font-mono text-[10px] uppercase tracking-[0.14em] transition-colors ${
        sort === key ? "text-[var(--accent)]" : "text-[var(--ink-3)] hover:text-[var(--ink)]"
      }`}
    >
      {label}
      {sort === key ? " ↓" : ""}
    </button>
  );

  return (
    <div className="overflow-x-auto -mx-6 px-6">
      <table className="w-full min-w-[820px] border-collapse">
        <thead>
          <tr className="border-b border-[var(--hairline)]">
            <th className="text-left py-2 pr-3 w-8 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
              #
            </th>
            <th className="text-left py-2 pr-3 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
              {t("routes-governance-observatorio.col_country")}
            </th>
            <th className="text-left py-2 px-3">{th("composite", t("routes-governance-observatorio.ird"))}</th>
            <th className="text-right py-2 px-3">{th("delta_5y", t("routes-governance-observatorio.col_delta_5y"))}</th>
            <th className="text-right py-2 px-3 hidden md:table-cell">
              {th("estado_derecho", t("routes-governance-observatorio.col_rule_of_law"), t("routes-governance-observatorio.col_rule_of_law_help"))}
            </th>
            <th className="text-right py-2 px-3 hidden md:table-cell">
              {th("anticorrupcion", t("routes-governance-observatorio.col_anticorruption"), t("routes-governance-observatorio.col_anticorruption_help"))}
            </th>
            <th className="text-right py-2 px-3 hidden lg:table-cell">
              {th("integridad_democratica", t("routes-governance-observatorio.col_dem_integrity"), t("routes-governance-observatorio.col_dem_integrity_help"))}
            </th>
            <th className="text-left py-2 pl-3 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
              {t("routes-governance-observatorio.col_trajectory")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((iso, i) => {
            const d = data.geographies[iso];
            const name = countryName(iso, lang) || iso;
            const cm = confidenceMeta(d.confidence);
            return (
              <tr
                key={iso}
                onClick={() => onOpen(iso)}
                className="border-b border-[var(--hairline-2)] cursor-pointer hover:bg-[var(--bg-soft)] transition-colors"
              >
                <td className="py-2.5 pr-3 font-mono text-[11px] text-[var(--ink-3)] tabular-nums">
                  {i + 1}
                </td>
                <td className="py-2.5 pr-3">
                  <span className="text-[var(--ink)] text-sm">{name}</span>
                  {d.confidence !== "alta" && (
                    <span
                      className="ml-2 inline-block w-1.5 h-1.5 rounded-full align-middle"
                      style={{ backgroundColor: cm.color }}
                      title={t(cm.labelKey)}
                    />
                  )}
                </td>
                <td className="py-2.5 px-3">
                  <div className="flex items-center gap-2">
                    <span
                      className="tabular-nums text-sm w-8"
                      style={{ color: scoreTone(d.composite) }}
                    >
                      {d.composite}
                    </span>
                    <ScoreBar score={d.composite} width={90} />
                  </div>
                </td>
                <td className="py-2.5 px-3 text-right">
                  <DeltaTag delta={d.delta_5y} />
                </td>
                {subKeys.map((k) =>
                  k === "estado_derecho" || k === "anticorrupcion" || k === "integridad_democratica" ? (
                    <td
                      key={k}
                      className={`py-2.5 px-3 text-right tabular-nums text-[13px] ${
                        k === "integridad_democratica" ? "hidden lg:table-cell" : "hidden md:table-cell"
                      }`}
                      style={{ color: scoreTone(d.subindices[k]?.score ?? null) }}
                    >
                      {d.subindices[k]?.score ?? "—"}
                    </td>
                  ) : null,
                )}
                <td className="py-2.5 pl-3">
                  <TrajTag traj={d.trajectory} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── contributing indicator row (fully cited) ─────────────────────────────

function ContribRow({ c, iso }: { c: Contributing; iso: string }) {
  // resilience.json carries canonical ES indicator labels/units only; the metrics
  // registry supplies label_en/label_pt + unit_en/unit_pt for every id here.
  const l10n = useMetricL10n();
  const { label, unit } = l10n(c.id, c.label, c.unit ?? "");
  return (
    <div className="flex items-center gap-3 py-1.5 border-b border-[var(--hairline-2)] last:border-0">
      <div className="w-10 text-right tabular-nums text-[13px]" style={{ color: scoreTone(c.normalized) }}>
        {c.normalized}
      </div>
      <ScoreBar score={c.normalized} width={64} />
      <div className="flex-1 min-w-0">
        <div className="text-[13px] text-[var(--ink)] truncate">{label}</div>
        <div className="font-mono text-[10px] text-[var(--ink-3)] truncate">{c.source}</div>
      </div>
      <div className="text-right shrink-0">
        {c.citation_id ? (
          <Traced
            value={c.value}
            unit={c.unit === undefined ? undefined : unit}
            geography={iso}
            year={c.year}
            cite={c.citation_id}
            label={label}
          />
        ) : (
          <span className="tabular-nums text-[13px] text-[var(--ink-2)]">
            {c.value.toFixed(2)}
          </span>
        )}
      </div>
    </div>
  );
}

// ── sub-index card ───────────────────────────────────────────────────────

function SubIndexCard({
  sub,
  iso,
  isBinding,
}: {
  sub: SubIndex;
  iso: string;
  isBinding: boolean;
}) {
  const t = useT();
  const { lang } = useLang();
  const [open, setOpen] = useState(false);
  const label = subLabel(sub, lang);
  return (
    <div
      className="border rounded-lg p-4"
      style={{
        borderColor: isBinding ? "var(--warn)" : "var(--hairline)",
        backgroundColor: isBinding ? "var(--warn-soft)" : "transparent",
      }}
    >
      <div className="flex items-start justify-between gap-2 mb-2">
        <div>
          <div className="text-sm text-[var(--ink)] leading-snug">{label}</div>
          <div className="text-[11px] text-[var(--ink-3)] leading-snug mt-0.5">{sub.blurb_es}</div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-2xl font-light tabular-nums" style={{ color: scoreTone(sub.score) }}>
            {sub.score ?? "—"}
          </div>
          <DeltaTag delta={sub.delta_5y} />
        </div>
      </div>
      {sub.series.length > 1 && (
        <MiniLineChart
          values={sub.series}
          width={280}
          height={36}
          color={scoreTone(sub.score)}
          ariaLabel={t("routes-governance-observatorio.series_aria", { label })}
        />
      )}
      <div className="flex items-center justify-between mt-2">
        <span className="font-mono text-[10px] text-[var(--ink-3)]">
          {sub.coverage.observed}/{sub.coverage.expected} {t("routes-governance-observatorio.indicators")}
          {isBinding && <span style={{ color: "var(--warn)" }}> · {t("routes-governance-observatorio.active_constraint")}</span>}
        </span>
        <button
          onClick={() => setOpen((o) => !o)}
          className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent)] hover:underline"
        >
          {open ? t("routes-governance-observatorio.hide") : t("routes-governance-observatorio.view_indicators")}
        </button>
      </div>
      {open && (
        <div className="mt-2 pt-2 border-t border-[var(--hairline)]">
          {sub.contributing.map((c) => (
            <ContribRow key={c.id} c={c} iso={iso} />
          ))}
        </div>
      )}
    </div>
  );
}

// ── AI & democracy strip (frontier dimension, qualitative) ───────────────

type AIStatus = "none" | "draft" | "proposed" | "in-effect" | "partial";
interface AIBlock { status: AIStatus; summary?: string; law_name?: string; name?: string }
interface AIGovCountry {
  data_protection: AIBlock;
  national_ai_strategy: AIBlock;
  ai_law: AIBlock;
  sandbox: AIBlock;
  authority: { exists: boolean; name?: string };
}
const AI_TONE: Record<AIStatus, string> = {
  none: "var(--ink-3)",
  draft: "var(--warn)",
  proposed: "var(--warn)",
  partial: "var(--ink-2)",
  "in-effect": "var(--accent)",
};
const AI_STATUS_KEY: Record<AIStatus, string> = {
  none: "routes-governance-observatorio.ai_status_none",
  draft: "routes-governance-observatorio.ai_status_draft",
  proposed: "routes-governance-observatorio.ai_status_proposed",
  partial: "routes-governance-observatorio.ai_status_partial",
  "in-effect": "routes-governance-observatorio.ai_status_in_effect",
};

function AIDemocracyStrip({ iso }: { iso: string }) {
  const t = useT();
  const [c, setC] = useState<AIGovCountry | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    setC(null);
    setMissing(false);
    fetch(`/data/ai-governance/${iso}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setC)
      .catch(() => setMissing(true));
  }, [iso]);
  if (missing) return null;
  const items: [string, AIBlock | undefined][] = c
    ? [
        [t("routes-governance-observatorio.ai_data_protection"), c.data_protection],
        [t("routes-governance-observatorio.ai_national_strategy"), c.national_ai_strategy],
        [t("routes-governance-observatorio.ai_law"), c.ai_law],
        [t("routes-governance-observatorio.ai_sandbox"), c.sandbox],
      ]
    : [];
  return (
    <div className="mt-6 border border-[var(--hairline)] rounded-lg p-4">
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--cite)]">
          {t("routes-governance-observatorio.ai_strip_title")}
        </span>
        <a
          href="/gobernanza/ia"
          className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent)] hover:underline"
        >
          {t("routes-governance-observatorio.ai_view_governance")}
        </a>
      </div>
      <p className="text-[11px] text-[var(--ink-3)] mb-3 max-w-2xl">
        {t("routes-governance-observatorio.ai_strip_desc")}
      </p>
      {!c ? (
        <div className="text-[var(--ink-3)] text-[12px] animate-pulse">{t("routes-governance-observatorio.loading")}</div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {items.map(([label, b]) => (
            <div key={label} className="flex flex-col gap-1">
              <span className="text-[11px] text-[var(--ink-2)] leading-snug">{label}</span>
              <span
                className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider"
                style={{ color: AI_TONE[b?.status ?? "none"] }}
              >
                <span
                  className="inline-block w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: AI_TONE[b?.status ?? "none"] }}
                />
                {t(AI_STATUS_KEY[b?.status ?? "none"])}
              </span>
            </div>
          ))}
          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-[var(--ink-2)] leading-snug">{t("routes-governance-observatorio.ai_authority")}</span>
            <span
              className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider"
              style={{ color: c.authority?.exists ? "var(--accent)" : "var(--ink-3)" }}
            >
              <span
                className="inline-block w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: c.authority?.exists ? "var(--accent)" : "var(--ink-3)" }}
              />
              {c.authority?.exists ? t("routes-governance-observatorio.ai_authority_exists") : t("routes-governance-observatorio.ai_authority_none")}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

// ── fiscal transparency (Open Budget Survey) ─────────────────────────────

interface OBSDim { label_es: string; value: number; year: number; series: { year: number; value: number }[]; delta: number | null }
interface OBSGeo { obi: OBSDim | null; oversight: OBSDim | null; participation: OBSDim | null; latest_year: number; source_url: string }
interface OBSData { geographies: Record<string, OBSGeo>; regional: { obi_median: number | null }; coverage: string }
let _obs: OBSData | null = null;

function FiscalTransparencyPanel({ iso }: { iso: string }) {
  const t = useT();
  const { lang } = useLang();
  const [obs, setObs] = useState<OBSData | null>(_obs);
  useEffect(() => {
    if (_obs) { setObs(_obs); return; }
    fetch("/data/democracy/open-budget.json")
      .then((r) => r.json())
      .then((d: OBSData) => { _obs = d; setObs(d); })
      .catch(() => setObs(null));
  }, []);
  const g = obs?.geographies[iso];
  const dims: [string, OBSDim | null, string][] = g
    ? [
        ["obi", g.obi, t("routes-governance-observatorio.fiscal_dim_obi")],
        ["oversight", g.oversight, t("routes-governance-observatorio.fiscal_dim_oversight")],
        ["participation", g.participation, t("routes-governance-observatorio.fiscal_dim_participation")],
      ]
    : [];
  return (
    <div className="mt-4 border border-[var(--hairline)] rounded-lg p-4">
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent-2)]">
          {t("routes-governance-observatorio.fiscal_title")}
        </span>
        {g && (
          <a
            href={g.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent)] hover:underline"
          >
            IBP {g.latest_year} ↗
          </a>
        )}
      </div>
      <p className="text-[11px] text-[var(--ink-3)] mb-3 max-w-2xl">
        {t("routes-governance-observatorio.fiscal_desc")}
      </p>
      {!obs ? (
        <div className="text-[var(--ink-3)] text-[12px] animate-pulse">{t("routes-governance-observatorio.loading_ellipsis")}</div>
      ) : !g ? (
        <div className="text-[12px] text-[var(--ink-3)]">
          {t("routes-governance-observatorio.fiscal_not_evaluated", { name: countryName(iso, lang) || iso })}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-4">
          {dims.map(([key, d, short]) =>
            d ? (
              <div key={key} className="flex flex-col gap-1">
                <span className="text-[11px] text-[var(--ink-2)] leading-snug">{short}</span>
                <div className="flex items-baseline gap-2">
                  <span className="text-xl font-light tabular-nums" style={{ color: scoreTone(d.value) }}>
                    <Traced
                      value={d.value}
                      geography={iso}
                      year={d.year}
                      cite={`ibp-${key}-${iso.toLowerCase()}-${d.year}`}
                      label={d.label_es}
                    />
                  </span>
                  {d.delta != null && <DeltaTag delta={d.delta} />}
                </div>
                {d.series.length > 1 && (
                  <MiniLineChart
                    values={d.series.map((p) => ({ year: p.year, score: p.value }))}
                    width={140}
                    height={28}
                    color={scoreTone(d.value)}
                    ariaLabel={t("routes-governance-observatorio.fiscal_series_aria", { label: short })}
                  />
                )}
              </div>
            ) : (
              <div key={key} className="flex flex-col gap-1">
                <span className="text-[11px] text-[var(--ink-2)] leading-snug">{short}</span>
                <span className="text-[var(--ink-3)] text-sm">—</span>
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
}

// ── country detail ───────────────────────────────────────────────────────

function CountryDetail({
  iso,
  data,
  onClose,
}: {
  iso: string;
  data: ResilienceData;
  onClose: () => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const d = data.geographies[iso];
  const ef = useEconomicFreedom();
  const name = countryName(iso, lang) || iso;
  // Guard BEFORE dereferencing: an invalid ?country= param (typo'd or stale deep
  // link) is not in the 25-geo map, and confidenceMeta/trajectoryMeta would throw.
  if (!d) {
    return (
      <button
        onClick={onClose}
        className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] hover:text-[var(--ink)]"
      >
        {t("routes-governance-observatorio.back_to_ranking")}
      </button>
    );
  }
  const cm = confidenceMeta(d.confidence);
  const tm = trajectoryMeta(d.trajectory);
  return (
    <div>
      <button
        onClick={onClose}
        className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] hover:text-[var(--ink)] mb-4"
      >
        {t("routes-governance-observatorio.back_to_ranking")}
      </button>
      <div className="flex flex-wrap items-end gap-6 mb-6">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--ink-3)] mb-1">
            {t("routes-governance-observatorio.ird_full")}
          </div>
          <div className="flex items-end gap-3">
            <span className="text-5xl font-extralight tabular-nums" style={{ color: scoreTone(d.composite) }}>
              {d.composite}
            </span>
            <span className="text-lg text-[var(--ink-2)] mb-1">{name}</span>
          </div>
        </div>
        <div className="flex flex-col gap-1 mb-1">
          <TrajTag traj={d.trajectory} />
          <span className="font-mono text-[10px]" style={{ color: cm.color }}>
            ● {t(cm.labelKey)} ({d.coverage.observed}/{d.coverage.expected})
          </span>
        </div>
        {d.composite_series.length > 1 && (
          <div className="mb-1">
            <MiniLineChart
              values={d.composite_series}
              width={200}
              height={44}
              color={scoreTone(d.composite)}
              ariaLabel={t("routes-governance-observatorio.trajectory_aria", { name })}
            />
            <div className="font-mono text-[10px] text-[var(--ink-3)] mt-0.5">
              {t("routes-governance-observatorio.delta_footer", {
                min: data.year_min,
                latest: d.latest_year ?? "—",
                d5: d.delta_5y ?? "—",
                d10: d.delta_10y ?? "—",
              })}
            </div>
          </div>
        )}
      </div>

      {d.binding_constraint && (
        <div className="mb-5 text-[13px] text-[var(--ink-2)] leading-relaxed max-w-2xl">
          {t("routes-governance-observatorio.binding_prefix")}{" "}
          {/* binding_constraint carries only label_es; its sub-index def has label_en. */}
          <span style={{ color: "var(--warn)" }}>
            {subLabel(
              data.subindices.find((s) => s.key === d.binding_constraint!.subindex_key) ?? d.binding_constraint!,
              lang,
            )}
          </span>{" "}
          {t("routes-governance-observatorio.binding_suffix", {
            score: d.binding_constraint.score,
            name,
          })}
        </div>
      )}

      <div className="grid md:grid-cols-3 gap-3">
        {data.subindices.map((sd) => (
          <SubIndexCard
            key={sd.key}
            sub={d.subindices[sd.key]}
            iso={iso}
            isBinding={d.binding_constraint?.subindex_key === sd.key}
          />
        ))}
      </div>

      <EconomicFreedomPanel iso={iso} data={ef} />
      <HumanFreedomPanel iso={iso} />
      <FiscalTransparencyPanel iso={iso} />
      <OpenGovPanel iso={iso} />
      <PressFreedomPanel iso={iso} />
      <DigitalFreedomPanel iso={iso} />
      <AIDemocracyStrip iso={iso} />
    </div>
  );
}

// ── backsliding board ────────────────────────────────────────────────────

function BackslidingBoard({ data, onOpen }: { data: ResilienceData; onOpen: (iso: string) => void }) {
  const t = useT();
  const { lang } = useLang();
  const l10n = useMetricL10n();
  const rows = data.backsliding.filter((b) => (b.delta_5y ?? 0) < 0);
  return (
    <div>
      <p className="text-[13px] text-[var(--ink-2)] max-w-2xl mb-5 leading-relaxed">
        {t("routes-governance-observatorio.backsliding_desc")}
      </p>
      <div className="space-y-1.5">
        {rows.map((b) => {
          const name = countryName(b.geo, lang) || b.geo;
          const w = b.worst_indicator;
          return (
            <button
              key={b.geo}
              onClick={() => onOpen(b.geo)}
              className="w-full text-left flex items-center gap-4 py-2.5 px-3 rounded-md border border-[var(--hairline)] hover:bg-[var(--bg-soft)] transition-colors"
            >
              <span className="tabular-nums text-lg font-light w-8 text-right" style={{ color: "var(--bad)" }}>
                {b.delta_5y}
              </span>
              <div className="w-24 shrink-0">
                <div className="text-sm text-[var(--ink)]">{name}</div>
                <div className="font-mono text-[10px] text-[var(--ink-3)]">{t("routes-governance-observatorio.ird")} {b.composite}</div>
              </div>
              {w && (
                <div className="flex-1 min-w-0 text-[12px] text-[var(--ink-2)] truncate">
                  <span style={{ color: "var(--bad)" }}>▼ {w.delta}</span>{" "}
                  {l10n(w.id, w.label, "").label}{" "}
                  <span className="text-[var(--ink-3)] font-mono text-[10px]">
                    · {w.source} · {w.from_year}→{w.to_year}
                  </span>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── sub-index explorer ───────────────────────────────────────────────────

function Explorer({
  data,
  activeSub,
  onSub,
  onOpen,
}: {
  data: ResilienceData;
  activeSub: string;
  onSub: (k: string) => void;
  onOpen: (iso: string) => void;
}) {
  const { lang } = useLang();
  const def = data.subindices.find((s) => s.key === activeSub) ?? data.subindices[0];
  const rows = useMemo(() => {
    return Object.keys(data.geographies)
      .filter((g) => data.geographies[g].subindices[def.key]?.score != null)
      .sort(
        (a, b) =>
          (data.geographies[b].subindices[def.key].score ?? 0) -
          (data.geographies[a].subindices[def.key].score ?? 0),
      );
  }, [data, def.key]);

  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-5">
        {data.subindices.map((s) => (
          <button
            key={s.key}
            onClick={() => onSub(s.key)}
            className={`font-mono text-[11px] px-3 py-1.5 rounded-full border transition-colors ${
              s.key === def.key
                ? "border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)]"
                : "border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--ink)]"
            }`}
          >
            {subLabel(s, lang)}
          </button>
        ))}
      </div>
      <p className="text-[12px] text-[var(--ink-3)] max-w-2xl mb-4">{def.blurb_es}</p>
      <div className="space-y-0.5">
        {rows.map((iso, i) => {
          const s = data.geographies[iso].subindices[def.key];
          const name = countryName(iso, lang) || iso;
          return (
            <button
              key={iso}
              onClick={() => onOpen(iso)}
              className="w-full flex items-center gap-3 py-1.5 hover:bg-[var(--bg-soft)] rounded transition-colors"
            >
              <span className="w-6 text-right font-mono text-[10px] text-[var(--ink-3)]">{i + 1}</span>
              <span className="w-28 text-left text-[13px] text-[var(--ink)] truncate">{name}</span>
              <span className="w-9 text-right tabular-nums text-[13px]" style={{ color: scoreTone(s.score) }}>
                {s.score}
              </span>
              <div className="flex-1">
                <ScoreBar score={s.score} width="100%" />
              </div>
              <span className="w-14 text-right">
                <DeltaTag delta={s.delta_5y} />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── economic-freedom ranking view (hook wrapper) ─────────────────────────

function EconomicFreedomRankingView({ onOpen }: { onOpen: (iso: string) => void }) {
  const ef = useEconomicFreedom();
  return <EconomicFreedomRanking data={ef} onOpen={onOpen} />;
}

// ── page ─────────────────────────────────────────────────────────────────

export function ObservatorioPage() {
  const t = useT();
  const { lang } = useLang();
  const search = useSearch({ strict: false }) as Search;
  const navigate = useNavigate();
  const [data, setData] = useState<ResilienceData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    loadResilience().then(setData).catch((e) => setErr(String(e)));
  }, []);

  const view: View = search.view ?? "ranking";
  const country = search.country;
  const sub = search.sub ?? "estado_derecho";

  const setSearch = (next: Partial<Search>) =>
    navigate({ to: ".", search: (prev: Search) => ({ ...prev, ...next }), replace: false });

  const openCountry = (iso: string) => setSearch({ country: iso });
  const closeCountry = () => setSearch({ country: undefined });
  const setView = (v: View) => setSearch({ view: v, country: undefined });

  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav crumb={`${t("nav.governance")} · ${t("routes-governance-observatorio.crumb_observatorio")}`} />
      <GovernanceNav />

      <main className="max-w-[1400px] mx-auto px-6 py-8 pb-24 md:pb-12 w-full">
        <header className="mb-6 max-w-3xl">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3">
            {t("routes-governance-observatorio.page_eyebrow")}
          </p>
          <h1 className="text-2xl md:text-3xl font-light text-[var(--ink)] leading-tight mb-3">
            {t("routes-governance-observatorio.page_title")}
          </h1>
          <p className="text-[14px] text-[var(--ink-2)] leading-relaxed">
            {t("routes-governance-observatorio.page_intro")}
          </p>
        </header>

        {err && <div className="text-[var(--bad)] text-sm">{t("routes-governance-observatorio.error_loading", { err })}</div>}
        {!data && !err && <div className="text-[var(--ink-3)] text-sm animate-pulse">{t("routes-governance-observatorio.loading_index")}</div>}

        {data && (
          <>
            {!country && <RegionalStrip data={data} />}

            {!country && (
              // Same shape as GovernanceNav's tab strip: six buttons that do not
              // fit a phone. Measured at 390px before this, the last two tabs
              // ("Libertad económica", "Explorador") ran to x=441 and x=553 with
              // no scrolling ancestor, so they widened the document to 553 and
              // dragged the page sideways. `w-max` on the row keeps the buttons
              // at their natural width inside the scroller rather than letting
              // them squeeze.
              <div
                className="flex items-center gap-1 mb-6 border-b border-[var(--hairline)] overflow-x-auto"
                style={{ WebkitOverflowScrolling: "touch" }}
              >
              <div className="flex items-center gap-1 w-max">
                {(
                  [
                    ["ranking", t("routes-governance-observatorio.tab_ranking")],
                    ["retrocesos", t("routes-governance-observatorio.tab_backsliding")],
                    ["deriva", t("routes-governance-observatorio.tab_autoritarian_drift")],
                    ["libertad", t("routes-governance-observatorio.tab_economic_freedom")],
                    ["explorador", t("routes-governance-observatorio.tab_explorer")],
                  ] as [View, string][]
                ).map(([v, label]) => (
                  <button
                    key={v}
                    onClick={() => setView(v)}
                    className={`px-3 h-9 font-mono text-[11px] uppercase tracking-[0.14em] border-b-2 transition-colors ${
                      view === v
                        ? "border-[var(--accent)] text-[var(--ink)]"
                        : "border-transparent text-[var(--ink-3)] hover:text-[var(--ink)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              </div>
            )}

            {country ? (
              <CountryDetail iso={country} data={data} onClose={closeCountry} />
            ) : view === "ranking" ? (
              <RankingTable data={data} onOpen={openCountry} />
            ) : view === "retrocesos" ? (
              <BackslidingBoard data={data} onOpen={openCountry} />
            ) : view === "deriva" ? (
              <DeriveAutoritariaView onOpen={openCountry} />
            ) : view === "libertad" ? (
              <EconomicFreedomRankingView onOpen={openCountry} />
            ) : (
              <Explorer data={data} activeSub={sub} onSub={(k) => setSearch({ sub: k })} onOpen={openCountry} />
            )}

            <footer className="mt-10 pt-4 border-t border-[var(--hairline)] max-w-3xl">
              <a
                href="/gobernanza/observatorio/metodologia"
                className="inline-block mb-2 font-mono text-[10px] uppercase tracking-wider text-[var(--accent)] hover:underline"
              >
                {t("routes-governance-observatorio.methodology_link")}
              </a>
              <p className="font-mono text-[10px] text-[var(--ink-3)] leading-relaxed">
                {t("routes-governance-observatorio.footer_method", {
                  method: data.method,
                  date: new Date(data.generated_at).toLocaleDateString(lang),
                })}
              </p>
            </footer>
          </>
        )}
      </main>
    </div>
  );
}
