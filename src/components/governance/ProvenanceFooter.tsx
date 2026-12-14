import { useT } from "@/i18n/I18nProvider";

interface ProvenanceFooterProps {
  model: string;
  ranAt: string;
  promptHash?: string;
  outputHash?: string;
  className?: string;
}

// A real SHA-256 digest is 64 hex chars. Demo seed data carried truncated
// 16-hex placeholders; never render those as if they were verifiable hashes.
function isRealSha256(h?: string): h is string {
  return !!h && /^sha256:[0-9a-f]{64}$/i.test(h);
}

export function ProvenanceFooter({
  model,
  ranAt,
  promptHash,
  outputHash,
  className = "",
}: ProvenanceFooterProps) {
  const t = useT();
  const d = new Date(ranAt);
  const stamp = isNaN(d.getTime())
    ? ranAt
    : `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 19)}Z`;
  const realPromptHash = isRealSha256(promptHash) ? promptHash : undefined;
  const realOutputHash = isRealSha256(outputHash) ? outputHash : undefined;

  return (
    <section
      className={`mt-6 border border-[var(--hairline)] bg-[var(--paper-2)]/40 rounded-[2px] ${className}`}
      aria-label={t("components-governance-ProvenanceFooter.aria_label")}
    >
      <header className="flex items-center justify-between px-3 py-2 border-b border-[var(--hairline)]">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]">
          {t("components-governance-ProvenanceFooter.title")}
        </span>
        <span className="font-mono text-[10px] text-[var(--ink-3)]">
          {t("components-governance-ProvenanceFooter.note")}
        </span>
      </header>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 px-3 py-3 font-mono text-[11px]">
        <div className="flex gap-2">
          <dt className="text-[var(--ink-3)] uppercase tracking-wider min-w-[64px]">model</dt>
          <dd className="text-[var(--ink)] break-all">{model}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-[var(--ink-3)] uppercase tracking-wider min-w-[64px]">run_at</dt>
          <dd className="text-[var(--ink)]">{stamp}</dd>
        </div>
        {realPromptHash && (
          <div className="flex gap-2">
            <dt className="text-[var(--ink-3)] uppercase tracking-wider min-w-[64px]">prompt#</dt>
            <dd className="text-[var(--ink)] break-all">{realPromptHash}</dd>
          </div>
        )}
        {realOutputHash && (
          <div className="flex gap-2">
            <dt className="text-[var(--ink-3)] uppercase tracking-wider min-w-[64px]">output#</dt>
            <dd className="text-[var(--ink)] break-all">{realOutputHash}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}
