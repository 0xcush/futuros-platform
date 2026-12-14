import { useRef } from "react";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { countryName, paramName, pickLocalized } from "@/lib/localize-geo";
import type {
  CountryStrategy,
  StrategyHorizon,
  FinancingStackEntry,
  RiskRegisterEntry,
  PriorityGap,
  MatchedPilot,
} from "@/lib/strategy";

/**
 * Board-ready strategy memo — the heads-of-state / IFI-officer leave-behind
 * for /estrategia (Ruta País).
 *
 * Reuses the established export print-window mechanism (open a new window,
 * write print-styled A4 HTML, trigger the browser's native print → "save as
 * PDF") — identical to CountryBriefButton / ComparisonExportButton. No bundled
 * PDF library; works in every browser.
 *
 * EVIDENCE DISCIPLINE (CLAUDE.md): this memo is a FAITHFUL PRINT RENDERING of
 * the figures already present on the CountryStrategy object the page computed.
 * It never invents a number. Every capex/opex/score/ticket/severity it prints
 * is read straight from the strategy synthesis (which itself traces each figure
 * to a pilot slug, instrument slug, or parameter slug). The horizon framing is
 * SEQUENCING of existing cited pilots, not a forecast — the methodology note
 * says so, and any forward-looking framing is tagged [ASSUMPTION].
 */
export function StrategyMemoButton({
  strategy,
  iso,
}: {
  strategy: CountryStrategy;
  iso: string;
}) {
  const t = useT();
  const { lang } = useLang();
  const busyRef = useRef(false);

  const onClick = () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const html = renderMemoHtml(strategy, iso, lang);
      const w = window.open("", "_blank", "width=900,height=1200");
      if (!w) {
        alert(t("components-export-StrategyMemoButton.popup_blocked"));
        return;
      }
      w.document.open();
      w.document.write(html);
      w.document.close();
      w.onload = () => {
        setTimeout(() => {
          try {
            w.focus();
            w.print();
          } catch {}
        }, 200);
      };
    } finally {
      busyRef.current = false;
    }
  };

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t("export.strategy.aria", { country: countryName(iso, lang) })}
      className="kicker border border-[var(--hairline)] px-2 py-1 hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
    >
      {t("export.strategy.cta")}
    </button>
  );
}

/* ── print-document strings (generated artifact, not the app chrome) ──────────
 * Mirrors the inline localized maps used by CountryBriefButton /
 * ComparisonExportButton: the memo is a stand-alone HTML document opened in a
 * separate window, so its body copy is localized here rather than bloating the
 * global i18n dictionary. The React-tree trigger label above goes through the
 * i18n hook. */
