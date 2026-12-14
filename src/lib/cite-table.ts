/**
 * Chat-table helpers: where a row's `[[cite:id]]` belongs.
 *
 * Two shapes arrive from the model and both used to underline the wrong thing:
 *
 *  · a trailing "Fuente" column — redundant once citations are inline, so it is
 *    dropped and its tokens move onto the row's figures;
 *  · a token parked in the row's LABEL cell ("Democracia liberal (V-Dem, 0–1)
 *    [[cite:vdem]]") — the underline then landed on the scale bound `1`, a
 *    number that is not a measurement at all.
 *
 * The rule this module enforces: **the citation goes under the measured
 * numbers, and under every one of them.** A row comparing 2020 / 2023 / 2025
 * underlines all three values, because each is a figure the source backs — not
 * the indicator's name, not the scale in its parentheses, not the derived Δ.
 */

const CITE_TOKEN_RE = /\[\[cite:([a-zA-Z0-9_\-:.]+)\]\]/g;

const SOURCE_COL_RE =
  /^(fuente?s?|source?s?|fonte?s?|referencia|reference|cita(?:ci[oó]n)?|cite?s?)$/i;

/**
 * Columns naming what the row IS rather than what it measures. Their digits are
 * scale bounds, statute numbers and model versions — never citable figures.
 */
const LABEL_COL_RE =
  /^(indicador|indicator|indicadores|pa[ií]s|country|pa[ií]ses|entidad|entity|estado|state|departamento|provincia|regi[oó]n|region|sector|categor[ií]a|category|dimensi[oó]n|dimension|variable|concepto|m[eé]trica|metric|medida|measure|item|[ií]tem|rubro|[aá]rea|area|nombre|name|instituci[oó]n|organismo|instrumento|ley|norma|programa|proyecto|pilar|tema)$/i;

const VALUE_COL_RE =
  /valor|value|tasa|rate|cobertura|coverage|dato|figure|n[uú]mero|amount|a[nñ]os?|years?|gini|[íi]ndice|score|puntaje|rank|ranking|esperanza|vida/i;

// `^[Δδ]` matches the bare "Δ" header AND the qualified "Δ 2020→2025" the chat
// actually emits — anchoring on `$` recognised only the bare one, so a Δ column
// with a range in its name was taking the row's citation like a measurement.
const TREND_COL_RE =
  /tendencia|trend|delta|variaci|change|cambio|evoluci|crecimiento|^[Δδ]\b|^[Δδ]\s|^[Δδ]$|^var\.?\b/i;

function cleanHeader(h: string): string {
  return h.replace(/\*\*/g, "").replace(CITE_TOKEN_RE, "").trim();
}

export function isSourceColumnHeader(header: string): boolean {
  return SOURCE_COL_RE.test(cleanHeader(header));
}

function hasMaterialFigure(cell: string): boolean {
  return /\d/.test(cell.replace(CITE_TOKEN_RE, "").replace(/\s+/g, " "));
}

function isYearOnly(cell: string): boolean {
  const clean = cell.replace(CITE_TOKEN_RE, "").replace(/\s+/g, "").trim();
  return /^\d{4}$/.test(clean);
}

function citeTokens(cell: string): string {
  return [...cell.matchAll(CITE_TOKEN_RE)].map((m) => m[0]).join(" ");
}

function stripCiteTokens(cell: string): string {
  return cell.replace(CITE_TOKEN_RE, "").replace(/\s{2,}/g, " ").trim();
}

function attachCitesToCell(cell: string, cites: string): string {
  if (!cites || cell.includes("[[cite:")) return cell;
  return `${cell.trim()} ${cites}`.trim();
}

function isTrendCell(cell: string): boolean {
  const clean = cell.replace(CITE_TOKEN_RE, "").replace(/\*\*/g, "").trim();
  // Signed percent deltas like +2,0% — not headline values like 10,3 %.
  return /^[+\-−↑↓▲▼]\s*\d[\d.,]*\s*%/.test(clean);
}

function isTrendColumnHeader(header: string): boolean {
  return TREND_COL_RE.test(cleanHeader(header));
}

/**
 * Is this the column that names the row? Either the header says so, or it is
 * the first column and nothing in its name claims to be a measure — the shape
 * of every comparison table the prompt asks for ("one row per entity").
 */
function isLabelColumn(header: string, index: number): boolean {
  const clean = cleanHeader(header);
  if (LABEL_COL_RE.test(clean)) return true;
  return index === 0 && !VALUE_COL_RE.test(clean) && !isTrendColumnHeader(clean);
}

/** Every cell in the row whose number the row's source actually backs. */
function citableCellIndexes(cells: string[], header: string[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i] ?? "";
    if (isLabelColumn(header[i] ?? "", i)) continue;
    if (isTrendColumnHeader(header[i] ?? "")) continue;
    if (isTrendCell(cell)) continue;
    if (!hasMaterialFigure(cell) || isYearOnly(cell)) continue;
    if (cell.includes("[[cite:")) continue;
    out.push(i);
  }
  return out;
}

/**
 * Drop a source column, lift any cite stranded in a label cell, and put the
 * row's citation under every figure it backs.
 */
export function normalizeTableCites(
  header: string[],
  rows: string[][],
): { header: string[]; rows: string[][] } {
  const srcIdx = header.findIndex(isSourceColumnHeader);
  const newHeader = srcIdx >= 0 ? header.filter((_, i) => i !== srcIdx) : header;

  const newRows = rows.map((row) => {
    const cells = srcIdx >= 0 ? row.filter((_, i) => i !== srcIdx) : [...row];
    let cites = srcIdx >= 0 ? citeTokens(row[srcIdx] ?? "") : "";

    // A token left in the row's name cell underlines whatever digit that name
    // ends with — the `1` of "(V-Dem, 0–1)". Take it out and re-home it.
    for (let i = 0; i < cells.length; i++) {
      if (!isLabelColumn(newHeader[i] ?? "", i)) continue;
      const stranded = citeTokens(cells[i] ?? "");
      if (!stranded) continue;
      cites = cites ? `${cites} ${stranded}` : stranded;
      cells[i] = stripCiteTokens(cells[i] ?? "");
    }

    if (!cites) return cells;

    const targets = citableCellIndexes(cells, newHeader);
    if (targets.length) {
      for (const t of targets) cells[t] = attachCitesToCell(cells[t] ?? "", cites);
      return cells;
    }

    // Nothing measurable in the row (a qualitative comparison): keep the
    // provenance visible on the last cell rather than dropping it.
    const fallback = Math.max(0, cells.length - 1);
    cells[fallback] = attachCitesToCell(cells[fallback] ?? "", cites);
    return cells;
  });

  return { header: newHeader, rows: newRows };
}
