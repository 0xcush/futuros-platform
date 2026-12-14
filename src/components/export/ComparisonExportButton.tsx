import { useRef } from "react";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { countryName, paramName } from "@/lib/localize-geo";
import { downloadFile } from "@/lib/chat-export";
import {
  fmtCell,
  toneOf,
  type CompareGrid,
  type CompareScale,
  type Direction,
  type MedianCell,
} from "@/components/compare/compare-model";

interface Props {
  isoList: string[];                        // selected countries (iso3)
  paramSlugs: string[];                     // the 10 ejes, canonical order
  scale: CompareScale;                      // whichever scale is on screen
  paramUnits: Record<string, string>;
  directions: Record<string, Direction>;
  values: CompareGrid;                      // latest observation + its year
  scores: CompareGrid;                      // 0–100 goalpost índice + its year
  includeMedian: boolean;
  medians: Record<string, MedianCell>;      // regional median + n, on the active scale
}

/**
 * Comparison export — the analyst leave-behind for /comparar.
 *
 * Two artifacts, both traceable (every value is the exact figure the on-screen
 * CompareTable renders, on the scale it is rendering, sourced from
 * /data/trends/<eje>__<iso> and public/data/scores.json):
 *   • a print-optimized A4 PDF (reuses the pilot PdfButton print-window
 *     mechanism — open window, write print-styled HTML, native print → PDF);
 *   • a CSV (reuses chat-export.ts downloadFile) for spreadsheet appendices.
 *
 * Both carry the per-figure year and the median's sample size, and both declare
 * their method in the footer: a leave-behind that a funder can put next to the
 * /atlas regional figure must say why the two differ.
 *
 * Eje names are resolved through `paramName` — this file used to carry its own
 * 30-line EN/PT map under a comment claiming /comparar's slugs "differ from the
 * canonical parameter slugs". They never did.
 */
