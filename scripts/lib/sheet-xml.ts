/**
 * SheetJS-compatible SpreadsheetML row/cell helpers for streaming large sheets.
 * Emits the same cell XML shapes as xlsx@0.20.3 community (t="str" / bare numbers /
 * omitted nulls / xml:space="preserve" on leading|trailing whitespace and newlines).
 */

const COLS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** 0-based column index → A, B, … Z, AA, … */
export function colLetters(index: number): string {
  if (index < 0) throw new RangeError(`colLetters: ${index}`);
  let n = index;
  let s = "";
  do {
    s = COLS[n % 26] + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

/** XML escape matching SheetJS worksheet string cells. */
export function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const needsVPreserve = (s: string): boolean =>
  s.length > 0 && (/^[\s]/.test(s) || /[\s]$/.test(s) || /[\n\r]/.test(s));

/** One `<c …>` or "" when the value is null/undefined (SheetJS omits those). */
export function sheetCellXml(col: number, row: number, value: unknown): string {
  const ref = `${colLetters(col)}${row}`;
  if (value == null) return "";
  if (typeof value === "boolean") {
    return `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
  }
  if (typeof value === "number") {
    if (Number.isNaN(value)) return `<c r="${ref}" t="e"><v>#VALUE!</v></c>`;
    if (!Number.isFinite(value)) return `<c r="${ref}" t="e"><v>#DIV/0!</v></c>`;
    // Match JS / SheetJS number rendering (incl. -0 → "0", large → scientific).
    const n = Object.is(value, -0) ? 0 : value;
    return `<c r="${ref}"><v>${String(n)}</v></c>`;
  }
  const s = String(value);
  const esc = xmlEscape(s);
  if (needsVPreserve(s)) {
    const nl = /[\n\r]/.test(s);
    if (nl) {
      return `<c r="${ref}" t="str" xml:space="preserve"><v xml:space="preserve">${esc}</v></c>`;
    }
    return `<c r="${ref}" t="str"><v xml:space="preserve">${esc}</v></c>`;
  }
  return `<c r="${ref}" t="str"><v>${esc}</v></c>`;
}

/** One `<row r="N">…</row>` (no trailing newline). */
export function sheetRowXml(rowNum: number, cells: unknown[]): string {
  let rowPreserve = false;
  const parts: string[] = [];
  for (let i = 0; i < cells.length; i++) {
    const v = cells[i];
    if (typeof v === "string" && /[\n\r]/.test(v)) rowPreserve = true;
    parts.push(sheetCellXml(i, rowNum, v));
  }
  const attr = rowPreserve ? ` r="${rowNum}" xml:space="preserve"` : ` r="${rowNum}"`;
  return `<row${attr}>${parts.join("")}</row>`;
}

/** SpreadsheetML worksheet header up to (not including) sheetData rows. */
export function sheetXmlHeader(dimensionRef: string): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<dimension ref="${dimensionRef}"/>` +
    "<sheetViews><sheetView workbookViewId=\"0\"/></sheetViews><sheetData>"
  );
}

/** Close sheetData + ignoredErrors + worksheet. */
export function sheetXmlFooter(dimensionRef: string): string {
  return (
    "</sheetData>" +
    `<ignoredErrors><ignoredError numberStoredAsText="1" sqref="${dimensionRef}"/></ignoredErrors>` +
    "</worksheet>"
  );
}