const I18N: Record<Lang, Record<string, string>> = {
  es: {
    kicker: "memorando estratégico · ruta país",
    title: "Estrategia nacional de preparación en IA",
    index: "Índice Futuros",
    index_scale: "0–100 · media ponderada de 10 ejes",
    delta: "Δ 5 años",
    rank: "rango regional",
    percentile: "percentil",
    region: "región",
    gaps: "Brechas prioritarias",
    gaps_note: "puntaje del país / media LATAM · Δ vs. media LATAM",
    horizons: "Ruta secuenciada · 2026–2035",
    h1: "Victorias rápidas",
    h2: "Construcción",
    h3: "Escala soberana",
    pilots_n: "pilotos",
    no_pilots_h: "Sin pilotos en este horizonte.",
    th_pilot: "Piloto",
    th_param: "Eje",
    th_capex: "CAPEX",
    th_readiness: "Preparación",
    th_bankability: "Bancabilidad",
    horizon_agg: "Agregado del horizonte",
    capex: "CAPEX",
    opex: "OPEX",
    yr: "/año",
    financing: "Pila de financiamiento",
    financing_need: "Necesidad de financiamiento (CAPEX agregado de pilotos)",
    th_issuer: "Emisor",
    th_type: "Tipo",
    th_ticket: "Rango de ticket",
    th_covers: "Brechas cubiertas",
    no_financing: "Sin instrumentos elegibles que cubran las brechas prioritarias.",
    risk: "Registro de riesgos",
    th_severity: "Sev.",
    th_risk: "Riesgo",
    th_mitigation: "Mitigación",
    th_occ: "Pilotos",
    no_risk: "Sin riesgos registrados en los pilotos de este país.",
    capital: "Capital requerido",
    total_capex: "capex total",
    annual_opex: "opex anual",
    annual_benefit: "ahorro/ingreso anual",
    n_pilots: "pilotos",
    sources: "Fuentes y metodología",
    methodology:
      "Síntesis de evidencia ya citada, no un motor de proyecciones. Cada cifra se lee directamente de un piloto, instrumento de financiamiento o puntaje de eje existente; la secuencia por horizontes ordena pilotos según su tiempo a primer impacto y preparación; no pronostica resultados nuevos. [ASSUMPTION] cualquier marco prospectivo. Traza completa en futuros.xyz/atlas, /pilotos, /instrumentos y /metodologia.",
    generated: "Generado",
    print: "Imprimir / guardar PDF",
    close: "Cerrar",
    risk_exo: "exógeno",
    risk_endo: "endógeno",
    risk_reputational: "reputacional",
    risk_capture: "captura",
  },
  en: {
    kicker: "strategy memo · country pathway",
    title: "National AI-Readiness Strategy",
    index: "Futuros Index",
    index_scale: "0–100 · weighted mean of 10 axes",
    delta: "Δ 5 years",
    rank: "regional rank",
    percentile: "percentile",
    region: "region",
    gaps: "Priority gaps",
    gaps_note: "country score / LATAM mean · Δ vs. LATAM mean",
    horizons: "Sequenced pathway · 2026–2035",
    h1: "Quick wins",
    h2: "Build-out",
    h3: "Sovereign scale",
    pilots_n: "pilots",
    no_pilots_h: "No pilots in this horizon.",
    th_pilot: "Pilot",
    th_param: "Axis",
    th_capex: "CAPEX",
    th_readiness: "Readiness",
    th_bankability: "Bankability",
    horizon_agg: "Horizon aggregate",
    capex: "CAPEX",
    opex: "OPEX",
    yr: "/yr",
    financing: "Financing stack",
    financing_need: "Financing need (aggregate pilot CAPEX)",
    th_issuer: "Issuer",
    th_type: "Type",
    th_ticket: "Ticket range",
    th_covers: "Gaps covered",
    no_financing: "No eligible instruments cover the priority gaps.",
    risk: "Risk register",
    th_severity: "Sev.",
    th_risk: "Risk",
    th_mitigation: "Mitigation",
    th_occ: "Pilots",
    no_risk: "No risks recorded across this country's pilots.",
    capital: "Capital required",
    total_capex: "total capex",
    annual_opex: "annual opex",
    annual_benefit: "annual savings/revenue",
    n_pilots: "pilots",
    sources: "Sources & methodology",
    methodology:
      "A synthesis of already-cited evidence, not a projection engine. Every figure is read straight from an existing pilot, financing instrument, or axis score; the horizon sequencing orders pilots by their time-to-first-impact and readiness; it does not forecast new outcomes. [ASSUMPTION] any forward-looking framing. Full trace at futuros.xyz/atlas, /pilotos, /instrumentos and /metodologia.",
    generated: "Generated",
    print: "Print / save as PDF",
    close: "Close",
    risk_exo: "exogenous",
    risk_endo: "endogenous",
    risk_reputational: "reputational",
    risk_capture: "capture",
  },
  pt: {
    kicker: "memorando estratégico · rota país",
    title: "Estratégia nacional de preparação em IA",
    index: "Índice Futuros",
    index_scale: "0–100 · média ponderada de 10 eixos",
    delta: "Δ 5 anos",
    rank: "ranking regional",
    percentile: "percentil",
    region: "região",
    gaps: "Lacunas prioritárias",
    gaps_note: "pontuação do país / média LATAM · Δ vs. média LATAM",
    horizons: "Rota sequenciada · 2026–2035",
    h1: "Vitórias rápidas",
    h2: "Construção",
    h3: "Escala soberana",
    pilots_n: "pilotos",
    no_pilots_h: "Sem pilotos neste horizonte.",
    th_pilot: "Piloto",
    th_param: "Eixo",
    th_capex: "CAPEX",
    th_readiness: "Prontidão",
    th_bankability: "Bancabilidade",
    horizon_agg: "Agregado do horizonte",
    capex: "CAPEX",
    opex: "OPEX",
    yr: "/ano",
    financing: "Pilha de financiamento",
    financing_need: "Necessidade de financiamento (CAPEX agregado de pilotos)",
    th_issuer: "Emissor",
    th_type: "Tipo",
    th_ticket: "Faixa de ticket",
    th_covers: "Lacunas cobertas",
    no_financing: "Nenhum instrumento elegível cobre as lacunas prioritárias.",
    risk: "Registro de riscos",
    th_severity: "Sev.",
    th_risk: "Risco",
    th_mitigation: "Mitigação",
    th_occ: "Pilotos",
    no_risk: "Nenhum risco registrado nos pilotos deste país.",
    capital: "Capital requerido",
    total_capex: "capex total",
    annual_opex: "opex anual",
    annual_benefit: "economia/receita anual",
    n_pilots: "pilotos",
    sources: "Fontes e metodologia",
    methodology:
      "Síntese de evidências já citadas, não um motor de projeções. Cada número é lido diretamente de um piloto, instrumento de financiamento ou pontuação de eixo existente; o sequenciamento por horizontes ordena os pilotos pelo tempo até o primeiro impacto e pela prontidão; não prevê novos resultados. [ASSUMPTION] qualquer enquadramento prospectivo. Traço completo em futuros.xyz/atlas, /pilotos, /instrumentos e /metodologia.",
    generated: "Gerado",
    print: "Imprimir / salvar PDF",
    close: "Fechar",
    risk_exo: "exógeno",
    risk_endo: "endógeno",
    risk_reputational: "reputacional",
    risk_capture: "captura",
  },
};

