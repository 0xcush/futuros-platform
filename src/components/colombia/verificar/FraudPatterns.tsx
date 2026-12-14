import { useT } from "@/i18n/I18nProvider";

const PATTERNS = ["p1", "p2", "p3", "p4"] as const;

/**
 * The four documented scam patterns: fake social-media accounts, fraudulent QR
 * codes, banking-credential phishing and the "trapped relative" call. Education
 * section, quiet cards, no invented specifics beyond the sourced patterns.
 */
export function FraudPatterns() {
  const t = useT();
  return (
    <section className="mt-8">
      <div className="kicker">{t("colombia-i.fraud.title")}</div>
      <p className="mt-1.5 text-xs text-[var(--ink-2)] leading-relaxed max-w-[68ch]">
        {t("colombia-i.fraud.note")}
      </p>
      <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
        {PATTERNS.map((p, i) => (
          <div key={p} className="border border-[var(--hairline)] rounded-[2px] px-4 py-3">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-[10px] text-[var(--ink-3)]">0{i + 1}</span>
              <span className="text-sm text-[var(--ink)]">{t(`colombia-i.fraud.${p}.title`)}</span>
            </div>
            <p className="mt-1.5 text-xs text-[var(--ink-2)] leading-relaxed">
              {t(`colombia-i.fraud.${p}.body`)}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-3 font-mono text-[11px] text-[var(--ink-2)]">{t("colombia-i.fraud.rule")}</p>
    </section>
  );
}
