import { useRef } from "react";
import {
  fmtUsd,
  aggregatePortfolio,
  type PortfolioMember,
} from "@/lib/pilot-engine";
import { countryName, paramAbbrev, paramName } from "@/lib/localize-geo";
import { useLang, useT } from "@/i18n/I18nProvider";
import { pilotName } from "@/lib/pilot-i18n";
import { investmentTier, TIER_ORDER, type InvestmentTier } from "@/lib/investment-stage";

/**
 * Portfolio dossier — the LP leave-behind. Unlike the per-pilot PdfButton
 * (which prints one pilot), this renders the aggregate: blended KPIs, the
 * CAPEX-weighted investment-stage mix, coverage, the member roster with each
 * pilot's tier + IRR, and the blended risk register. Same print-window
 * approach (no bundled PDF lib).
 */
export function PortfolioPdfButton({ members }: { members: PortfolioMember[] }) {
  const { lang } = useLang();
  const t = useT();
  const busyRef = useRef(false);

  const onClick = () => {
    if (busyRef.current || members.length === 0) return;
    busyRef.current = true;
    try {
      const html = renderPortfolioHtml(members, lang, t);
      const w = window.open("", "_blank", "width=900,height=1200");
      if (!w) { alert(t("components-pilot-PortfolioPdfButton.popup_blocked")); return; }
      w.document.open();
      w.document.write(html);
      w.document.close();
      w.onload = () => { setTimeout(() => { try { w.focus(); w.print(); } catch {} }, 200); };
    } finally {
      busyRef.current = false;
    }
  };

  return (
    <button
      onClick={onClick}
      disabled={members.length === 0}
      className="w-full bg-[var(--accent)] hover:bg-[var(--accent-2)] disabled:opacity-40 disabled:cursor-not-allowed text-[var(--paper)] text-xs font-mono uppercase tracking-wider px-4 py-2 rounded-[2px] transition-colors"
    >
      {t("components-pilot-PortfolioPdfButton.cta")}
    </button>
  );
}

type Lang = "es" | "en" | "pt";
type TFn = (k: string, params?: Record<string, string | number>) => string;

const TIER_LABEL_KEY: Record<InvestmentTier, string> = {
  "investment-ready": "tier_ready",
  "in-development": "tier_dev",
  concept: "tier_concept",
};
const TIER_COLOR: Record<InvestmentTier, string> = {
  "investment-ready": "#12703c",
  "in-development": "#8a5a08",
  concept: "#6d7380",
};