const HORIZON_TITLE_KEY: Record<string, "h1" | "h2" | "h3"> = {
  H1: "h1",
  H2: "h2",
  H3: "h3",
};

const RISK_TYPE_KEY: Record<string, string> = {
  exo: "risk_exo",
  endo: "risk_endo",
  reputational: "risk_reputational",
  capture: "risk_capture",
};

function escape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Compact USD formatter — mirrors strategy/shared.usd exactly (display only). */
function usd(n: number | undefined | null): string {
  if (n == null || !Number.isFinite(n) || n === 0) return "—";
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `US$${(n / 1_000_000_000).toFixed(1)} B`;
  if (abs >= 1_000_000) return `US$${(n / 1_000_000).toFixed(1)} M`;
  if (abs >= 1_000) return `US$${(n / 1_000).toFixed(0)} k`;
  return `US$${n.toFixed(0)}`;
}

function fmtDelta(d: number): string {
  const r = Math.round(d * 10) / 10;
  if (r === 0) return "±0";
  return r > 0 ? `+${r}` : `${r}`;
}

/** A score → tone color, matching the on-screen accent / warn / bad split. */
function scoreColor(score: number): string {
  return score >= 55 ? "#12703c" : score >= 40 ? "#6d7380" : "#b3251f";
}

/** Gap tone vs LATAM benchmark — mirrors PositionHeader's split. */
function gapColor(gapVsLatam: number): string {
  return gapVsLatam < -5 ? "#b3251f" : gapVsLatam < 0 ? "#8a5a08" : "#12703c";
}

/** Severity tone — mirrors strategy/shared.severityColor. */
function severityColor(sev: number): string {
  return sev >= 4 ? "#b3251f" : sev >= 3 ? "#8a5a08" : "#6d7380";
}

