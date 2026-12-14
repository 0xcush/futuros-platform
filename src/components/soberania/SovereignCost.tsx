import type { ReactNode } from "react";
import type { Lang } from "@/i18n/I18nProvider";
import { useLang, useT } from "@/i18n/I18nProvider";
import {
  investmentCase,
  paramAt,
  type Benchmarks,
  type Bilingual,
  type CostCountry,
  type CostParams,
  type CostResult,
  type CostStudy,
  type Instrument,
  type RegionalResult,
  TIERS,
  type TierId,
} from "@/lib/sovereign-cost-model";

const NUM_LOCALE: Record<Lang, string> = { es: "es", en: "en-US", pt: "pt-BR" };

const LINE_ORDER = ["computo", "centros_datos", "energia", "conectividad", "datos", "modelos", "talento", "gobernanza", "seguridad"] as const;
const LAYER_ORDER = [...LINE_ORDER, "financiamiento"] as const;

const FACTS: { key: string; i18n: string; kind: "n" | "pct" | "usd_mwh" | "pflops" }[] = [
  { key: "submarine_cables", i18n: "fact_cables", kind: "n" },
  { key: "ixps", i18n: "fact_ixps", kind: "n" },
  { key: "industrial_tariff_usd_mwh", i18n: "fact_tariff", kind: "usd_mwh" },
  { key: "itu_gci_2024_score", i18n: "fact_gci", kind: "n" },
  { key: "oxford_ai_readiness_score", i18n: "fact_oxford", kind: "n" },
  { key: "ilia_score", i18n: "fact_ilia", kind: "n" },
  { key: "sovereign_gpu_count", i18n: "fact_gpus", kind: "n" },
  { key: "dc_operational_mw", i18n: "fact_dc", kind: "n" },
  { key: "public_hpc_pflops", i18n: "fact_hpc", kind: "pflops" },
  { key: "public_debt_pct_gdp", i18n: "fact_debt", kind: "pct" },
  { key: "renewable_share_pct", i18n: "fact_renew", kind: "pct" },
  { key: "internet_users_pct", i18n: "fact_internet", kind: "pct" },
];

const STATUS_KEY: Record<string, string> = {
  adopted: "status_adopted",
  in_preparation: "status_in_preparation",
  none: "status_none",
  enacted: "status_enacted",
  bill: "status_bill",
  comprehensive: "status_comprehensive",
  partial: "status_partial",
};

export function countryName(c: CostCountry, lang: Lang): string {
  if (lang === "en" && c.name_en) return c.name_en;
  return c.name_es;
}

export function textOf(b: Bilingual | undefined, lang: Lang): string {
  if (!b) return "";
  return lang === "en" ? b.en : b.es;
}

export function money(n: number, lang: Lang): string {
  const loc = NUM_LOCALE[lang];
  const sign = n < 0 ? "−" : "";
  const a = Math.abs(n);
  if (a >= 1e9) {
    const v = (a / 1e9).toLocaleString(loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return lang === "en" ? `${sign}US$${v}bn` : `${sign}US$${v} mil millones`;
  }
  if (a >= 1e6) {
    const v = (a / 1e6).toLocaleString(loc, { maximumFractionDigits: 0 });
    return `${sign}US$${v} M`;
  }
  return `${sign}US$${a.toLocaleString(loc, { maximumFractionDigits: 0 })}`;
}

function pct(n: number, lang: Lang): string {
  return `${n.toLocaleString(NUM_LOCALE[lang], { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

function pctSmart(n: number, lang: Lang): string {
  const a = Math.abs(n);
  const digits = a >= 10 ? 1 : a >= 0.1 ? 2 : 3;
  return `${n.toLocaleString(NUM_LOCALE[lang], { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
}

function Ext({ href, children }: { href?: string | null; children: ReactNode }) {
  if (!href || !/^https?:\/\//.test(href)) return <>{children}</>;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-accent hover:underline">
      {children}
    </a>
  );
}

function AutoText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s)]+)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("http") ? (
          <Ext key={i} href={p.replace(/[.,;]+$/, "")}>{p}</Ext>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

export function TierSwitch({ tier, onChange }: { tier: TierId; onChange: (t: TierId) => void }) {
  const t = useT();
  return (
    <div className="panel-soft p-4 mb-5">
      <div className="kicker text-ink-dim mb-2">{t("routes-soberania-computo.tier_label")}</div>
      <div className="flex flex-wrap gap-2 mb-3">
        {TIERS.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            className={`px-3 py-1.5 text-xs rounded-[2px] border ${tier === id ? "border-accent text-accent bg-accent/10" : "border-line text-ink-mute hover:text-ink"}`}
          >
            {t(`routes-soberania-computo.tier_${id}`)}
          </button>
        ))}
      </div>
      <p className="text-xs text-ink-mute leading-relaxed">{t(`routes-soberania-computo.tier_${tier}_hint`)}</p>
    </div>
  );
}

