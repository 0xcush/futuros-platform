import { useRef } from "react";
import { countryByIso } from "@/data/geographies";
import {
  compositeScore,
  compositeBreakdown,
  compositeDeltaVs5y,
} from "@/lib/composite-score";
import { useCountryCitations, type CitationEntry } from "@/lib/queries";
import { useLang, type Lang } from "@/i18n/I18nProvider";
import { useT } from "@/i18n/I18nProvider";
import { countryName, capitalName, paramName } from "@/lib/localize-geo";

/**
 * Country one-page brief — the heads-of-state / IDB / investor leave-behind.
 *
 * Reuses the established pilot PdfButton mechanism (open a new window, write
 * print-styled A4 HTML, trigger the browser's native print → "save as PDF").
 * No bundled PDF library; works in every browser.
 *
 * TRACEABILITY: every number is pulled from the same scoring/data the live
 * country pane renders — compositeScore / compositeBreakdown / compositeDelta
 * (lib/composite-score.ts) and the country's cited figures from the citation
 * registry (lib/queries.ts useCitations), filtered by the same `-<iso>-` rule
 * CountrySources uses. Nothing is hardcoded or imputed; the sources line lists
 * the exact citation records so each figure stays traceable to a primary
 * source within two clicks (deep-linked URLs included).
 */
export function CountryBriefButton({ iso }: { iso: string }) {
  const t = useT();
  const { lang } = useLang();
  const { data: citations } = useCountryCitations(iso);
  const busyRef = useRef(false);

  const onClick = () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const html = renderBriefHtml(iso, lang, citations ?? [], t);
      const w = window.open("", "_blank", "width=900,height=1200");
      if (!w) {
        alert(t("components-export-CountryBriefButton.popup_blocked_alert"));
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
      aria-label={t("export.country.aria", { country: countryName(iso, lang) })}
      className="kicker border border-[var(--hairline)] px-2 py-1 hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
    >
      {t("export.country.cta")}
    </button>
  );
}

/* Print-document copy now flows through the component i18n namespace
 * (components-export-CountryBriefButton.*), threaded into renderBriefHtml as `t`.
 * The brief is a stand-alone HTML document opened in a separate window; its body
 * copy is localized through the same i18n system as the app chrome. */

const REGION_LABEL: Record<Lang, Record<string, string>> = {
  es: {
    mexico: "México y CA-norte",
    centroamerica: "Centroamérica",
    caribe: "El Caribe",
    andina: "Región Andina",
    "cono-sur": "Cono Sur",
    brasil: "Brasil",
  },
  en: {
    mexico: "Mexico & N. Central America",
    centroamerica: "Central America",
    caribe: "The Caribbean",
    andina: "Andean region",
    "cono-sur": "Southern Cone",
    brasil: "Brazil",
  },
  pt: {
    mexico: "México e CA-norte",
    centroamerica: "América Central",
    caribe: "O Caribe",
    andina: "Região Andina",
    "cono-sur": "Cone Sul",
    brasil: "Brasil",
  },
};

/** ISO3 → UN M49 numeric — the institutional identifier the open-data API and
 *  the multilateral system (UNSD-SDG, World Bank Data360) key on. */
const M49: Record<string, string> = {
  ARG: "032", BLZ: "084", BOL: "068", BRA: "076", CHL: "152", COL: "170",
  CRI: "188", CUB: "192", DOM: "214", ECU: "218", SLV: "222", GTM: "320",
  GUY: "328", HTI: "332", HND: "340", JAM: "388", MEX: "484", NIC: "558",
  PAN: "591", PRY: "600", PER: "604", SUR: "740", TTO: "780", URY: "858",
  VEN: "862",
};

/** Pillar slug → primary SDG goal + official UN palette color. Mirrors
 *  public/data/sdg-crosswalk.json `pillars[*].primary_sdgs` so the printed
 *  brief and the on-site /instituciones SDG view stay in sync. */
const PILLAR_SDG: Record<string, { goal: number; color: string }> = {
  salud: { goal: 3, color: "#12703c" },
  educacion: { goal: 4, color: "#c5192d" },
  "trabajo-economia": { goal: 8, color: "#a21942" },
  seguridad: { goal: 16, color: "#00689d" },
  "justicia-estado-derecho": { goal: 16, color: "#00689d" },
  "medio-ambiente-clima": { goal: 13, color: "#3f7e44" },
  infraestructura: { goal: 9, color: "#fd6925" },
  "innovacion-soberania-tecnologica": { goal: 9, color: "#fd6925" },
  "cohesion-social-inclusion": { goal: 10, color: "#dd1367" },
  "gobernanza-democratica": { goal: 16, color: "#00689d" },
};

function escape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A score → tone color, matching the on-screen accent / bad split. */
function scoreColor(score: number): string {
  return score >= 55 ? "#12703c" : score >= 40 ? "#6d7380" : "#b3251f";
}