export function ComparisonExportButton(props: Props) {
  const t = useT();
  const { lang } = useLang();
  const busyRef = useRef(false);

  const onPrint = () => {
    if (busyRef.current || props.isoList.length < 1) return;
    busyRef.current = true;
    try {
      const html = renderComparisonHtml(props, lang, t);
      const w = window.open("", "_blank", "width=1000,height=1200");
      if (!w) {
        alert(t("components-export-ComparisonExportButton.popup_blocked"));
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

  const onCsv = () => {
    if (props.isoList.length < 1) return;
    const csv = buildCsv(props, lang, t);
    const iso = props.isoList.join("-").toLowerCase();
    downloadFile(`futuros-comparacion-${iso}.csv`, csv, "text/csv;charset=utf-8");
  };

  const disabled = props.isoList.length < 1;

  return (
    <div className="flex items-center gap-2" aria-label={t("export.compare.aria")}>
      <button
        type="button"
        onClick={onPrint}
        disabled={disabled}
        className="text-xs font-mono px-3 py-1 border-2 border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--accent)] hover:border-[var(--accent)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        {t("export.compare.cta")}
      </button>
      <button
        type="button"
        onClick={onCsv}
        disabled={disabled}
        className="text-xs font-mono px-3 py-1 border-2 border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--accent)] hover:border-[var(--accent)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        {t("export.compare.csv")}
      </button>
    </div>
  );
}

/* ── print-document strings (generated artifact, not the app chrome) ──────────
 * Localized through the i18n hook (`t`), threaded from the component into the
 * print/CSV helpers below since hooks can't run inside plain functions. */
type TFn = (k: string, params?: Record<string, string | number>) => string;

const P = "components-export-ComparisonExportButton";

/** The grid on the active scale, and the unit label that goes with it. */
function activeGrid(props: Props): { grid: CompareGrid; unitOf: (slug: string) => string } {
  return props.scale === "index"
    ? { grid: props.scores, unitOf: () => "" }
    : { grid: props.values, unitOf: (slug) => props.paramUnits[slug] ?? "" };
}

function escape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildCsv(props: Props, lang: Lang, t: TFn): string {
  const { isoList, paramSlugs, scale, includeMedian, medians } = props;
  const { grid, unitOf } = activeGrid(props);
  const unitHeader = scale === "index" ? t(`${P}.index_unit`) : t(`${P}.col_unit`);

  const header = [t(`${P}.col_param`), unitHeader];
  for (const iso of isoList) {
    header.push(countryName(iso, lang) || iso);
    header.push(`${countryName(iso, lang) || iso} · ${t(`${P}.col_year`)}`);
  }
  if (includeMedian) header.push(t(`${P}.col_median`), t(`${P}.col_median_n`));

  const lines = [header.map(csvCell).join(",")];
  for (const p of paramSlugs) {
    const unit = unitOf(p);
    const row: (string | number)[] = [paramName(p, lang), scale === "index" ? t(`${P}.index_unit`) : unit];
    for (const iso of isoList) {
      const cell = grid[p]?.[iso];
      row.push(fmtCell(cell?.value, scale, unit));
      row.push(cell?.year ?? "");
    }
    if (includeMedian) {
      row.push(fmtCell(medians[p]?.value, scale, unit));
      row.push(medians[p]?.n ?? 0);
    }
    lines.push(row.map(csvCell).join(","));
  }
  return lines.join("\r\n");
}

function renderComparisonHtml(props: Props, lang: Lang, t: TFn): string {
  const { isoList, paramSlugs, scale, directions, includeMedian, medians } = props;
  const { grid, unitOf } = activeGrid(props);
  const today = new Date().toLocaleDateString(lang, { day: "2-digit", month: "long", year: "numeric" });
  const TONE_COLOR = { good: "#12703c", bad: "#8a5a08", "": "#12151a" } as const;

  const headCols = isoList
    .map((iso) => `<th>${escape(countryName(iso, lang) || iso)} <span class="iso">${escape(iso)}</span></th>`)
    .join("");
  const medianHead = includeMedian
    ? `<th class="med">${escape(t(`${P}.col_median`))}</th>`
    : "";

  const bodyRows = paramSlugs
    .map((p) => {
      const unit = unitOf(p);
      const rowValues = isoList.map((iso) => grid[p]?.[iso]?.value);
      const cells = isoList
        .map((iso) => {
          const cell = grid[p]?.[iso];
          const tn = toneOf(cell?.value, rowValues, scale, directions[p] ?? "up");
          const year = cell?.year != null ? `<span class="year">${cell.year}</span>` : "";
          return `<td class="mono" style="color:${TONE_COLOR[tn]}">${escape(fmtCell(cell?.value, scale, unit))}${year}</td>`;
        })
        .join("");
      const medianCell = includeMedian
        ? `<td class="mono med">${escape(fmtCell(medians[p]?.value, scale, unit))}<span class="year">n=${medians[p]?.n ?? 0}</span></td>`
        : "";
      const unitLabel = scale === "index" ? t(`${P}.index_unit`) : unit;
      return `<tr>
        <td class="param"><b>${escape(paramName(p, lang))}</b><span class="unit">${escape(unitLabel)}</span></td>
        ${cells}${medianCell}
      </tr>`;
    })
    .join("");

  const docTitle = t(`${P}.doc_title`);
  const subtitle = scale === "index" ? t(`${P}.doc_subtitle_index`) : t(`${P}.doc_subtitle_value`);
  const methodology = scale === "index" ? t(`${P}.doc_methodology_index`) : t(`${P}.doc_methodology_value`);

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<title>${escape(docTitle)} · ${isoList.map(escape).join(" · ")}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  * { box-sizing: border-box; }
  html, body { font-family: ui-sans-serif, -apple-system, "Helvetica Neue", Arial, sans-serif; color: #12151a; margin: 0; padding: 0; font-size: 9.5pt; line-height: 1.3; }
  .mono { font-family: ui-monospace, "SF Mono", Menlo, monospace; }
  .kicker { font-family: ui-monospace, monospace; font-size: 7.5pt; text-transform: uppercase; letter-spacing: .18em; color: #11457e; }
  header { border-bottom: 2px solid #12151a; padding-bottom: 3mm; margin-bottom: 4mm; }
  h1 { font-size: 17pt; margin: 1mm 0 0; font-weight: 500; }
  .sub { font-size: 8.5pt; color: #4d545e; margin-top: 1mm; }
  table { width: 100%; border-collapse: collapse; font-size: 9pt; }
  th, td { text-align: left; padding: 1.6mm 2.5mm; border-bottom: 1px solid #e3e6ea; }
  thead th { font-size: 7.5pt; text-transform: uppercase; letter-spacing: .06em; color: #11457e; border-bottom: 1.5px solid #e3e6ea; }
  thead th.med, td.med { color: #6d7380; }
  .iso { font-size: 6.5pt; color: #6d7380; }
  .year { display: block; font-size: 6.5pt; color: #6d7380; margin-top: .3mm; }
  td.param { color: #12151a; }
  td.param .unit { display: block; font-family: ui-monospace, monospace; font-size: 6.5pt; color: #6d7380; margin-top: .3mm; }
  tbody tr:nth-child(even) { background: #fafbfc; }
  .footer { margin-top: 5mm; padding-top: 2mm; border-top: 1px solid #e3e6ea; font-size: 7.5pt; color: #4d545e; }
  @media print { .no-print { display: none; } }
  .print-bar { position: fixed; top: 0; left: 0; right: 0; padding: 6px 12px; background: #12151a; color: #ffffff; font-family: ui-monospace, monospace; font-size: 11px; display: flex; gap: 12px; align-items: center; }
  .print-bar button { background: #11457e; border: 0; color: #ffffff; padding: 4px 10px; font-family: inherit; font-size: 11px; cursor: pointer; border-radius: 2px; }
  .print-bar button.sec { background: #4d545e; color: #ffffff; }
</style>
</head>
<body>
<div class="print-bar no-print">
  <span>Futuros · ${escape(docTitle)} · ${isoList.map(escape).join(" · ")}</span>
  <button onclick="window.print()">${escape(t(`${P}.btn_print`))}</button>
  <button class="sec" onclick="window.close()">${escape(t(`${P}.btn_close`))}</button>
</div>
<div style="padding-top: 28px;" class="no-print"></div>

<header>
  <div class="kicker">${escape(t(`${P}.doc_kicker`))}</div>
  <h1>${escape(docTitle)} · ${isoList.map(escape).join(" · ")}</h1>
  <div class="sub">${escape(subtitle)} · ${escape(today)}</div>
</header>

<table>
  <thead>
    <tr><th>${escape(t(`${P}.col_param`))}</th>${headCols}${medianHead}</tr>
  </thead>
  <tbody>${bodyRows}</tbody>
</table>

<div class="footer">${escape(methodology)}<br/><span class="mono">futuros.xyz · ${escape(t(`${P}.doc_generated`))}: ${escape(today)}</span></div>
</body>
</html>`;
}
