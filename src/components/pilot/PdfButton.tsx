import { useRef, useState } from "react";
import type { PilotTemplate, PilotKpis, PilotArchetype, ProblemMetric } from "@/types/pilot";
import { fmtUsd } from "@/lib/pilot-engine";
import { useT, useLang } from "@/i18n/I18nProvider";
import { countryName, paramName, pickLocalized, pickSuffixed } from "@/lib/localize-geo";
import { pilotName, pilotPitchParts } from "@/lib/pilot-i18n";
import { pushQueue, newId, type EmailCapture } from "@/lib/local-queue";
import { investmentTier, type InvestmentTier } from "@/lib/investment-stage";

// Once an investor has handed over an email, we don't re-prompt — the gate is
// a one-time, dismissible capture at the highest-intent moment (a specific
// pilot's dossier), never a wall in front of the data.
const GATE_FLAG = "futuros_dossier_gate_v1";

function gateSatisfied(): boolean {
  if (typeof localStorage === "undefined") return false;
  try { return localStorage.getItem(GATE_FLAG) === "1"; } catch { return false; }
}
function markGate(): void {
  if (typeof localStorage === "undefined") return;
  try { localStorage.setItem(GATE_FLAG, "1"); } catch {}
}

/**
 * Pure HTML-to-print one-page dossier.
 * Opens a new window with print-styled HTML; user prints/saves as PDF
 * via the browser's native dialog. No external library — works in all
 * browsers without bundling react-pdf.
 *
 * Gated by a soft, skippable email capture (the conversion point): the first
 * download from a session asks for an email so we can flag stage advances;
 * "download without email" always proceeds.
 */
export function PdfButton({
  template,
  kpis,
  archetype,
}: {
  template: PilotTemplate;
  kpis: PilotKpis;
  archetype?: PilotArchetype | null;
}) {
  const t = useT();
  const { lang } = useLang();
  const busyRef = useRef(false);
  const [gateOpen, setGateOpen] = useState(false);
  const [email, setEmail] = useState("");

  const doGenerate = () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      // Build the HTML first — if it throws, no blank window is left behind.
      const html = renderDossierHtml(template, kpis, lang, archetype);
      const w = window.open("", "_blank", "width=900,height=1200");
      if (!w) {
        alert(t("components-pilot-PdfButton.popup_blocked"));
        return;
      }
      w.document.open();
      w.document.write(html);
      w.document.close();
      // Give the browser a beat to paint, then trigger native print dialog.
      w.onload = () => {
        setTimeout(() => {
          try { w.focus(); w.print(); } catch {}
        }, 200);
      };
    } catch (e) {
      alert(t("components-pilot-PdfButton.generate_failed", { error: e instanceof Error ? e.message : "" }));
    } finally {
      busyRef.current = false;
    }
  };

  const onClick = () => {
    if (gateSatisfied()) { doGenerate(); return; }
    setGateOpen(true);
  };

  const onSubmitEmail = (e: React.FormEvent) => {
    e.preventDefault();
    const value = email.trim();
    if (value) {
      const item: EmailCapture = {
        id: newId("e"),
        ts: new Date().toISOString(),
        email: value,
        source: `dossier:${template.slug}`,
        lang,
      };
      pushQueue("futuros_q_email_capture", item);
    }
    markGate();
    setGateOpen(false);
    doGenerate();
  };

  const onSkip = () => {
    markGate();
    setGateOpen(false);
    doGenerate();
  };

  return (
    <>
      <button
        onClick={onClick}
        className="w-full bg-[var(--accent)] hover:bg-[var(--accent-2)] text-[var(--paper)] text-xs font-mono uppercase tracking-wider px-4 py-2 rounded-[2px] transition-colors"
      >
        {t("pilots.detail.dossier")}
      </button>

      {gateOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setGateOpen(false); }}
        >
          <div className="bg-[var(--paper)] border border-[var(--hairline)] max-w-sm w-full p-6 relative rounded-[2px]">
            <button
              type="button"
              onClick={() => setGateOpen(false)}
              className="absolute top-3 right-3 text-[var(--ink-3)] hover:text-[var(--accent)]"
              aria-label="×"
            >
              ×
            </button>
            <div className="font-mono uppercase tracking-wider text-[11px] text-[var(--accent)] mb-1">
              {t("pilots.dossier.gate.title")}
            </div>
            <p className="text-[var(--ink-2)] text-sm mb-4 leading-snug">
              {t("pilots.dossier.gate.lede")}
            </p>
            <form onSubmit={onSubmitEmail} className="grid gap-2.5">
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder={t("pilots.dossier.gate.email_ph")}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="bg-[var(--bg)] border border-[var(--hairline)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--accent)] outline-none rounded-[2px]"
              />
              <button
                type="submit"
                className="px-4 py-2 bg-[var(--accent)] text-[var(--paper)] font-mono text-[11px] tracking-[0.16em] uppercase hover:bg-[var(--accent-2)] transition-colors rounded-[2px]"
              >
                {t("pilots.dossier.gate.submit")}
              </button>
              <button
                type="button"
                onClick={onSkip}
                className="text-[11px] font-mono text-[var(--ink-3)] hover:text-[var(--accent-2)] py-1"
              >
                {t("pilots.dossier.gate.skip")}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