function renderBriefHtml(
  iso: string,
  lang: Lang,
  citations: CitationEntry[],
  t: ReturnType<typeof useT>,
): string {
  const country = countryByIso(iso);
  const name = countryName(iso, lang);

  // Numbers — pulled from the exact same compute the country pane uses.
  const score = compositeScore(iso);
  const delta = compositeDeltaVs5y(iso);
  const breakdown = compositeBreakdown(iso).sort((a, b) => b.score - a.score);
  const top3 = breakdown.slice(0, 3);
  const bottom3 = breakdown.slice(-3).reverse();

  // Cited figures — same `-<iso>-` filter as CountrySources, capped at 5 for a
  // single page. Each row is a real citation record (id + title + source + url).
  const isoLower = iso.toLowerCase();
  const cited = citations
    .filter((c) => (c.id ?? "").toLowerCase().includes(`-${isoLower}-`))
    .slice(0, 5);

  const region = REGION_LABEL[lang]?.[country?.region ?? ""] ?? country?.region ?? "—";
  const capital = capitalName(iso, lang);
  const populationM =
    country?.population != null ? (country.population / 1_000_000).toFixed(1) + "M" : "—";
  const today = new Date().toLocaleDateString(lang, {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
  const deltaSign = delta >= 0 ? "+" : "";
  const deltaColor = delta > 1 ? "#12703c" : delta < -1 ? "#b3251f" : "#6d7380";

  const paramRow = (p: { slug: string; score: number }) => {
    const sdg = PILLAR_SDG[p.slug];
    const sdgBadge = sdg
      ? `<span class="sdg" style="background:${sdg.color}">${escape(t("components-export-CountryBriefButton.sdg_badge_prefix"))} ${sdg.goal}</span>`
      : "";
    return `<li class="prow">
      <span class="pname">${escape(paramName(p.slug, lang))}${sdgBadge}</span>
      <span class="pbar"><span class="pfill" style="width:${Math.max(0, Math.min(100, p.score))}%;background:${scoreColor(p.score)}"></span></span>
      <span class="pscore" style="color:${scoreColor(p.score)}">${p.score}</span>
    </li>`;
  };

  const m49 = M49[iso] ?? "—";

  const figuresHtml = cited.length
    ? `<ul class="cites">
        ${cited
          .map(
            (c) => `<li class="cite">
              <span class="cid">${escape(c.id)}</span>
              <span class="ctitle">${escape(c.title ?? c.id)}</span>
              <span class="csrc">${escape(c.source ?? "—")}${c.year ? ` · ${escape(String(c.year))}` : ""}${c.url ? ` · ${escape(c.url)}` : ""}</span>
            </li>`,
          )
          .join("")}
      </ul>`
    : `<div class="empty">${escape(t("components-export-CountryBriefButton.no_figures"))}</div>`;

  const sourceNames = Array.from(
    new Set(cited.map((c) => c.source).filter((s): s is string => !!s)),
  );

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<title>${escape(name)} · ${escape(t("components-export-CountryBriefButton.index"))}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  html, body { font-family: ui-sans-serif, -apple-system, "Helvetica Neue", Arial, sans-serif; color: #12151a; margin: 0; padding: 0; font-size: 10pt; line-height: 1.35; }
  .mono { font-family: ui-monospace, "SF Mono", Menlo, monospace; }
  .kicker { font-family: ui-monospace, monospace; font-size: 7.5pt; text-transform: uppercase; letter-spacing: .18em; color: #11457e; }
  header { display: flex; align-items: flex-end; justify-content: space-between; gap: 6mm; border-bottom: 2px solid #12151a; padding-bottom: 3mm; }
  h1 { font-size: 20pt; margin: 1mm 0 0; line-height: 1.1; font-weight: 500; }
  .iso { font-family: ui-monospace, monospace; font-size: 9pt; color: #4d545e; letter-spacing: .1em; }
  .scorebox { text-align: right; flex-shrink: 0; }
  .scorebox .big { font-family: ui-monospace, monospace; font-size: 34pt; line-height: 1; }
  .scorebox .scl { font-size: 6.5pt; color: #4d545e; text-transform: uppercase; letter-spacing: .06em; margin-top: 1mm; }
  .scorebox .dl { font-family: ui-monospace, monospace; font-size: 8pt; margin-top: 1mm; }
  .meta { display: flex; gap: 6mm; flex-wrap: wrap; font-size: 8.5pt; color: #4d545e; margin: 3mm 0 0; }
  .meta b { color: #12151a; font-weight: 600; }
  h2 { font-size: 8.5pt; margin: 5mm 0 1.5mm; text-transform: uppercase; letter-spacing: .1em; color: #4d545e; border-bottom: 1px solid #e3e6ea; padding-bottom: .8mm; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; }
  ul { list-style: none; padding: 0; margin: 0; }
  .prow { display: grid; grid-template-columns: 1fr 28mm 8mm; gap: 2mm; align-items: center; font-size: 8.5pt; padding: 1mm 0; border-bottom: 1px dashed #e3e6ea; }
  .prow:last-child { border: 0; }
  .pname { color: #12151a; }
  .sdg { font-family: ui-monospace, monospace; font-size: 6pt; color: #ffffff; padding: 0.3mm 1mm; border-radius: 1px; margin-left: 1.5mm; letter-spacing: .02em; vertical-align: middle; }
  .pbar { height: 3.5px; background: #e3e6ea; border-radius: 1px; overflow: hidden; }
  .pfill { display: block; height: 100%; }
  .pscore { font-family: ui-monospace, monospace; font-size: 9pt; text-align: right; }
  .cites { margin: 0; }
  .cite { padding: 1.4mm 0; border-bottom: 1px dashed #e3e6ea; font-size: 8pt; }
  .cite:last-child { border: 0; }
  .cid { font-family: ui-monospace, monospace; font-size: 7pt; color: #1a5393; display: block; }
  .ctitle { color: #12151a; display: block; margin: .4mm 0; }
  .csrc { color: #4d545e; font-size: 7.5pt; word-break: break-all; }
  .empty { font-size: 8pt; color: #6d7380; font-style: italic; padding: 2mm 0; }
  .footer { margin-top: 6mm; padding-top: 2mm; border-top: 1px solid #e3e6ea; font-size: 7.5pt; color: #4d545e; }
  .footer .src { color: #12151a; }
  @media print { .no-print { display: none; } }
  .print-bar { position: fixed; top: 0; left: 0; right: 0; padding: 6px 12px; background: #12151a; color: #ffffff; font-family: ui-monospace, monospace; font-size: 11px; display: flex; gap: 12px; align-items: center; }
  .print-bar button { background: #11457e; border: 0; color: #ffffff; padding: 4px 10px; font-family: inherit; font-size: 11px; cursor: pointer; border-radius: 2px; }
  .print-bar button.sec { background: #4d545e; color: #ffffff; }
</style>
</head>
<body>
<div class="print-bar no-print">
  <span>Futuros · ${escape(name)} · ${escape(t("components-export-CountryBriefButton.index"))} ${score}</span>
  <button onclick="window.print()">${escape(t("components-export-CountryBriefButton.print_button"))}</button>
  <button class="sec" onclick="window.close()">${escape(t("components-export-CountryBriefButton.close_button"))}</button>
</div>
<div style="padding-top: 28px;" class="no-print"></div>

<header>
  <div>
    <div class="kicker">${escape(t("components-export-CountryBriefButton.kicker"))}</div>
    <h1>${escape(name)} <span class="iso">${escape(iso)}</span></h1>
    <div class="meta">
      <span><b>${escape(t("components-export-CountryBriefButton.region"))}:</b> ${escape(region)}</span>
      <span><b>${escape(t("components-export-CountryBriefButton.capital"))}:</b> ${escape(capital)}</span>
      <span><b>${escape(t("components-export-CountryBriefButton.pop"))}:</b> <span class="mono">${escape(populationM)}</span></span>
      <span><b>M49:</b> <span class="mono">${escape(m49)}</span></span>
    </div>
  </div>
  <div class="scorebox">
    <div class="big" style="color:${scoreColor(score)}">${score}</div>
    <div class="scl">${escape(t("components-export-CountryBriefButton.index"))} · ${escape(t("components-export-CountryBriefButton.index_scale"))}</div>
    <div class="dl" style="color:${deltaColor}">${delta >= 0 ? "▲" : "▼"} ${deltaSign}${delta} ${escape(t("components-export-CountryBriefButton.pts"))} · ${escape(t("components-export-CountryBriefButton.delta"))}</div>
  </div>
</header>

<div class="cols">
  <div>
    <h2>${escape(t("components-export-CountryBriefButton.strengths"))}</h2>
    <ul>${top3.map(paramRow).join("")}</ul>
  </div>
  <div>
    <h2>${escape(t("components-export-CountryBriefButton.gaps"))}</h2>
    <ul>${bottom3.map(paramRow).join("")}</ul>
  </div>
</div>

<h2>${escape(t("components-export-CountryBriefButton.figures"))}</h2>
${figuresHtml}

<div class="footer">
  <div class="src"><b>${escape(t("components-export-CountryBriefButton.sources"))}:</b> ${escape(sourceNames.join(" · ") || t("components-export-CountryBriefButton.sources_default"))}</div>
  <div style="margin-top:1mm">${escape(t("components-export-CountryBriefButton.methodology"))} ${escape(t("components-export-CountryBriefButton.sdg_note"))}</div>
  <div style="margin-top:1mm" class="mono"><b>${escape(t("components-export-CountryBriefButton.open_data"))}:</b> futuros.xyz/datos-abiertos · futuros.xyz/instituciones · API: futuros.xyz/api/v1/observations/&lt;${escape(t("components-export-CountryBriefButton.api_dimension_placeholder"))}&gt;__${escape(iso)}.json (CSV/JSON/SDMX, ${escape(t("components-export-CountryBriefButton.api_sdg_code_per_value"))})</div>
  <div style="margin-top:1mm" class="mono">futuros.xyz · ${escape(t("components-export-CountryBriefButton.generated"))}: ${escape(today)}</div>
</div>
</body>
</html>`;
}
