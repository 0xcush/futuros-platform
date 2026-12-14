import { countryByIso } from "@/data/geographies";
import { MiniLineChart } from "@/components/MiniLineChart";
import { Traced } from "@/components/Traced";
import { scoreTone } from "@/lib/democracy-index";
import { useT } from "@/i18n/I18nProvider";
import { useDigitalFreedom, useHumanFreedom, useOpenGov } from "@/lib/queries";

// ── Digital freedom (V-Dem Digital Society Project) ──────────────────────

interface DFSub { key: string; label_es: string; desc_es?: string; raw: number; score: number }
interface DFGeo { iso: string; latest_year: number; composite: number; sub_scores: DFSub[]; series?: { year: number; score: number }[] }

export function DigitalFreedomPanel({ iso }: { iso: string }) {
  const t = useT();
  const { data: d } = useDigitalFreedom();
  const g = (d?.countries as DFGeo[] | undefined)?.find((c) => c.iso === iso);
  return (
    <div className="mt-4 border border-[var(--hairline)] rounded-lg p-4">
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--cite)]">{t("components-democracy-FreedomPanels.digital_label")}</span>
        {g && <span className="font-mono text-[10px] text-[var(--ink-3)]">DSP {g.latest_year}</span>}
      </div>
      <p className="text-[11px] text-[var(--ink-3)] mb-3 max-w-2xl">
        {t("components-democracy-FreedomPanels.digital_desc")}
      </p>
      {!d ? <div className="text-[var(--ink-3)] text-[12px] animate-pulse">{t("components-democracy-FreedomPanels.loading")}</div>
        : !g ? <div className="text-[12px] text-[var(--ink-3)]">{t("components-democracy-FreedomPanels.digital_not_in", { country: countryByIso(iso)?.name ?? iso })}</div>
        : (
          <div className="flex flex-col md:flex-row md:items-center gap-5">
            <div className="shrink-0">
              <div className="text-3xl font-extralight tabular-nums" style={{ color: scoreTone(g.composite) }}>
                <Traced value={g.composite} geography={iso} year={g.latest_year} cite={`vdem-dsp-${iso.toLowerCase()}`} label={t("components-democracy-FreedomPanels.digital_traced_label")} />
              </div>
              <div className="font-mono text-[10px] text-[var(--ink-3)]">{t("components-democracy-FreedomPanels.digital_caption")}</div>
              {g.series && g.series.length > 1 && (
                <MiniLineChart values={g.series} width={150} height={30} color={scoreTone(g.composite)} ariaLabel={t("components-democracy-FreedomPanels.digital_series_aria")} />
              )}
            </div>
            <div className="flex-1 grid grid-cols-2 gap-x-4 gap-y-1.5">
              {g.sub_scores.map((s) => (
                <div key={s.key} className="flex items-center justify-between gap-2 text-[11px]" title={s.desc_es}>
                  <span className="text-[var(--ink-2)] truncate">{s.label_es}</span>
                  <span className="tabular-nums shrink-0" style={{ color: scoreTone(s.score) }}>{s.score}</span>
                </div>
              ))}
            </div>
          </div>
        )}
    </div>
  );
}

// ── Open Government (OGP) ─────────────────────────────────────────────────

interface OGPTheme { theme: string; count: number }
interface OGPGeo {
  iso3: string; is_member: boolean; url?: string;
  total_commitments?: number; action_plans?: number; latest_plan_year?: number;
  themes?: OGPTheme[]; irm_completion?: { completion_rate?: number } | null;
}