export function PeerRow({ study }: { study: CostStudy }) {
  const t = useT();
  const { lang } = useLang();
  if (!study.peers?.length) return null;
  return (
    <div className="mb-5">
      <div className="kicker text-ink-dim mb-2">{t("routes-soberania-computo.peers_label")}</div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {study.peers.map((p) => (
          <span key={textOf(p.label, lang)} className="text-xs text-ink-mute">
            <span className="font-mono text-ink">{p.v.toLocaleString(NUM_LOCALE[lang], { maximumFractionDigits: 0 })}</span>
            {" · "}{textOf(p.label, lang)}
          </span>
        ))}
      </div>
    </div>
  );
}

function statusLabel(status: string | undefined, t: (k: string) => string): string {
  if (!status) return t("routes-soberania-computo.missing");
  const key = STATUS_KEY[status];
  return key ? t(`routes-soberania-computo.${key}`) : status;
}

function InstrumentLine({ label, item }: { label: string; item?: Instrument }) {
  const t = useT();
  if (!item) return null;
  const name = item.name || item.authority || item.detail;
  return (
    <div className="text-xs text-ink-mute">
      <span className="text-ink-dim">{label}</span>
      {" · "}
      <span className="text-ink">{statusLabel(item.status, t)}</span>
      {name ? <> · <Ext href={item.url}>{name}</Ext></> : item.url ? <> · <Ext href={item.url}>{item.url}</Ext></> : null}
      {item.year ? <span className="font-mono text-ink-dim"> · {item.year}</span> : null}
    </div>
  );
}

function factText(kind: (typeof FACTS)[number]["kind"], value: number, lang: Lang): string {
  const loc = NUM_LOCALE[lang];
  if (kind === "pct") return `${value.toLocaleString(loc, { maximumFractionDigits: 1 })}%`;
  if (kind === "usd_mwh") return `US$${Math.round(value).toLocaleString(loc)}/MWh`;
  if (kind === "pflops") return value.toLocaleString(loc, { maximumFractionDigits: 2 });
  return value >= 100 ? Math.round(value).toLocaleString(loc) : value.toLocaleString(loc, { maximumFractionDigits: 1 });
}

