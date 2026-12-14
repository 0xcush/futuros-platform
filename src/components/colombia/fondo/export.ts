import type { FondoLedgerEntry, FondoLedgerFile } from "@/types/colombia";

/**
 * Open-data serialization of the ledger, done in the browser.
 *
 * A fund that publishes "every peso exposed" and then hands the citizen a PDF has
 * not published anything, so the same rows the table renders leave the page as
 * CSV or JSON with their hashes attached — the hash columns are what let a third
 * party re-verify the chain offline, which is the only version of transparency
 * that survives a change of government.
 */

/** Column order of the CSV. Hash columns last: they are for machines, not readers. */
export const LEDGER_CSV_COLUMNS = [
  "id",
  "ts",
  "direction",
  "amount_cop",
  "amount_usd",
  "counterparty",
  "counterparty_type",
  "instrument",
  "project_id",
  "description",
  "doc_url",
  "hash",
  "prev_hash",
] as const;

/** RFC-4180 quoting: wrap in quotes when the value could break a cell, double inner quotes. */
export function csvCell(value: unknown): string {
  if (value === undefined || value === null) return "";
  const s = String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ledgerToCsv(entries: FondoLedgerEntry[]): string {
  const rows = [LEDGER_CSV_COLUMNS.join(",")];
  for (const e of entries) {
    const record = e as unknown as Record<string, unknown>;
    rows.push(LEDGER_CSV_COLUMNS.map((c) => csvCell(record[c])).join(","));
  }
  return rows.join("\n");
}

/**
 * JSON export of the current (filtered) view, keeping the file envelope so the
 * download is self-describing: whoever opens it reads the synthetic flag and the
 * source note before the first row.
 */
export function ledgerToJson(file: FondoLedgerFile, entries: FondoLedgerEntry[]): string {
  const { entries: _all, ...meta } = file;
  void _all;
  return JSON.stringify(
    {
      ...meta,
      count: entries.length,
      exported_at: new Date().toISOString(),
      export_note:
        "Exportado desde /colombia/fondo-milagro. La cadena de hashes se verifica con sha256(prev_hash + JSON canónico de la entrada sin su hash).",
      entries,
    },
    null,
    2,
  );
}

/** File-safe stamp for a download name: `2026-08-13`. */
export function exportStamp(now: Date): string {
  return now.toISOString().slice(0, 10);
}