const I18N: Record<string, Record<string, string>> = {
  es: {
    config: "Configuración del piloto",
    kpis: "KPIs · simulación determinista",
    capex: "Capex",
    opex: "Opex / año",
    irr: "TIR",
    npv: "VPN",
    impact: "Impacto / año",
    usd_per_impact: "USD por unidad de impacto",
    payback: "Payback",
    risk_bank: "Riesgo · Bankability",
    financing: "Estructura de financiamiento",
    sources: "Fuentes",
    multilateral: "Multilateral (BID/CAF)",
    private: "Privado",
    public: "Soberano / fiscal",
    uses: "Usos",
    bankability_h: "Bancabilidad · 10 criterios",
    decisores: "Decisores clave (top 5)",
    risks: "Registro de riesgos",
    schedule: "Cronograma",
    ttfi: "Tiempo a primer impacto",
    timeline: "Cronograma configurado",
    horizon: "Horizonte económico",
    months: "meses",
    years: "años",
    methodology: "Notas metodológicas",
    sig_counter: "Por la contraparte pública: ___________________________  Fecha:",
    sig_us: "Por Futuros / consorcio: ___________________________",
    draft: "Borrador generado por Futuros: revisar con asesor financiero, jurídico y técnico antes de uso oficial. Capex/opex/TIR derivados de fórmulas paramétricas documentadas en src/lib/pilot-engine.ts.",
    slug: "Slug",
    generated: "Generado",
    citations: "Citas",
    futuros_blurb: "Futuros · plataforma regional de aceleración de tecnología frontera para Latinoamérica. Bilingüe ES/EN/PT · postura no alineada · 10 ejes × 25 países.",
    print_btn: "Imprimir / guardar PDF",
    close_btn: "Cerrar",
    eje_primario: "Eje primario",
    pais_piloto: "País piloto",
    coanfitriones: "Co-anfitriones",
    owner: "Owner",
    madurez: "Madurez",
    listo_en: "Listo en",
    sev: "Severidad",
    figures: "Cifras clave",
    tier_label: "Etapa de inversión",
    tier_ready: "Listo para inversión",
    tier_dev: "En estructuración",
    tier_concept: "Concepto",
    capstack: "Estructura de capital",
    capstack_catalytic: "Catalítico / primera pérdida",
    capstack_senior: "Senior / comercial (privado)",
    capstack_private_open: "abierto a capital privado",
    capstack_first_loss: "absorbe primera pérdida",
    capstack_note: "Tramos indicativos según la estructura configurada; no constituye una oferta.",
    // Enum labels — mirror the on-screen pilots.* dictionary so the dossier
    // never prints a raw enum ("mvp", "24mo", "exo") to an investor.
    maturity_concept: "Concepto",
    maturity_mvp: "MVP",
    maturity_scaling: "Escala",
    "readiness_12mo": "12 meses",
    "readiness_24mo": "24 meses",
    "readiness_36mo": "36 meses",
    risk_exo: "Exógeno",
    risk_endo: "Endógeno",
    risk_reputational: "Reputacional",
    risk_capture: "Captura",
  },
  en: {
    config: "Pilot configuration",
    kpis: "KPIs · deterministic simulation",
    capex: "Capex",
    opex: "Opex / yr",
    irr: "IRR",
    npv: "NPV",
    impact: "Impact / yr",
    usd_per_impact: "USD per unit of impact",
    payback: "Payback",
    risk_bank: "Risk · Bankability",
    financing: "Financing structure",
    sources: "Sources",
    multilateral: "Multilateral (IDB/CAF)",
    private: "Private",
    public: "Sovereign / fiscal",
    uses: "Uses",
    bankability_h: "Bankability · 10 criteria",
    decisores: "Key decision-makers (top 5)",
    risks: "Risk register",
    schedule: "Schedule",
    ttfi: "Time to first impact",
    timeline: "Configured timeline",
    horizon: "Economic horizon",
    months: "months",
    years: "yrs",
    methodology: "Methodology notes",
    sig_counter: "For the public counterpart: ___________________________  Date:",
    sig_us: "For Futuros / consortium: ___________________________",
    draft: "Draft generated by Futuros: review with financial, legal and technical advisors before official use. Capex/opex/IRR derived from parametric formulas documented in src/lib/pilot-engine.ts.",
    slug: "Slug",
    generated: "Generated",
    citations: "Citations",
    futuros_blurb: "Futuros · regional platform to accelerate frontier technology in Latin America. Trilingual ES/EN/PT · non-aligned posture · 10 axes × 25 countries.",
    print_btn: "Print / save as PDF",
    close_btn: "Close",
    eje_primario: "Primary axis",
    pais_piloto: "Pilot country",
    coanfitriones: "Co-hosts",
    owner: "Owner",
    madurez: "Maturity",
    listo_en: "Ready in",
    sev: "Severity",
    figures: "Key figures",
    tier_label: "Investment stage",
    tier_ready: "Investment-ready",
    tier_dev: "In development",
    tier_concept: "Concept",
    capstack: "Capital stack",
    capstack_catalytic: "Catalytic / first-loss",
    capstack_senior: "Senior / commercial (private)",
    capstack_private_open: "open to private capital",
    capstack_first_loss: "absorbs first loss",
    capstack_note: "Indicative tranches from the configured structure; not an offer.",
    maturity_concept: "Concept",
    maturity_mvp: "MVP",
    maturity_scaling: "Scaling",
    "readiness_12mo": "12 months",
    "readiness_24mo": "24 months",
    "readiness_36mo": "36 months",
    risk_exo: "Exogenous",
    risk_endo: "Endogenous",
    risk_reputational: "Reputational",
    risk_capture: "Capture",
  },
  pt: {
    config: "Configuração do piloto",
    kpis: "KPIs · simulação determinista",
    capex: "Capex",
    opex: "Opex / ano",
    irr: "TIR",
    npv: "VPL",
    impact: "Impacto / ano",
    usd_per_impact: "USD por unidade de impacto",
    payback: "Payback",
    risk_bank: "Risco · Bancabilidade",
    financing: "Estrutura de financiamento",
    sources: "Fontes",
    multilateral: "Multilateral (BID/CAF)",
    private: "Privado",
    public: "Soberano / fiscal",
    uses: "Usos",
    bankability_h: "Bancabilidade · 10 critérios",
    decisores: "Decisores chave (top 5)",
    risks: "Registro de riscos",
    schedule: "Cronograma",
    ttfi: "Tempo até primeiro impacto",
    timeline: "Cronograma configurado",
    horizon: "Horizonte econômico",
    months: "meses",
    years: "anos",
    methodology: "Notas metodológicas",
    sig_counter: "Pela contraparte pública: ___________________________  Data:",
    sig_us: "Por Futuros / consórcio: ___________________________",
    draft: "Rascunho gerado pela Futuros: revisar com assessor financeiro, jurídico e técnico antes do uso oficial. Capex/opex/TIR derivados de fórmulas paramétricas documentadas em src/lib/pilot-engine.ts.",
    slug: "Slug",
    generated: "Gerado",
    citations: "Citações",
    futuros_blurb: "Futuros · plataforma regional para acelerar tecnologia de fronteira na América Latina. Trilíngue ES/EN/PT · postura não alinhada · 10 eixos × 25 países.",
    print_btn: "Imprimir / salvar PDF",
    close_btn: "Fechar",
    eje_primario: "Eixo primário",
    pais_piloto: "País piloto",
    coanfitriones: "Co-anfitriões",
    owner: "Owner",
    madurez: "Maturidade",
    listo_en: "Pronto em",
    sev: "Severidade",
    figures: "Números-chave",
    tier_label: "Etapa de investimento",
    tier_ready: "Pronto para investimento",
    tier_dev: "Em estruturação",
    tier_concept: "Conceito",
    capstack: "Estrutura de capital",
    capstack_catalytic: "Catalítico / primeira perda",
    capstack_senior: "Sênior / comercial (privado)",
    capstack_private_open: "aberto a capital privado",
    capstack_first_loss: "absorve primeira perda",
    capstack_note: "Tranches indicativas da estrutura configurada; não é uma oferta.",
    maturity_concept: "Conceito",
    maturity_mvp: "MVP",
    maturity_scaling: "Escala",
    "readiness_12mo": "12 meses",
    "readiness_24mo": "24 meses",
    "readiness_36mo": "36 meses",
    risk_exo: "Exógeno",
    risk_endo: "Endógeno",
    risk_reputational: "Reputacional",
    risk_capture: "Captura",
  },
};