export function CostPanel({ country, result, params, benchmarks }: {
  country: CostCountry
  result: CostResult
  params: CostParams
  benchmarks?: Benchmarks
}) {
  const t = useT();
  const { lang } = useLang();
  const noteLang = lang === "en" ? "en" : "es";
  const maxCapex = Math.max(1, ...LINE_ORDER.map((k) => result.lines[k]?.capex ?? 0));
  const layers = new Map((country.layer_maturity ?? []).map((l) => [l.layer, l]));
  const summary = lang === "en" ? country.summary_en : country.summary_es;
  const bindings = lang === "en" ? country.binding_constraints_en : country.binding_constraints_es;
  const assets = lang === "en" ? country.strategic_assets_en : country.strategic_assets_es;
  const q = country.qualitative;

  return (
    <div className="space-y-5 pt-5 border-t border-line">
      <div className="kicker text-ink-dim">{t("routes-soberania-computo.cost_kicker")}</div>
      {country.profile_pass ? (
        <p className="text-[11px] text-ink-dim leading-relaxed">{t("routes-soberania-computo.numeric_backbone")}</p>
      ) : null}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Kpi label={t("routes-soberania-computo.capex")} value={money(result.capex, lang)} />
        <Kpi label={t("routes-soberania-computo.annual_gdp")} value={pct(result.pct_gdp_annual, lang)} />
        <Kpi label={t("routes-soberania-computo.per_capita")} value={`US$${Math.round(result.usd_per_capita_annual).toLocaleString(NUM_LOCALE[lang])}`} />
        <Kpi label={t("routes-soberania-computo.rate")} value={pct(result.rate * 100, lang)} />
        <Kpi label={t("routes-soberania-computo.gpus")} value={Math.round(result.gpus_target).toLocaleString(NUM_LOCALE[lang])} />
        <Kpi label={t("routes-soberania-computo.it_mw")} value={result.it_mw.toLocaleString(NUM_LOCALE[lang], { maximumFractionDigits: 1 })} />
      </div>

      {benchmarks ? <DecisionPanel country={country} result={result} params={params} benchmarks={benchmarks} /> : null}

      <div className="panel-soft p-4 space-y-3">
        <div className="kicker text-ink-dim">{t("routes-soberania-computo.lines_label")}</div>
        {LINE_ORDER.map((k) => {
          const line = result.lines[k];
          if (!line) return null;
          return (
            <div key={k}>
              <div className="grid grid-cols-[1fr_auto] gap-x-3 items-baseline">
                <span className="text-xs text-ink">{t(`routes-soberania-computo.line_${k}`)}</span>
                <span className="font-mono text-[11px] tabular-nums text-ink">{money(line.capex, lang)}</span>
              </div>
              <div className="h-1.5 bg-bg-soft rounded-[2px] overflow-hidden mt-1">
                <div className="h-full bg-accent/80 rounded-[2px]" style={{ width: `${Math.max(2, (line.capex / maxCapex) * 100)}%` }} />
              </div>
              {line.notes.map((n, i) => (
                <p key={i} className="text-[11px] text-ink-dim leading-relaxed mt-0.5">{n[noteLang]}</p>
              ))}
            </div>
          );
        })}
        <p className="text-[11px] text-ink-dim leading-relaxed">{t("routes-soberania-computo.dc_note")}</p>
      </div>

      <div className="panel-soft p-4">
        <div className="kicker text-ink-dim mb-3">{t("routes-soberania-computo.layers_label")}</div>
        <ul className="space-y-2">
          {LAYER_ORDER.map((k) => {
            const layer = layers.get(k);
            if (!layer) return null;
            const rationale = lang === "en" ? layer.rationale_en : layer.rationale_es;
            return (
              <li key={k} className="grid grid-cols-[1fr_auto] gap-x-3 items-baseline">
                <div className="min-w-0">
                  <div className="text-xs text-ink-mute">{t(`routes-soberania-computo.line_${k}`)}</div>
                  {rationale ? <p className="text-[11px] text-ink-dim leading-relaxed">{rationale}</p> : null}
                </div>
                <span className="font-mono text-xs tabular-nums text-ink">{Number.isInteger(layer.score) ? layer.score : layer.score.toFixed(1)}<span className="text-ink-dim">/5</span></span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="panel-soft p-4">
        <div className="kicker text-ink-dim mb-3">{t("routes-soberania-computo.facts_label")}</div>
        <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5">
          {FACTS.map((f) => {
            const field = country.inputs[f.key];
            const missing = !field || typeof field.value !== "number" || !isFinite(field.value);
            return (
              <li key={f.key} className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-ink-mute truncate">{t(`routes-soberania-computo.${f.i18n}`)}</span>
                <span className="font-mono tabular-nums text-ink whitespace-nowrap">
                  {missing ? (
                    <span className="text-ink-dim">{t("routes-soberania-computo.missing")}</span>
                  ) : (
                    <Ext href={field?.source_url}>{factText(f.kind, field!.value as number, lang)}</Ext>
                  )}
                  {field?.year ? <span className="text-ink-dim ml-1.5 text-[9px]">{field.year}</span> : null}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="text-[11px] text-ink-dim leading-relaxed mt-3">{t("routes-soberania-computo.gpu_rule")}</p>
      </div>

      {summary ? (
        <div>
          <div className="kicker text-ink-dim mb-1">{t("routes-soberania-computo.summary_label")}</div>
          <p className="text-sm text-ink-mute leading-relaxed">{summary}</p>
        </div>
      ) : null}

      <div className="space-y-1">
        <InstrumentLine label={t("routes-soberania-computo.strategy")} item={q?.ai_strategy} />
        <InstrumentLine label={t("routes-soberania-computo.law")} item={q?.ai_law} />
        <InstrumentLine label={t("routes-soberania-computo.dpa")} item={q?.data_protection} />
      </div>

      {bindings && bindings.length > 0 ? (
        <div>
          <div className="kicker text-ink-dim mb-1">{t("routes-soberania-computo.binding_study")}</div>
          <ul className="list-disc pl-4 space-y-1">
            {bindings.map((b) => <li key={b} className="text-xs text-ink-mute leading-relaxed">{b}</li>)}
          </ul>
        </div>
      ) : null}

      {assets && assets.length > 0 ? (
        <div>
          <div className="kicker text-ink-dim mb-1">{t("routes-soberania-computo.assets_label")}</div>
          <ul className="list-disc pl-4 space-y-1">
            {assets.map((b) => <li key={b} className="text-xs text-ink-mute leading-relaxed">{b}</li>)}
          </ul>
        </div>
      ) : null}

      {q?.key_projects && q.key_projects.length > 0 ? (
        <div>
          <div className="kicker text-ink-dim mb-1">{t("routes-soberania-computo.projects_label")}</div>
          <ul className="space-y-1.5">
            {q.key_projects.map((p) => (
              <li key={`${p.name}-${p.year}`} className="text-xs text-ink-mute">
                <Ext href={p.source_url}>{p.name}</Ext>
                {p.status ? <span className="text-ink-dim"> · {p.status}</span> : null}
                {p.size ? <span className="text-ink-dim"> · {p.size}</span> : null}
                {p.year ? <span className="font-mono text-ink-dim"> · {p.year}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <StringList label={t("routes-soberania-computo.hpc_label")} items={q?.public_hpc_systems} />
      <StringList label={t("routes-soberania-computo.cloud_label")} items={q?.hyperscaler_presence} />
      <StringList label={t("routes-soberania-computo.models_label")} items={q?.national_llm_efforts} />

      <details className="panel-soft p-4">
        <summary className="cursor-pointer text-sm text-ink-mute hover:text-ink">{t("routes-soberania-computo.more_label")}</summary>
        <div className="space-y-3 mt-3">
          <Prose label={t("routes-soberania-computo.geo_label")} text={q?.geopolitical_exposure} />
          <Prose label={t("routes-soberania-computo.local_label")} text={q?.data_localization} />
          <Prose label={t("routes-soberania-computo.minerals_label")} text={q?.critical_minerals} />
          <Prose label={t("routes-soberania-computo.chips_label")} text={q?.semiconductor_assets} />
          <Prose label={t("routes-soberania-computo.languages_label")} text={q?.indigenous_languages_note} />
          {country.sources && country.sources.length > 0 ? (
            <div>
              <div className="kicker text-ink-dim mb-1">{t("routes-soberania-computo.sources_label", { n: country.sources.length })}</div>
              <ul className="space-y-1">
                {country.sources.map((s) => (
                  <li key={s.url || s.name} className="text-xs">
                    <Ext href={s.url}>{s.name || s.url}</Ext>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </details>
    </div>
  );
}

function DecisionPanel({ country, result, params, benchmarks }: {
  country: CostCountry
  result: CostResult
  params: CostParams
  benchmarks: Benchmarks
}) {
  const t = useT();
  const { lang } = useLang();
  const c = investmentCase(country, result, params, benchmarks);
  const bps = Math.round(c.spreadBps).toLocaleString(NUM_LOCALE[lang]);
  const rows: { key: string; label: ReactNode; value: string }[] = [];
  const add = (key: string, label: string, value: number | null, href?: string) => {
    if (value == null) return;
    rows.push({ key, label: href ? <Ext href={href}>{label}</Ext> : label, value: pctSmart(value, lang) });
  };
  add("exp", t("routes-soberania-computo.decision_of_expenditure", { year: String(c.expenditureYear ?? "") }), c.expenditurePct, c.expenditureUrl);
  add("rev", t("routes-soberania-computo.decision_of_revenue", { year: String(c.revenueYear ?? "") }), c.revenuePct, c.revenueUrl);
  add("edu", t("routes-soberania-computo.decision_of_education", { year: String(c.educationYear ?? "") }), c.educationPct, c.educationUrl);
  add("health", t("routes-soberania-computo.decision_of_health", { year: String(c.healthYear ?? "") }), c.healthPct, c.healthUrl);
  add("rd", t("routes-soberania-computo.decision_of_rd", { year: String(c.rdYear ?? "") }), c.rdPct, c.rdUrl);
  add("bal", t("routes-soberania-computo.decision_balance", { year: String(c.balanceYear ?? "") }), c.balancePctGdp, c.balanceUrl);
  add("after", t("routes-soberania-computo.decision_balance_after"), c.balanceAfterPctGdp, c.balanceUrl);
  add("load", t("routes-soberania-computo.decision_load", { year: String(c.capacityYear ?? "") }), c.loadPctCapacity, c.capacityUrl);
  add("energy", t("routes-soberania-computo.decision_energy", { year: String(c.generationYear ?? "") }), c.energyPctGeneration, c.generationUrl);
  if (c.gpusNew > 0) {
    rows.push({
      key: "rent",
      label: <Ext href={benchmarks.cloud_gpu.source_url}>{t("routes-soberania-computo.decision_rent")}</Ext>,
      value: `${money(c.cloudLowAnnual, lang)}–${money(c.cloudHighAnnual, lang)}`,
    });
  }
  rows.push({
    key: "own",
    label: t("routes-soberania-computo.decision_own"),
    value: money(c.ownPhysicalAnnual, lang),
  });
  const earNote = c.earGroup === "D:5"
    ? t("routes-soberania-computo.decision_ear_d5")
    : c.earGroup === "A:5"
      ? t("routes-soberania-computo.decision_ear_a5")
      : c.earGroup === "B"
        ? t("routes-soberania-computo.decision_ear_b")
        : "";
  const alsoE2 = (benchmarks.ear.also[country.iso3] ?? []).includes("E:2");

  return (
    <div className="panel-soft p-4 space-y-3">
      <div className="kicker text-ink-dim">{t("routes-soberania-computo.decision_kicker")}</div>
      <div className="grid grid-cols-2 gap-3">
        <Kpi label={t("routes-soberania-computo.decision_debt")} value={money(c.debtService, lang)} />
        <Kpi label={t("routes-soberania-computo.decision_opex")} value={money(c.operating, lang)} />
      </div>
      <p className="text-[11px] text-ink-dim leading-relaxed">
        {t(c.spreadAssumed ? "routes-soberania-computo.decision_spread_assumed" : "routes-soberania-computo.decision_spread_cited", { bps })}
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {rows.map((r) => <Kpi key={r.key} label={r.label} value={r.value} />)}
      </div>
      {c.gpusNew > 0 ? (
        <p className="text-[11px] text-ink-dim leading-relaxed">
          {t("routes-soberania-computo.decision_rent_note")}{" "}
          <Ext href={benchmarks.cloud_gpu.source_url}>{benchmarks.cloud_gpu.source_name}</Ext>
        </p>
      ) : null}
      {c.earGroup ? (
        <p className="text-[11px] text-ink-dim leading-relaxed">
          <Ext href={benchmarks.ear.source_url}>{t("routes-soberania-computo.decision_ear")}: {c.earGroup}.</Ext>
          {earNote ? <> {earNote}</> : null}
          {alsoE2 ? <> {t("routes-soberania-computo.decision_ear_e2")}</> : null}
        </p>
      ) : null}
    </div>
  );
}

function Kpi({ label, value }: { label: ReactNode; value: string }) {
  return (
    <div className="panel-soft px-3 py-2">
      <div className="kicker text-ink-dim mb-1">{label}</div>
      <div className="font-mono text-sm text-ink tabular-nums">{value}</div>
    </div>
  );
}

function StringList({ label, items }: { label: string; items?: string[] }) {
  if (!items || items.length === 0) return null;
  return (
    <div>
      <div className="kicker text-ink-dim mb-1">{label}</div>
      <ul className="list-disc pl-4 space-y-1">
        {items.map((b) => <li key={b} className="text-xs text-ink-mute leading-relaxed">{b}</li>)}
      </ul>
    </div>
  );
}

function Prose({ label, text }: { label: string; text?: string }) {
  if (!text) return null;
  return (
    <div>
      <div className="kicker text-ink-dim mb-1">{label}</div>
      <p className="text-xs text-ink-mute leading-relaxed"><AutoText text={text} /></p>
    </div>
  );
}

export function RegionalPanel({
  regional, hi, lo, tier,
}: {
  regional: RegionalResult
  hi: { name: string; pct: number }
  lo: { name: string; pct: number }
  tier: TierId
}) {
  const t = useT();
  const { lang } = useLang();
  return (
    <div className="panel-soft p-4 mt-5">
      <div className="kicker text-ink-dim mb-2">{t("routes-soberania-computo.regional_kicker")}</div>
      <p className="text-xs text-ink-mute leading-relaxed mb-3">
        {t("routes-soberania-computo.extremes", {
          tier: t(`routes-soberania-computo.tier_${tier}`),
          hi: hi.name,
          hiPct: pct(hi.pct, lang),
          lo: lo.name,
          loPct: pct(lo.pct, lang),
        })}
      </p>
      <div className="grid sm:grid-cols-3 gap-3 mb-3">
        <Kpi label={t("routes-soberania-computo.regional_national")} value={money(regional.national_tco, lang)} />
        <Kpi label={t("routes-soberania-computo.regional_pooled")} value={money(regional.pooled_tco, lang)} />
        <Kpi label={t("routes-soberania-computo.regional_save")} value={pct(regional.savings_pct, lang)} />
      </div>
      <p className="text-xs text-ink-mute leading-relaxed">
        {t("routes-soberania-computo.regional_note", {
          gpus: Math.round(regional.gpus_pooled).toLocaleString(NUM_LOCALE[lang]),
          mw: regional.hub_mw.toLocaleString(NUM_LOCALE[lang], { maximumFractionDigits: 0 }),
        })}
      </p>
    </div>
  );
}

export function StudyAppendix({ study }: { study: CostStudy }) {
  const t = useT();
  const { lang } = useLang();
  const domains = Object.keys(study.domain_labels ?? {});
  return (
    <div className="space-y-4 mt-5">
      <div className="panel-soft p-4">
        <div className="kicker text-ink-dim mb-2">{t("routes-soberania-computo.semis_kicker")}</div>
        <p className="text-xs text-ink-mute leading-relaxed mb-3">{textOf(study.semis.envelope, lang)}</p>
        <ul className="space-y-2">
          {study.semis.rows.map((row) => (
            <li key={textOf(row.name, lang)} className="text-xs">
              <span className="text-ink">{textOf(row.name, lang)}</span>
              <span className="font-mono text-ink-dim"> · {row.cost}</span>
              <span className="text-ink-dim"> · {textOf(row.feasLabel, lang)} · {textOf(row.time, lang)}</span>
              <p className="text-ink-mute leading-relaxed">{textOf(row.detail, lang)}</p>
            </li>
          ))}
        </ul>
      </div>

      <details className="panel-soft p-4">
        <summary className="cursor-pointer text-sm text-ink-mute hover:text-ink">{t("routes-soberania-computo.params_summary", { n: study.meta.param_count, a: study.meta.assumption_params })}</summary>
        <ul className="mt-3 space-y-1.5">
          {study.param_meta.map((m) => {
            const val = paramAt(study.params, m.path);
            const src = m.sources?.find((s) => s.url);
            return (
              <li key={m.path} className="text-xs text-ink-mute flex flex-wrap gap-x-2">
                <span className="text-ink">{textOf(m.label, lang)}</span>
                {val != null ? <span className="font-mono text-ink-dim">{val.toLocaleString(NUM_LOCALE[lang], { maximumFractionDigits: 4 })} {m.unit}</span> : null}
                {m.assumption ? <span className="text-ink-dim">{t("routes-soberania-computo.assumption")}</span> : null}
                {src?.url ? <Ext href={src.url}>{src.name || src.title || src.url}</Ext> : null}
              </li>
            );
          })}
        </ul>
        <p className="text-[11px] text-ink-dim leading-relaxed mt-3">{t("routes-soberania-computo.spread_note", { n: study.meta.assumption_params })}</p>
      </details>

      <details className="panel-soft p-4">
        <summary className="cursor-pointer text-sm text-ink-mute hover:text-ink">{t("routes-soberania-computo.findings_kicker")}</summary>
        <div className="mt-3 space-y-4">
          {domains.map((d) => {
            const items = study.findings[d] ?? [];
            if (!items.length) return null;
            return (
              <div key={d}>
                <div className="kicker text-ink-dim mb-1">{textOf(study.domain_labels[d], lang)}</div>
                <ul className="space-y-2">
                  {items.map((f) => (
                    <li key={f.slice(0, 80)} className="text-xs text-ink-mute leading-relaxed"><AutoText text={f} /></li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </details>
    </div>
  );
}