/** Localized pilot name with the same fallback ladder as strategy/shared. */
function pilotName(p: MatchedPilot, lang: Lang): string {
  if (lang === "en") return p.name_en || p.name_es || p.name_pt || p.slug;
  if (lang === "pt") return p.name_pt || p.name_es || p.name_en || p.slug;
  return p.name_es || p.name_en || p.name_pt || p.slug;
}

/** Localized instrument name with the same fallback ladder. */
function instrumentName(i: FinancingStackEntry, lang: Lang): string {
  if (lang === "en") return i.name_en || i.name_es || i.name_pt || i.slug;
  if (lang === "pt") return i.name_pt || i.name_es || i.name_en || i.slug;
  return i.name_es || i.name_en || i.name_pt || i.slug;
}

function ticketLabel(inst: FinancingStackEntry): string {
  if (inst.ticketRangeLabel) return inst.ticketRangeLabel;
  if (inst.ticketMinUsd != null || inst.ticketMaxUsd != null) {
    return `${usd(inst.ticketMinUsd)} – ${usd(inst.ticketMaxUsd)}`;
  }
  return "—";
}

function gapsRowsHtml(gaps: PriorityGap[], lang: Lang): string {
  return gaps
    .map((g) => {
      const s = Math.max(0, Math.min(100, g.score));
      const m = Math.max(0, Math.min(100, g.latamMean));
      return `<li class="grow">
        <div class="gline">
          <span class="gname">${escape(paramName(g.slug, lang))}</span>
          <span class="gscore mono">${g.score}<span class="gmean"> / ${g.latamMean}</span><span class="gdelta" style="color:${gapColor(g.gapVsLatam)}"> ${escape(fmtDelta(g.gapVsLatam))}</span></span>
        </div>
        <div class="gbar"><span class="gfill" style="width:${s}%;background:${scoreColor(g.score)}"></span><span class="gmark" style="left:${m}%"></span></div>
      </li>`;
    })
    .join("");
}

function horizonHtml(h: StrategyHorizon, lang: Lang, i: Record<string, string>): string {
  const title = i[HORIZON_TITLE_KEY[h.id] ?? "h1"] ?? "";
  const head = `<div class="hhead">
      <span class="hid">${escape(h.id)}</span>
      <span class="htitle">${escape(title)} · ${escape(h.label)}</span>
      <span class="hcount mono">${h.pilots.length} ${escape(i.pilots_n)}</span>
    </div>`;

  if (h.pilots.length === 0) {
    return `<section class="horizon">${head}<div class="empty">${escape(i.no_pilots_h)}</div></section>`;
  }

  const rows = h.pilots
    .map((p) => {
      const param = p.parameter_primary ? paramName(p.parameter_primary, lang) : "—";
      const bank = p.bankabilityTotal > 0 ? `${p.bankabilityGreen}/${p.bankabilityTotal}` : "—";
      const bankColor =
        p.bankabilityTotal === 0
          ? "#6d7380"
          : p.bankabilityGreen / p.bankabilityTotal >= 0.66
            ? "#12703c"
            : p.bankabilityGreen / p.bankabilityTotal >= 0.33
              ? "#8a5a08"
              : "#b3251f";
      return `<tr>
        <td class="pname">${escape(pilotName(p, lang))}</td>
        <td class="pparam">${escape(param)}</td>
        <td class="mono pnum">${escape(usd(p.capexUsd))}</td>
        <td class="mono pmid">${escape(p.readiness ?? "—")}</td>
        <td class="mono pmid" style="color:${bankColor}">${escape(bank)}</td>
      </tr>`;
    })
    .join("");

  const agg = `<div class="hagg mono">
      <b>${escape(i.horizon_agg)}:</b>
      <span>${escape(i.capex)} ${escape(usd(h.capexUsd))}</span>
      <span>${escape(i.opex)} ${escape(usd(h.opexUsdYr))}${escape(i.yr)}</span>
    </div>`;

  return `<section class="horizon">
    ${head}
    <table class="ptable">
      <thead><tr>
        <th>${escape(i.th_pilot)}</th>
        <th>${escape(i.th_param)}</th>
        <th class="r">${escape(i.th_capex)}</th>
        <th class="r">${escape(i.th_readiness)}</th>
        <th class="r">${escape(i.th_bankability)}</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
    ${agg}
  </section>`;
}