function escape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function renderPortfolioHtml(members: PortfolioMember[], lang: Lang, t: TFn): string {
  const tt = (suffix: string) => t(`components-pilot-PortfolioPdfButton.${suffix}`);
  const agg = aggregatePortfolio(members);
  const today = new Date().toLocaleDateString(lang, { day: "2-digit", month: "long", year: "numeric" });

  // Stage mix — counts + CAPEX per tier.
  const mix: Record<InvestmentTier, { count: number; capex: number }> = {
    "investment-ready": { count: 0, capex: 0 },
    "in-development": { count: 0, capex: 0 },
    concept: { count: 0, capex: 0 },
  };
  for (const m of members) {
    const tier = investmentTier(m.template);
    mix[tier].count++;
    mix[tier].capex += m.kpis.capex_usd;
  }
  const totalCapex = members.reduce((s, m) => s + m.kpis.capex_usd, 0) || 1;

  // Blended top risks — dedup by label, max severity, count sources.
  const riskMap = new Map<string, { type: string; label: string; severity: number; n: number }>();
  for (const m of members) {
    for (const r of m.template.risks) {
      const key = r.label.toLowerCase();
      const prev = riskMap.get(key);
      if (prev) { prev.severity = Math.max(prev.severity, r.severity); prev.n++; }
      else riskMap.set(key, { type: r.type, label: r.label, severity: r.severity, n: 1 });
    }
  }
  const topRisks = Array.from(riskMap.values()).sort((a, b) => b.severity - a.severity).slice(0, 6);

  const stageBar = TIER_ORDER.map((tier) => {
    const pct = (mix[tier].capex / totalCapex) * 100;
    if (pct <= 0) return "";
    return `<span style="display:inline-block;height:100%;width:${pct.toFixed(1)}%;background:${TIER_COLOR[tier]}"></span>`;
  }).join("");

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<title>${escape(tt("title"))}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  html, body { font-family: ui-sans-serif, -apple-system, "Helvetica Neue", Arial, sans-serif; color: #111; margin: 0; padding: 0; font-size: 9pt; line-height: 1.32; }
  .mono { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 8pt; }
  h1 { font-size: 14pt; margin: 0 0 1mm; line-height: 1.18; }
  h2 { font-size: 9pt; margin: 4mm 0 1.5mm; text-transform: uppercase; letter-spacing: .08em; color: #555; border-bottom: 1px solid #ddd; padding-bottom: .8mm; }
  .sub { font-size: 8pt; color: #555; }
  .grid { display: grid; gap: 2mm; }
  .g4 { grid-template-columns: repeat(4, 1fr); }
  .g3 { grid-template-columns: repeat(3, 1fr); }
  .kpi { border: 1px solid #ddd; padding: 1.5mm 2mm; }
  .kpi .lbl { font-size: 6.5pt; text-transform: uppercase; letter-spacing: .06em; color: #666; }
  .kpi .val { font-family: ui-monospace, monospace; font-size: 11pt; color: #111; }
  .bar { height: 6mm; width: 100%; border: 1px solid #ccc; display: flex; overflow: hidden; border-radius: 1px; }
  .tier { border-left: 3px solid #ccc; padding-left: 2mm; }
  .tier .n { font-family: ui-monospace, monospace; font-size: 12pt; }
  .tier .t { font-size: 6.5pt; text-transform: uppercase; letter-spacing: .06em; color: #666; }
  .tier .c { font-family: ui-monospace, monospace; font-size: 7.5pt; color: #555; }
  table { width: 100%; border-collapse: collapse; font-size: 7.5pt; }
  th, td { text-align: left; padding: 1mm 1.5mm; border-bottom: 1px solid #eee; }
  th { font-size: 6.5pt; text-transform: uppercase; letter-spacing: .06em; color: #777; }
  .tag { display: inline-block; padding: .3mm 1.2mm; border: 1px solid #ccc; border-radius: 1px; font-family: ui-monospace, monospace; font-size: 6.5pt; }
  .chips span { display: inline-block; padding: .4mm 1.4mm; border: 1px solid #ddd; border-radius: 1px; margin: .4mm; font-family: ui-monospace, monospace; font-size: 7pt; }
  .risk { display: grid; grid-template-columns: 18mm 1fr 12mm; gap: 1mm; font-size: 7.5pt; padding: 1mm 0; border-bottom: 1px dashed #eee; }
  .footer { margin-top: 4mm; padding-top: 2mm; border-top: 1px solid #ddd; display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; font-size: 7pt; color: #555; }
  .draftbox { border: 1px solid #b3251f; background: #fff7f8; color: #88182d; padding: 1.5mm 2mm; font-size: 7.5pt; margin-top: 3mm; }
  @media print { .no-print { display: none; } }
  .print-bar { position: fixed; top: 0; left: 0; right: 0; padding: 6px 12px; background: #111; color: #fff; font-family: ui-monospace, monospace; font-size: 11px; display: flex; gap: 12px; align-items: center; }
  .print-bar button { background: #11457e; border: 0; color: #fff; padding: 4px 10px; font-family: inherit; font-size: 11px; cursor: pointer; border-radius: 2px; }
</style>
</head>
<body>
<div class="print-bar no-print">
  <span>${escape(tt("title"))} · ${agg.count} ${escape(tt("pilots"))}</span>
  <button onclick="window.print()">${escape(tt("print"))}</button>
  <button onclick="window.close()" style="background:#444;color:#fff;">${escape(tt("close"))}</button>
</div>
<div style="padding-top: 28px;" class="no-print"></div>

<header>
  <h1>${escape(tt("title"))}</h1>
  <div class="sub">${escape(tt("subtitle"))} · <b>${agg.count}</b> ${escape(tt("pilots"))} · ${escape(today)}</div>
</header>

<h2>${escape(tt("kpis"))}</h2>
<div class="grid g4">
  <div class="kpi"><div class="lbl">${escape(tt("capex"))}</div><div class="val">${escape(fmtUsd(agg.capex_total_usd))}</div></div>
  <div class="kpi"><div class="lbl">${escape(tt("opex"))}</div><div class="val">${escape(fmtUsd(agg.opex_total_usd_yr))}</div></div>
  <div class="kpi"><div class="lbl">${escape(tt("irr"))}</div><div class="val">${agg.irr_pct_weighted == null ? "—" : agg.irr_pct_weighted + "%"}</div></div>
  <div class="kpi"><div class="lbl">${escape(tt("npv"))}</div><div class="val">${escape(fmtUsd(agg.npv_total_usd))}</div></div>
  <div class="kpi"><div class="lbl">${escape(tt("risk"))}</div><div class="val">${agg.risk_score_weighted}/100</div></div>
  <div class="kpi"><div class="lbl">${escape(tt("bank"))}</div><div class="val">${agg.bankability_avg_pct.toFixed(0)}%</div></div>
  <div class="kpi"><div class="lbl">${escape(tt("benefit"))}</div><div class="val">${escape(fmtUsd(agg.benefit_total_usd_yr))}</div></div>
  <div class="kpi"><div class="lbl">${escape(tt("coverage"))}</div><div class="val">${agg.countries.length} · ${agg.parameters.length}</div></div>
</div>

<h2>${escape(tt("stage_mix"))}</h2>
<div class="bar">${stageBar}</div>
<div class="grid g3" style="margin-top:2mm">
  ${TIER_ORDER.map((tier) => {
    const cell = mix[tier];
    const pct = Math.round((cell.capex / totalCapex) * 100);
    return `<div class="tier" style="border-left-color:${TIER_COLOR[tier]}">
      <div class="n">${cell.count}</div>
      <div class="t">${escape(tt(TIER_LABEL_KEY[tier]))}</div>
      <div class="c">${escape(fmtUsd(cell.capex))} · ${pct}% ${escape(tt("of_capex"))}</div>
    </div>`;
  }).join("")}
</div>

<h2>${escape(tt("members"))}</h2>
<table>
  <thead><tr><th>${escape(tt("parameters"))}</th><th>${escape(tt("countries"))}</th><th>${escape(tt("col_pilot"))}</th><th>${escape(tt("capex"))}</th><th>${escape(tt("col_irr"))}</th><th>${escape(tt("stage_mix"))}</th></tr></thead>
  <tbody>
  ${members.map((m) => {
    const tier = investmentTier(m.template);
    return `<tr>
      <td>${escape(paramName(m.template.parameter_primary, lang))}</td>
      <td class="mono">${escape(countryName(m.template.country_primary_iso3, lang) || m.template.country_primary_iso3)}</td>
      <td>${escape(pilotName(m.template, lang))}</td>
      <td class="mono">${escape(fmtUsd(m.kpis.capex_usd))}</td>
      <td class="mono">${m.kpis.irr_pct == null ? "—" : m.kpis.irr_pct + "%"}</td>
      <td><span class="tag" style="color:${TIER_COLOR[tier]};border-color:${TIER_COLOR[tier]}">${escape(tt(TIER_LABEL_KEY[tier]))}</span></td>
    </tr>`;
  }).join("")}
  </tbody>
</table>

<h2>${escape(tt("coverage"))}</h2>
<div class="chips">
  <b style="font-size:7pt;color:#777">${escape(tt("countries"))}:</b>
  ${agg.countries.map((iso) => `<span>${escape(countryName(iso, lang) || iso)}</span>`).join("")}
</div>
<div class="chips" style="margin-top:1mm">
  <b style="font-size:7pt;color:#777">${escape(tt("parameters"))}:</b>
  ${agg.parameters.map((p) => `<span>${escape(paramAbbrev(p, lang))}</span>`).join("")}
</div>

${topRisks.length > 0 ? `<h2>${escape(tt("risks"))}</h2>
<div>
  ${topRisks.map((r) => `<div class="risk">
    <span class="mono" style="text-transform:uppercase;color:#12703c">${escape(r.type)}</span>
    <span><b>${escape(r.label)}</b>${r.n > 1 ? ` <span style="color:#777">· ${escape(tt("recurring"))} ${r.n}</span>` : ""}</span>
    <span class="mono" style="text-align:right;color:${r.severity >= 4 ? "#b3251f" : "#8a5a08"}">${escape(tt("sev"))} ${r.severity}/5</span>
  </div>`).join("")}
</div>` : ""}

<div class="draftbox">${escape(tt("draft"))}</div>

<div class="footer">
  <div><b>${escape(tt("generated"))}:</b> ${escape(today)}</div>
  <div>${escape(tt("blurb"))}</div>
</div>
</body>
</html>`;
}