function escape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const STATUS_DOT: Record<string, string> = {
  green: "#12703c",
  yellow: "#8a5a08",
  red: "#b3251f",
};

function severityBar(level: number): string {
  // 5 inline boxes, filled per level — colors mirror the on-screen RiskRegister.
  const color =
    level >= 4 ? "#b3251f" : level >= 3 ? "#8a5a08" : "#12703c";
  let html = '<span style="display:inline-flex;gap:1px;vertical-align:middle">';
  for (let i = 0; i < 5; i++) {
    html += `<span style="display:inline-block;width:5px;height:5px;background:${i < level ? color : "#e3e6ea"};border-radius:1px"></span>`;
  }
  html += "</span>";
  return html;
}

/** Localized field accessor mirroring ArchetypeSections' pickField. */
function metricField(m: ProblemMetric, base: "unit" | "label" | "context", lang: "es" | "en" | "pt"): string {
  const rec = m as unknown as Record<string, string | undefined>;
  return (lang !== "es" && rec[`${base}_${lang}`]) || rec[`${base}_es`] || "";
}

/** Exported for testing — pure HTML builder, no DOM/hook dependencies. */
export function renderDossierHtml(
  t: PilotTemplate,
  kpis: PilotKpis,
  lang: "es" | "en" | "pt",
  archetype?: PilotArchetype | null,
): string {
  const i = I18N[lang] ?? I18N.es;
  const name = pilotName(t, lang);
  const { lead, chips } = pilotPitchParts(t, lang);
  const metrics = archetype?.problem_metrics ?? [];
  const paramLabel = paramName(t.parameter_primary, lang) || t.parameter_primary;
  const countryLabel = countryName(t.country_primary_iso3, lang) || t.country_primary_iso3;
  const top5 = t.decision_makers.slice(0, 5);

  // Enum → localized label, falling back to the raw value if an enum ever grows
  // a member the dossier dictionary hasn't caught up with.
  const maturityLabel = i[`maturity_${t.maturity}`] || t.maturity;
  const readinessLabel = i[`readiness_${t.readiness}`] || t.readiness;
  const riskTypeLabel = (type: string): string => i[`risk_${type}`] || type;
  const today = new Date().toLocaleDateString(lang, { day: "2-digit", month: "long", year: "numeric" });

  const tier = investmentTier(t);
  const tierKey: Record<InvestmentTier, string> = {
    "investment-ready": "tier_ready",
    "in-development": "tier_dev",
    concept: "tier_concept",
  };
  const tierLabel = i[tierKey[tier]] ?? "";

  // Capital-stack tranches from the configured shares (catalytic = multilateral
  // + sovereign; senior = private). Mirrors the on-screen CapitalStack.
  const dfi = kpis.slider_state.dfi_share ?? 0;
  const priv = kpis.slider_state.private_share ?? 0;
  const pub = kpis.slider_state.public_share ?? 0;
  const shareSum = dfi + priv + pub || 1;
  const catalyticPct = Math.round(((dfi + pub) / shareSum) * 100);
  const seniorPct = Math.max(0, 100 - catalyticPct);

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<title>Dossier · ${escape(name)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  html, body { font-family: ui-sans-serif, -apple-system, "Helvetica Neue", Arial, sans-serif; color: #111; margin: 0; padding: 0; font-size: 9pt; line-height: 1.32; }
  .mono { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 8pt; }
  h1 { font-size: 13pt; margin: 0 0 2mm; line-height: 1.18; }
  h2 { font-size: 9pt; margin: 3mm 0 1mm; text-transform: uppercase; letter-spacing: .08em; color: #555; border-bottom: 1px solid #ddd; padding-bottom: .8mm; }
  .meta { display: flex; gap: 4mm; flex-wrap: wrap; font-size: 7.5pt; color: #444; }
  .meta b { color: #111; font-weight: 600; }
  .pitch { background: #f7f7f5; padding: 2mm 3mm; border-left: 2px solid #11457e; margin: 2mm 0 0; font-size: 8.5pt; }
  .chips { margin: 2mm 0 0; display: flex; flex-wrap: wrap; gap: 1.5mm; }
  .chips span { font-family: ui-monospace, monospace; font-size: 7pt; color: #333; border: 1px solid #ddd; background: #fafafa; padding: 0.6mm 1.6mm; border-radius: 2px; }
  .figs { display: grid; grid-template-columns: repeat(5, 1fr); gap: 1.5mm; margin: 1mm 0 0; }
  .fig { border: 1px solid #ddd; padding: 1.2mm 1.6mm; }
  .fig .v { font-family: ui-monospace, monospace; font-size: 11pt; line-height: 1; }
  .fig .u { font-family: ui-monospace, monospace; font-size: 6.5pt; color: #777; }
  .fig .l { font-size: 6.8pt; color: #333; margin-top: 0.8mm; line-height: 1.15; }
  .fig .s { font-family: ui-monospace, monospace; font-size: 6pt; color: #888; margin-top: 0.8mm; text-transform: uppercase; }
  .grid { display: grid; gap: 2mm; }
  .g4 { grid-template-columns: repeat(4, 1fr); }
  .g2 { grid-template-columns: 1fr 1fr; }
  .kpi { border: 1px solid #ddd; padding: 1.5mm 2mm; }
  .kpi .lbl { font-size: 6.5pt; text-transform: uppercase; letter-spacing: .08em; color: #666; }
  .kpi .val { font-family: ui-monospace, monospace; font-size: 10pt; color: #111; }
  ol { padding-left: 4mm; margin: 1mm 0; }
  ul { padding-left: 0; margin: 1mm 0; list-style: none; }
  li { margin: 0.6mm 0; }
  .check { display: grid; grid-template-columns: 8mm 4mm 1fr; gap: 1mm; align-items: start; font-size: 7.5pt; }
  .dot { width: 2mm; height: 2mm; border-radius: 100%; margin-top: 1mm; }
  .risk { display: grid; grid-template-columns: 22mm 1fr 14mm; gap: 1mm; font-size: 7.5pt; padding: 1mm 0; border-bottom: 1px dashed #eee; }
  .risk:last-child { border: 0; }
  .dm { border: 1px solid #ddd; padding: 1mm 2mm; font-size: 7.5pt; }
  .dm .role { color: #555; }
  .sankey { display: grid; grid-template-columns: 1fr 6mm 1fr; gap: 1mm; align-items: center; font-size: 7.5pt; }
  .sankey .arrow { text-align: center; color: #11457e; font-weight: 700; }
  .footer { margin-top: 3mm; padding-top: 2mm; border-top: 1px solid #ddd; display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; font-size: 7pt; color: #555; }
  .signature { border-top: 1px solid #999; padding-top: 1mm; margin-top: 8mm; font-size: 7.5pt; }
  .draftbox { border: 1px solid #b3251f; background: #fff7f8; color: #88182d; padding: 1.5mm 2mm; font-size: 7.5pt; margin-top: 2mm; }
  @media print { .no-print { display: none; } }
  .print-bar { position: fixed; top: 0; left: 0; right: 0; padding: 6px 12px; background: #111; color: #fff; font-family: ui-monospace, monospace; font-size: 11px; display: flex; gap: 12px; align-items: center; }
  .print-bar button { background: #11457e; border: 0; color: #fff; padding: 4px 10px; font-family: inherit; font-size: 11px; cursor: pointer; border-radius: 2px; }
</style>
</head>
<body>
<div class="print-bar no-print">
  <span>Dossier ${escape(t.slug)} · ${escape(i.draft.split(" ").slice(0, 4).join(" "))}</span>
  <button onclick="window.print()">${escape(i.print_btn)}</button>
  <button onclick="window.close()" style="background:#444;color:#fff;">${escape(i.close_btn)}</button>
</div>
<div style="padding-top: 28px;" class="no-print"></div>

<header>
  <h1>${escape(name)}</h1>
  <div class="meta">
    <span><b>${escape(i.eje_primario)}:</b> ${escape(paramLabel)}</span>
    <span><b>${escape(i.pais_piloto)}:</b> ${escape(countryLabel)}</span>
    <span><b>${escape(i.coanfitriones)}:</b> ${t.country_alternates_iso3.map(escape).join(", ") || "—"}</span>
    <span><b>${escape(i.owner)}:</b> ${escape(t.owner)}</span>
    <span><b>${escape(i.madurez)}:</b> ${escape(maturityLabel)}</span>
    <span><b>${escape(i.listo_en)}:</b> ${escape(readinessLabel)}</span>
    <span><b>${escape(i.tier_label)}:</b> ${escape(tierLabel)}</span>
  </div>
  <div class="pitch">${escape(lead)}</div>
  ${chips.length ? `<div class="chips">${chips.map((c) => `<span>${escape(c)}</span>`).join("")}</div>` : ""}
</header>

${metrics.length ? `
<h2>${escape(i.figures)}</h2>
<div class="figs">
  ${metrics.map((m) => {
    const unit = metricField(m, "unit", lang);
    const label = metricField(m, "label", lang);
    const tone = m.tone === "good" ? "#12703c" : m.tone === "neutral" ? "#111" : "#b3251f";
    return `<div class="fig"><div><span class="v" style="color:${tone}">${escape(m.value)}</span>${unit ? ` <span class="u">${escape(unit)}</span>` : ""}</div><div class="l">${escape(label)}</div>${m.source ? `<div class="s">${escape(m.source)}</div>` : ""}</div>`;
  }).join("")}
</div>` : ""}

<h2>${escape(i.config)}</h2>
<div class="grid g4">
  ${t.sliders.map((s) => {
    const v = kpis.slider_state[s.key];
    const display = s.options ? (s.options.find((o) => o.value === v)?.label ?? String(v)) : `${v}${s.unit ? " " + s.unit : ""}`;
    return `<div class="kpi"><div class="lbl">${escape(pickSuffixed(s, "label", lang))}</div><div class="val">${escape(String(display))}</div></div>`;
  }).join("")}
</div>

<h2>${escape(i.kpis)}</h2>
<div class="grid g4">
  <div class="kpi"><div class="lbl">${escape(i.capex)}</div><div class="val">${escape(fmtUsd(kpis.capex_usd))}</div></div>
  <div class="kpi"><div class="lbl">${escape(i.opex)}</div><div class="val">${escape(fmtUsd(kpis.opex_usd_yr))}</div></div>
  <div class="kpi"><div class="lbl">${escape(i.irr)} (${t.economics.horizon_years}y)</div><div class="val">${kpis.irr_pct == null ? "—" : (kpis.irr_capped ? "≥" : "") + kpis.irr_pct + "%"}</div></div>
  <div class="kpi"><div class="lbl">${escape(i.npv)} @${(t.economics.discount_rate * 100).toFixed(0)}%</div><div class="val">${escape(fmtUsd(kpis.npv_usd))}</div></div>
  <div class="kpi"><div class="lbl">${escape(i.impact)}</div><div class="val">${kpis.impact_per_yr.toLocaleString(lang)} ${escape(kpis.impact_unit)}</div></div>
  <div class="kpi"><div class="lbl">${escape(i.usd_per_impact)}</div><div class="val">${escape(fmtUsd(kpis.cost_per_impact_usd))}</div></div>
  <div class="kpi"><div class="lbl">${escape(i.payback)}</div><div class="val">${kpis.payback_years == null ? "n/a" : kpis.payback_years + " " + i.years}</div></div>
  <div class="kpi"><div class="lbl">${escape(i.risk_bank)}</div><div class="val">${kpis.risk_score}/100 · ${kpis.bankability_score}/${kpis.bankability_max ?? 10}</div></div>
</div>

<h2>${escape(i.financing)}</h2>
<div class="sankey">
  <div>
    <b>${escape(i.sources)}</b><br/>
    ${escape(i.multilateral)}: <span class="mono">${kpis.slider_state.dfi_share?.toFixed(0) ?? "—"}%</span><br/>
    ${escape(i.private)}: <span class="mono">${kpis.slider_state.private_share?.toFixed(0) ?? "—"}%</span><br/>
    ${escape(i.public)}: <span class="mono">${kpis.slider_state.public_share?.toFixed(0) ?? "—"}%</span>
  </div>
  <div class="arrow">→ SPV →</div>
  <div>
    <b>${escape(i.uses)}</b><br/>
    ${t.financing.filter((e) => e.kind === "vehicle").map((e) => `${escape(e.to)}: <span class="mono">${e.value}%</span>`).join("<br/>")}
  </div>
</div>

<h2>${escape(i.capstack)}</h2>
<div class="grid g2">
  <div class="kpi"><div class="lbl">${escape(i.capstack_catalytic)} · ${escape(i.capstack_first_loss)}</div><div class="val">${catalyticPct}%</div></div>
  <div class="kpi"><div class="lbl">${escape(i.capstack_senior)} · ${escape(i.capstack_private_open)}</div><div class="val">${seniorPct}%</div></div>
</div>
<div style="font-size: 7pt; color: #666; margin-top: 1mm;">${escape(i.capstack_note)}</div>

<h2>${escape(i.bankability_h)}</h2>
<ul>
  ${t.bankability.map((c, idx) => `
    <li class="check">
      <span class="mono">${String(idx + 1).padStart(2, "0")}</span>
      <span class="dot" style="background:${STATUS_DOT[c.status]}"></span>
      <span><b>${escape(pickLocalized(c, "question", lang))}</b><br/><span style="color:#555">${escape(pickLocalized(c, "evidence", lang))}</span></span>
    </li>`).join("")}
</ul>

<h2>${escape(i.decisores)}</h2>
<div class="grid g2">
  ${top5.map((d) => `
    <div class="dm">
      <b>${escape(d.name)}</b> · ${escape(d.country_iso3)} · L${d.layer}<br/>
      <span class="role">${escape(d.role)} · ${escape(d.institution)}</span>
    </div>`).join("")}
</div>

<h2>${escape(i.risks)}</h2>
<div>
  ${t.risks.map((r) => `
    <div class="risk">
      <span class="mono" style="text-transform:uppercase;color:#11457e">${escape(riskTypeLabel(r.type))}</span>
      <span><b>${escape(pickLocalized(r, "label", lang))}</b> · ${escape(pickLocalized(r, "detail", lang))}<br/><span style="color:#444">↳ ${escape(pickLocalized(r, "mitigation", lang))}</span></span>
      <span class="mono" style="text-align:right" title="${escape(i.sev)} ${r.severity}/5">${severityBar(r.severity)}</span>
    </div>`).join("")}
</div>

<h2>${escape(i.schedule)}</h2>
<div style="font-size: 7.5pt;">
  ${escape(i.ttfi)}: <b>${kpis.time_to_first_impact_months} ${i.months}</b> ·
  ${escape(i.timeline)}: <b>${kpis.slider_state.timeline_months ?? "—"} ${i.months}</b> ·
  ${escape(i.horizon)}: <b>${t.economics.horizon_years} ${i.years}</b>
</div>

<h2>${escape(i.methodology)}</h2>
<div style="font-size: 7.5pt; color: #444">${escape(pickLocalized(t, "methodology_notes", lang))}</div>

<div class="signature">
  <div>${escape(i.sig_counter)} ${escape(today)}</div>
  <div style="margin-top: 4mm;">${escape(i.sig_us)}</div>
</div>

<div class="draftbox">${escape(i.draft)}</div>

<div class="footer">
  <div>
    <b>${escape(i.slug)}:</b> <span class="mono">${escape(t.slug)}</span><br/>
    <b>${escape(i.generated)}:</b> ${escape(today)}<br/>
    <b>${escape(i.citations)}:</b> ${t.citations.map(escape).join(", ") || "—"}
  </div>
  <div>${escape(i.futuros_blurb)}</div>
</div>
</body>
</html>`;
}