function financingHtml(
  stack: FinancingStackEntry[],
  needCapex: number,
  lang: Lang,
  i: Record<string, string>,
): string {
  const needLine = `<div class="needline mono"><b>${escape(i.financing_need)}:</b> ${escape(usd(needCapex))}</div>`;
  if (stack.length === 0) {
    return `${needLine}<div class="empty">${escape(i.no_financing)}</div>`;
  }
  const rows = stack
    .map((inst) => {
      const covers = inst.matchedGapSlugs.map((s) => paramName(s, lang)).join(" · ") || "—";
      return `<tr>
        <td class="iname">${escape(instrumentName(inst, lang))}</td>
        <td>${escape(inst.issuer ?? "—")}</td>
        <td>${escape(inst.type ?? "—")}</td>
        <td class="mono">${escape(ticketLabel(inst))}</td>
        <td class="icover">${escape(covers)}</td>
      </tr>`;
    })
    .join("");
  return `${needLine}
    <table class="ftable">
      <thead><tr>
        <th>${escape(i.financing)}</th>
        <th>${escape(i.th_issuer)}</th>
        <th>${escape(i.th_type)}</th>
        <th>${escape(i.th_ticket)}</th>
        <th>${escape(i.th_covers)}</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function riskHtml(risks: RiskRegisterEntry[], lang: Lang, i: Record<string, string>): string {
  if (risks.length === 0) {
    return `<div class="empty">${escape(i.no_risk)}</div>`;
  }
  const rows = risks
    .map((r) => {
      const typeLabel = RISK_TYPE_KEY[r.type] ? i[RISK_TYPE_KEY[r.type]] : r.type;
      const occ = r.occurrences > 1 ? `×${r.occurrences}` : "1";
      // The synthesis carries each risk line's EN/PT siblings; resolve them for
      // the memo's language and fall back to the Spanish original.
      const label = pickLocalized(r, "label", lang) || "—";
      const mitigation = pickLocalized(r, "mitigation", lang) || "—";
      return `<tr>
        <td class="mono rsev" style="color:${severityColor(r.severity)}">S${r.severity}</td>
        <td class="rlabel"><b>${escape(label)}</b> <span class="rtype">${escape(typeLabel ?? "")}</span></td>
        <td class="rmit">${escape(mitigation)}</td>
        <td class="mono rocc">${escape(occ)}</td>
      </tr>`;
    })
    .join("");
  return `<table class="rtable">
      <thead><tr>
        <th class="r">${escape(i.th_severity)}</th>
        <th>${escape(i.th_risk)}</th>
        <th>${escape(i.th_mitigation)}</th>
        <th class="r">${escape(i.th_occ)}</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function renderMemoHtml(strategy: CountryStrategy, iso: string, lang: Lang): string {
  const i = I18N[lang] ?? I18N.es;
  const name = countryName(iso, lang);
  const { position, priorityGaps, horizons, financingStack, financingNeed, riskRegister, capitalRequired } =
    strategy;

  const today = new Date().toLocaleDateString(lang, {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
  const delta = position.deltaVs5y;
  const deltaSign = delta >= 0 ? "+" : "";
  const deltaColor = delta > 1 ? "#12703c" : delta < -1 ? "#b3251f" : "#6d7380";

  const horizonsHtml = horizons.map((h) => horizonHtml(h, lang, i)).join("");

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<title>${escape(name)} · ${escape(i.title)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  html, body { font-family: ui-sans-serif, -apple-system, "Helvetica Neue", Arial, sans-serif; color: #12151a; margin: 0; padding: 0; font-size: 9.5pt; line-height: 1.35; }
  .mono { font-family: ui-monospace, "SF Mono", Menlo, monospace; }
  .kicker { font-family: ui-monospace, monospace; font-size: 7.5pt; text-transform: uppercase; letter-spacing: .18em; color: #11457e; }
  header { display: flex; align-items: flex-end; justify-content: space-between; gap: 6mm; border-bottom: 2px solid #12151a; padding-bottom: 3mm; }
  h1 { font-size: 18pt; margin: 1mm 0 0; line-height: 1.1; font-weight: 500; }
  .iso { font-family: ui-monospace, monospace; font-size: 9pt; color: #4d545e; letter-spacing: .1em; }
  .subtitle { font-size: 8.5pt; color: #4d545e; margin-top: 1mm; }
  .scorebox { text-align: right; flex-shrink: 0; }
  .scorebox .big { font-family: ui-monospace, monospace; font-size: 32pt; line-height: 1; }
  .scorebox .scl { font-size: 6.5pt; color: #4d545e; text-transform: uppercase; letter-spacing: .06em; margin-top: 1mm; }
  .scorebox .dl { font-family: ui-monospace, monospace; font-size: 8pt; margin-top: 1mm; }
  .pos { display: flex; gap: 6mm; flex-wrap: wrap; font-size: 8.5pt; color: #4d545e; margin: 3mm 0 0; }
  .pos b { color: #12151a; font-weight: 600; }
  h2 { font-size: 8.5pt; margin: 6mm 0 2mm; text-transform: uppercase; letter-spacing: .1em; color: #4d545e; border-bottom: 1px solid #e3e6ea; padding-bottom: .8mm; }
  .gaps { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 2mm 6mm; }
  .grow { font-size: 8.5pt; }
  .gline { display: flex; align-items: baseline; justify-content: space-between; gap: 2mm; }
  .gname { color: #12151a; }
  .gscore { font-size: 8.5pt; color: #4d545e; }
  .gmean { color: #6d7380; }
  .gdelta { margin-left: 1mm; }
  .gbar { position: relative; height: 3.5px; background: #e3e6ea; border-radius: 1px; overflow: visible; margin-top: 1mm; }
  .gfill { position: absolute; top: 0; bottom: 0; left: 0; display: block; }
  .gmark { position: absolute; top: -1px; bottom: -1px; width: 1px; background: #4d545e; }
  .gnote { font-size: 7pt; color: #6d7380; margin-top: 1.5mm; font-family: ui-monospace, monospace; }
  .horizon { margin-bottom: 4mm; }
  .hhead { display: flex; align-items: baseline; gap: 2mm; margin-bottom: 1.5mm; }
  .hid { font-family: ui-monospace, monospace; font-size: 8pt; color: #11457e; font-weight: 600; }
  .htitle { font-size: 8.5pt; color: #12151a; text-transform: uppercase; letter-spacing: .06em; }
  .hcount { font-size: 7.5pt; color: #6d7380; margin-left: auto; }
  table { width: 100%; border-collapse: collapse; }
  .ptable, .ftable, .rtable { font-size: 8pt; }
  th, td { text-align: left; padding: 1.2mm 2mm; border-bottom: 1px solid #e3e6ea; vertical-align: top; }
  thead th { font-size: 6.8pt; text-transform: uppercase; letter-spacing: .05em; color: #11457e; border-bottom: 1.2px solid #e3e6ea; }
  th.r, td.r, .pnum, .pmid { text-align: right; }
  .pname, .iname { color: #12151a; }
  .pparam, .icover { color: #4d545e; }
  .hagg { font-size: 7.5pt; color: #4d545e; margin-top: 1.5mm; display: flex; gap: 4mm; }
  .hagg b { color: #12151a; }
  .needline { font-size: 8.5pt; color: #12151a; margin-bottom: 2mm; }
  .needline b { color: #12151a; }
  .rsev { font-weight: 600; }
  .rtype { color: #6d7380; font-family: ui-monospace, monospace; font-size: 6.8pt; text-transform: uppercase; letter-spacing: .05em; }
  .rmit { color: #4d545e; }
  .empty { font-size: 8pt; color: #6d7380; font-style: italic; padding: 2mm 0; }
  .footer { margin-top: 6mm; padding-top: 2mm; border-top: 1px solid #e3e6ea; font-size: 7.5pt; color: #4d545e; }
  tbody tr:nth-child(even) { background: #fafbfc; }
  @media print { .no-print { display: none; } .horizon, section { break-inside: avoid; } }
  .print-bar { position: fixed; top: 0; left: 0; right: 0; padding: 6px 12px; background: #12151a; color: #ffffff; font-family: ui-monospace, monospace; font-size: 11px; display: flex; gap: 12px; align-items: center; z-index: 99; }
  .print-bar button { background: #11457e; border: 0; color: #ffffff; padding: 4px 10px; font-family: inherit; font-size: 11px; cursor: pointer; border-radius: 2px; }
  .print-bar button.sec { background: #4d545e; color: #ffffff; }
</style>
</head>
<body>
<div class="print-bar no-print">
  <span>Futuros · ${escape(name)} · ${escape(i.index)} ${position.composite}</span>
  <button onclick="window.print()">${escape(i.print)}</button>
  <button class="sec" onclick="window.close()">${escape(i.close)}</button>
</div>
<div style="padding-top: 28px;" class="no-print"></div>

<header>
  <div>
    <div class="kicker">${escape(i.kicker)}</div>
    <h1>${escape(name)} <span class="iso">${escape(iso)}</span></h1>
    <div class="subtitle">${escape(i.title)}</div>
    <div class="pos">
      <span><b>${escape(i.rank)}:</b> #${position.regionRank} / ${position.regionCount}</span>
      <span><b>${escape(i.percentile)}:</b> P${position.regionPercentile}</span>
      <span><b>${escape(i.region)}:</b> ${escape(position.region)}</span>
    </div>
  </div>
  <div class="scorebox">
    <div class="big" style="color:${scoreColor(position.composite)}">${position.composite}</div>
    <div class="scl">${escape(i.index)} · ${escape(i.index_scale)}</div>
    <div class="dl" style="color:${deltaColor}">${delta >= 0 ? "▲" : "▼"} ${deltaSign}${fmtDelta(delta).replace(/^[+]/, "")} · ${escape(i.delta)}</div>
  </div>
</header>

<h2>${escape(i.gaps)}</h2>
<ul class="gaps">${gapsRowsHtml(priorityGaps, lang)}</ul>
<div class="gnote">${escape(i.gaps_note)}</div>

<h2>${escape(i.horizons)}</h2>
${horizonsHtml}

<h2>${escape(i.financing)}</h2>
${financingHtml(financingStack, financingNeed.totalCapexUsd, lang, i)}

<h2>${escape(i.risk)}</h2>
${riskHtml(riskRegister, lang, i)}

<h2>${escape(i.capital)}</h2>
<div class="pos mono">
  <span><b>${escape(i.total_capex)}:</b> ${escape(usd(capitalRequired.totalCapexUsd))}</span>
  <span><b>${escape(i.annual_opex)}:</b> ${escape(usd(capitalRequired.totalOpexUsdYr))}${escape(i.yr)}</span>
  <span><b>${escape(i.annual_benefit)}:</b> ${escape(usd(capitalRequired.totalBenefitUsdYr))}${escape(i.yr)}</span>
  <span><b>${escape(i.n_pilots)}:</b> ${capitalRequired.pilotCount}</span>
</div>

<div class="footer">
  <b>${escape(i.sources)}:</b> ${escape(i.methodology)}
  <div style="margin-top:1mm" class="mono">futuros.xyz · ${escape(i.generated)}: ${escape(today)}</div>
</div>
</body>
</html>`;
}