export function OpenGovPanel({ iso }: { iso: string }) {
  const t = useT();
  const { data: d } = useOpenGov();
  const g = (d?.countries as OGPGeo[] | undefined)?.find((c) => c.iso3 === iso);
  return (
    <div className="mt-4 border border-[var(--hairline)] rounded-lg p-4">
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent-2)]">{t("components-democracy-FreedomPanels.opengov_label")}</span>
        {g?.is_member && g.url && (
          <a href={g.url} target="_blank" rel="noopener noreferrer" className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent)] hover:underline">OGP ↗</a>
        )}
      </div>
      <p className="text-[11px] text-[var(--ink-3)] mb-3 max-w-2xl">
        {t("components-democracy-FreedomPanels.opengov_desc")}
      </p>
      {!d ? <div className="text-[var(--ink-3)] text-[12px] animate-pulse">{t("components-democracy-FreedomPanels.loading")}</div>
        : !g || !g.is_member ? <div className="text-[12px] text-[var(--ink-3)]">{t("components-democracy-FreedomPanels.opengov_not_member", { country: countryByIso(iso)?.name ?? iso })}</div>
        : (
          <div className="flex flex-wrap items-start gap-6">
            <div className="flex gap-5">
              <div>
                <div className="text-2xl font-light tabular-nums text-[var(--ink)]">
                  <Traced value={g.total_commitments ?? 0} geography={iso} cite={`ogp-${iso.toLowerCase()}`} label={t("components-democracy-FreedomPanels.opengov_commitments_label")} />
                </div>
                <div className="font-mono text-[10px] text-[var(--ink-3)]">{t("components-democracy-FreedomPanels.opengov_commitments_plans", { plans: g.action_plans ?? 0 })}</div>
              </div>
              {g.irm_completion?.completion_rate != null && (
                <div>
                  <div className="text-2xl font-light tabular-nums" style={{ color: scoreTone(g.irm_completion.completion_rate * 100) }}>
                    {Math.round(g.irm_completion.completion_rate * 100)}%
                  </div>
                  <div className="font-mono text-[10px] text-[var(--ink-3)]">{t("components-democracy-FreedomPanels.opengov_irm")}</div>
                </div>
              )}
              <div>
                <div className="text-2xl font-light tabular-nums text-[var(--ink-2)]">{g.latest_plan_year}</div>
                <div className="font-mono text-[10px] text-[var(--ink-3)]">{t("components-democracy-FreedomPanels.opengov_latest_plan")}</div>
              </div>
            </div>
            {g.themes && g.themes.length > 0 && (
              <div className="flex-1 min-w-[220px]">
                <div className="font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)] mb-1">{t("components-democracy-FreedomPanels.opengov_by_theme")}</div>
                <div className="flex flex-wrap gap-1.5">
                  {g.themes.slice(0, 6).map((t) => (
                    <span key={t.theme} className="font-mono text-[10px] px-2 py-0.5 rounded-full border border-[var(--hairline)] text-[var(--ink-2)]">
                      {t.theme} <span className="text-[var(--accent)]">{t.count}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
    </div>
  );
}

// ── Human Freedom Index (Cato/Fraser) ────────────────────────────────────

interface HFIGeo { iso3: string; human_freedom: number; personal_freedom: number; economic_freedom: number; sound_money: number; legal_system_property_rights: number; citation: string; year: number }
const tone10 = (v: number | null | undefined) => (v == null ? "var(--ink-3)" : scoreTone(v * 10));

export function HumanFreedomPanel({ iso }: { iso: string }) {
  const t = useT();
  const { data: d } = useHumanFreedom();
  const g = d?.countries[iso] as HFIGeo | undefined;
  const metrics: [keyof HFIGeo, string, boolean][] = [
    ["personal_freedom", t("components-democracy-FreedomPanels.metric_personal"), false],
    ["economic_freedom", t("components-democracy-FreedomPanels.metric_economic"), false],
    ["sound_money", t("components-democracy-FreedomPanels.metric_sound_money"), true],
    ["legal_system_property_rights", t("components-democracy-FreedomPanels.metric_legal"), false],
  ];
  return (
    <div className="mt-4 border border-[var(--hairline)] rounded-lg p-4">
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--warn)]">{t("components-democracy-FreedomPanels.hfi_label")}</span>
        {g && <span className="font-mono text-[10px] text-[var(--ink-3)]">HFI {d?.data_vintage_year}</span>}
      </div>
      <p className="text-[11px] text-[var(--ink-3)] mb-3 max-w-2xl">
        {t("components-democracy-FreedomPanels.hfi_desc")}
      </p>
      {!d ? <div className="text-[var(--ink-3)] text-[12px] animate-pulse">{t("components-democracy-FreedomPanels.loading")}</div>
        : !g ? <div className="text-[12px] text-[var(--ink-3)]">{t("components-democracy-FreedomPanels.hfi_not_in", { country: countryByIso(iso)?.name ?? iso })}</div>
        : (
          <div className="flex flex-wrap items-end gap-6">
            <div>
              <div className="text-3xl font-extralight tabular-nums" style={{ color: tone10(g.human_freedom) }}>
                <Traced value={g.human_freedom} geography={iso} year={g.year} cite={g.citation} label={t("components-democracy-FreedomPanels.hfi_traced_label")} />
              </div>
              <div className="font-mono text-[10px] text-[var(--ink-3)]">{t("components-democracy-FreedomPanels.hfi_caption")}</div>
            </div>
            <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 gap-3">
              {metrics.map(([k, label, hi]) => (
                <div key={k} className="flex flex-col gap-0.5 px-2 py-1 rounded" style={{ backgroundColor: hi ? "var(--warn-soft)" : "transparent" }}>
                  <span className="text-[10px] text-[var(--ink-2)] leading-tight">{label}</span>
                  <span className="tabular-nums text-sm" style={{ color: tone10(g[k] as number) }}>
                    <Traced value={g[k] as number} geography={iso} year={g.year} cite={g.citation} label={label} />
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
    </div>
  );
}
