import { useState } from "react";
import type { FondoLedgerEntry } from "@/types/colombia";
import { useT } from "@/i18n/I18nProvider";
import { useCalmEntry } from "@/components/colombia/shared/motion";
import { verifyChain, type ChainResult } from "./chain";
import { Chip, CopyButton } from "./ui";

/**
 * «Verificar cadena» — the button that makes the transparency claim falsifiable.
 *
 * It re-hashes the ledger the reader already downloaded, in the reader's own
 * browser, with WebCrypto and nothing else. No request leaves the page, so a
 * server that wanted to fake a green badge would have to fake it inside the
 * visitor's machine. That is the entire argument, and it is why the result line
 * prints the number of entries checked and the milliseconds it took: a verdict
 * that appears instantly with no work behind it is not evidence.
 */
export function VerifyPanel({
  entries,
  onResult,
}: {
  entries: FondoLedgerEntry[];
  onResult?: (result: ChainResult) => void;
}) {
  const t = useT();
  const [result, setResult] = useState<ChainResult | null>(null);
  const [running, setRunning] = useState(false);
  // The verdict arrives with one 240ms fade. A hash chain that verifies is not
  // an achievement to celebrate; it is the minimum this page promised.
  const entry = useCalmEntry();

  const run = async () => {
    setRunning(true);
    const r = await verifyChain(entries);
    setResult(r);
    setRunning(false);
    onResult?.(r);
  };

  const shareUrl =
    typeof window === "undefined" || !result?.head
      ? ""
      : `${window.location.origin}${window.location.pathname}?head=${result.head}`;

  return (
    <div className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-5 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={run}
          disabled={running}
          className="border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)] rounded-[2px] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.16em] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-contrast)] disabled:opacity-50"
        >
          {running ? t("colombia.fondo.verify.running") : t("colombia.fondo.verify.button")}
        </button>

        {result?.ok && (
          <span className={entry} role="status">
            <Chip tone="good">
              <span aria-hidden>✓</span>
              {t("colombia.fondo.verify.ok", { n: String(result.checked), ms: String(result.ms) })}
            </Chip>
          </span>
        )}
        {result && !result.ok && (
          <span className={entry} role="status">
            <Chip tone="bad">
              <span aria-hidden>✕</span>
              {t("colombia.fondo.verify.broken", {
                i: String((result.broken_index ?? 0) + 1),
                id: result.broken_id ?? "",
              })}
            </Chip>
          </span>
        )}
      </div>

      {result?.ok && result.head && (
        <div className="mt-3 border-t border-[var(--hairline-2)] pt-3">
          <div className="font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)]">
            {t("colombia.fondo.verify.head")}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <code className="font-mono text-[10px] break-all text-[var(--ink)]">{result.head}</code>
            <CopyButton
              value={result.head}
              label={t("colombia.fondo.copy")}
              copiedLabel={t("colombia.fondo.copied")}
            />
            {shareUrl && (
              <CopyButton
                value={shareUrl}
                label={t("colombia.fondo.verify.share")}
                copiedLabel={t("colombia.fondo.copied")}
              />
            )}
          </div>
        </div>
      )}

      {result && !result.ok && (
        <p className="mt-3 border-t border-[var(--hairline-2)] pt-3 text-xs leading-relaxed text-[var(--bad)]">
          {result.broken_reason === "prev_hash"
            ? t("colombia.fondo.verify.reason_prev")
            : t("colombia.fondo.verify.reason_hash")}
        </p>
      )}

      <p className="mt-3 max-w-[68ch] text-xs leading-relaxed text-[var(--ink-2)]">
        {t("colombia.fondo.verify.explain")}
      </p>
      <code className="mt-2 block overflow-x-auto whitespace-pre rounded-[2px] border border-[var(--hairline)] bg-[var(--bg-soft)] px-3 py-2 font-mono text-[10px] text-[var(--ink-2)]">
        {"hash(n) = sha256( prev_hash(n) + canonical(entrada n sin su hash) )\nprev_hash(0) = 0000…0000 (64 ceros)   ·   prev_hash(n) = hash(n-1)"}
      </code>
      <p className="mt-2 max-w-[68ch] text-xs leading-relaxed text-[var(--ink-3)]">
        {t("colombia.fondo.verify.tamper_hint")}
      </p>
    </div>
  );
}
