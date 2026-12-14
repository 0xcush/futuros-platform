import type { BankabilityCheck } from "@/types/pilot";
import { useT, useLang } from "@/i18n/I18nProvider";
import { pickLocalized } from "@/lib/localize-geo";
import { highlightFacts } from "./_highlight";

const STATUS_TONE: Record<BankabilityCheck["status"], { fill: string; ring: string; ink: string; label: string }> = {
  green:  { fill: "var(--accent-soft)", ring: "var(--accent)", ink: "var(--accent-2)", label: "✓" },
  yellow: { fill: "var(--warn-soft)",   ring: "var(--warn)",   ink: "var(--warn)",     label: "!" },
  red:    { fill: "var(--bad-soft)",    ring: "var(--bad)",    ink: "var(--bad)",      label: "✕" },
};

/**
 * Bankability15 — renders 10 or 15 bankability checks identically.
 * Each row reads as a status pill + question + evidence, with the status
 * color carried by a left rail so the eye can scan the column for reds.
 */
export function Bankability15({ checks }: { checks: BankabilityCheck[] }) {
  const t = useT();
  const { lang } = useLang();
  const total = checks.length;
  const greens = checks.filter((c) => c.status === "green").length;
  const yellows = checks.filter((c) => c.status === "yellow").length;
  const reds = checks.filter((c) => c.status === "red").length;
  const pctGreen = total ? Math.round((greens / total) * 100) : 0;

  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 md:p-5">
      <header className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div>
          <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)]">
            {t("pilots.section.bankability")}
          </h3>
          <div className="font-mono text-[13px] text-[var(--ink)] mt-1 tabular-nums">
            <span className="text-[var(--accent-2)]">{greens}</span>
            <span className="text-[var(--ink-3)]">/{total}</span>
            <span className="text-[var(--ink-3)] text-[11px] ml-2">{pctGreen}% green</span>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono">
          <Tally tone={STATUS_TONE.green} n={greens} />
          <Tally tone={STATUS_TONE.yellow} n={yellows} />
          <Tally tone={STATUS_TONE.red} n={reds} />
        </div>
      </header>

      {/* Density bar — visual at-a-glance of overall status */}
      <div className="flex h-1.5 mb-4 rounded-[1px] overflow-hidden border border-[var(--hairline)]">
        {checks.map((c, i) => (
          <span
            key={i}
            className="flex-1"
            style={{ background: (STATUS_TONE[c.status] ?? STATUS_TONE.yellow).ring }}
            title={`${c.id}: ${c.status}`}
          />
        ))}
      </div>

      <ol className="space-y-2">
        {checks.map((c, i) => {
          const tone = STATUS_TONE[c.status] ?? STATUS_TONE.yellow;
          return (
            <li
              key={c.id}
              // `minmax(0,1fr)` rather than a bare `1fr`: a `1fr` track takes
              // its automatic minimum from min-content, so a single unbreakable
              // token widens the whole row. `break-words` is the other half,
              // because containing the track still leaves such a token
              // overflowing its own line box. Measured with the header hidden,
              // so this is body content alone: the EN string
              // "Exogenous/endogenous/reputational/capture risks with
              // mitigation" is a 41-character slash-joined run Chrome will not
              // break, and it pushed the document to 417px at a 360px viewport
              // and at 390px; PT overflowed by 17px at 360. Spanish never trips
              // it, which is why a Spanish-only sweep read as clean.
              className="grid grid-cols-[22px_auto_minmax(0,1fr)] gap-3 items-start p-3 rounded-[2px] border border-[var(--hairline)] [&_*]:break-words"
              style={{ background: tone.fill, borderColor: tone.ring }}
            >
              <span className="text-[var(--ink-3)] font-mono text-[11px] tabular-nums mt-1">
                {String(i + 1).padStart(2, "0")}
              </span>
              <span
                className="inline-flex items-center justify-center w-5 h-5 rounded-full text-[11px] font-mono leading-none"
                style={{ background: tone.ring, color: "var(--bg)" }}
                aria-label={c.status}
              >
                {tone.label}
              </span>
              <div>
                <div className="text-[var(--ink)] leading-relaxed text-[14px]">
                  {pickLocalized(c, "question", lang)}
                </div>
                <div className="text-[var(--ink-2)] text-[13px] leading-relaxed mt-1">
                  {highlightFacts(pickLocalized(c, "evidence", lang))}
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      {total < 15 && (
        <div className="mt-3 text-[11px] font-mono text-[var(--ink-3)] opacity-70">
          Bankability {total}/15 · preguntas q11–q15 pendientes para este piloto.
        </div>
      )}
    </section>
  );
}

function Tally({ tone, n }: { tone: { ring: string; ink: string }; n: number }) {
  return (
    <span className="flex items-center gap-1 text-[var(--ink-2)] tabular-nums">
      <span className="inline-block w-2 h-2 rounded-full" style={{ background: tone.ring }} />
      <span style={{ color: tone.ink }}>{n}</span>
    </span>
  );
}

/** Backwards-compat alias — old imports still resolve. */
export const Bankability10 = Bankability15;
