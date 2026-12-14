import type { FondoLedgerEntry, FondoLedgerFile } from "@/types/colombia";
import { useT } from "@/i18n/I18nProvider";
import { downloadFile } from "@/lib/chat-export";
import { exportStamp, ledgerToCsv, ledgerToJson } from "./export";
import { Pill } from "./ui";

/**
 * «Datos abiertos» — the ledger leaves the page in a machine-readable form,
 * hashes included, so a journalist or a contraloría can re-verify the chain
 * without this site's cooperation. Same ethos as /datos-abiertos: the download
 * is the product, the page is just a viewer.
 *
 * The API block documents the endpoints a real deployment would expose. It is
 * labeled as a proposal, not shipped — publishing a curl example for a route
 * that 404s is exactly the kind of small lie this platform is built against.
 */
export function OpenDataPanel({
  file,
  entries,
  filteredEntries,
}: {
  file: FondoLedgerFile;
  entries: FondoLedgerEntry[];
  /** The rows currently on screen, so "export what I filtered" means that. */
  filteredEntries: FondoLedgerEntry[];
}) {
  const t = useT();
  const stamp = exportStamp(new Date());

  return (
    <div className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-5 py-4">
      <p className="max-w-[68ch] text-xs leading-relaxed text-[var(--ink-2)]">
        {t("colombia.fondo.open.body")}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Pill
          onClick={() =>
            downloadFile(
              `fondo-milagro-libro-mayor-${stamp}.csv`,
              ledgerToCsv(entries),
              "text/csv;charset=utf-8",
            )
          }
        >
          {t("colombia.fondo.open.csv_all", { n: String(entries.length) })}
        </Pill>
        <Pill
          onClick={() =>
            downloadFile(
              `fondo-milagro-libro-mayor-${stamp}.json`,
              ledgerToJson(file, entries),
              "application/json",
            )
          }
        >
          {t("colombia.fondo.open.json_all")}
        </Pill>
        <Pill
          onClick={() =>
            downloadFile(
              `fondo-milagro-filtrado-${stamp}.csv`,
              ledgerToCsv(filteredEntries),
              "text/csv;charset=utf-8",
            )
          }
        >
          {t("colombia.fondo.open.csv_filtered", { n: String(filteredEntries.length) })}
        </Pill>
      </div>

      <div className="mt-4 border-t border-[var(--hairline-2)] pt-3">
        <div className="kicker">{t("colombia.fondo.open.api_kicker")}</div>
        <p className="mt-1 max-w-[68ch] text-xs leading-relaxed text-[var(--ink-2)]">
          {t("colombia.fondo.open.api_note")}
        </p>
        <code className="mt-2 block overflow-x-auto whitespace-pre rounded-[2px] border border-[var(--hairline)] bg-[var(--bg-soft)] px-3 py-2 font-mono text-[10px] leading-relaxed text-[var(--ink-2)]">
          {[
            "GET /api/v1/fondo/entries?direction=in&type=multilateral&from=2026-08-12",
            "    → { count, entries: [FondoLedgerEntry], head_hash }",
            "GET /api/v1/fondo/entries/{id}",
            "    → FondoLedgerEntry + { chain_position, verified_at }",
            "GET /api/v1/fondo/head",
            "    → { head_hash, entries, generated_at }   # ancla publicable a diario",
            "GET /api/v1/fondo/totals?group_by=counterparty_type|sector|dept",
            "    → [{ key, amount_cop, amount_usd, entries }]",
            "GET /api/v1/fondo/projects/{project_id}/entries",
            "    → giros de un proyecto, para cruzar con SECOP II",
          ].join("\n")}
        </code>
      </div>
    </div>
  );
}
