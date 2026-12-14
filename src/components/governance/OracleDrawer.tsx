import { useEffect } from "react";
import { useLang, useT } from "@/i18n/I18nProvider";
import { paramBySlug } from "@/data/parameters";
import { countryName, paramAbbrev } from "@/lib/localize-geo";
import { useIsMobile } from "@/lib/use-media-query";
import { MobileSheet } from "@/components/ui/MobileSheet";
import type { Bill } from "./types";
import { FlagPill } from "./FlagPill";
import { ProvenanceFooter } from "./ProvenanceFooter";

interface OracleDrawerProps {
  bill: Bill | null;
  onClose: () => void;
}

export function OracleDrawer({ bill, onClose }: OracleDrawerProps) {
  const t = useT();
  const { lang } = useLang();
  const isMobile = useIsMobile();

  useEffect(() => {
    if (!bill) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bill, onClose]);

  if (!bill) return null;

  // Mobile: render via MobileSheet with built-in close + drag-to-dismiss.
  if (isMobile) {
    return (
      <MobileSheet
        open={!!bill}
        onClose={onClose}
        side="right"
        title={bill.bill_id}
      >
        <OracleDrawerContent bill={bill} />
      </MobileSheet>
    );
  }

  // Desktop: keep the existing aside + backdrop.
  return (
    <>
      <div
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 bg-black/50 z-40 transition-opacity"
      />
      <aside
        className="fixed top-0 right-0 bottom-0 w-[640px] bg-[var(--bg)] border-l border-[var(--hairline)] z-50 overflow-y-auto"
        aria-label={t("components-governance-OracleDrawer.aria_analysis", { billId: bill.bill_id })}
        role="dialog"
      >
        <header className="sticky top-0 bg-[var(--bg)]/95 backdrop-blur border-b border-[var(--hairline)] px-5 py-4 z-10">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
                  {countryName(bill.country, lang) || bill.country} · {bill.bill_id} · {bill.date_introduced}
                </span>
                <FlagPill flag={bill.flag} />
              </div>
              <h2 className="text-[18px] leading-tight text-[var(--ink)] mb-1">{bill.title}</h2>
              <p className="font-mono text-[11px] text-[var(--ink-2)]">{bill.sponsor}</p>
            </div>
            <button
              onClick={onClose}
              className="tap-target text-[var(--ink-2)] hover:text-[var(--accent)] transition-colors"
              aria-label={t("components-governance-OracleDrawer.close")}
            >
              <span aria-hidden className="text-[18px] leading-none">×</span>
            </button>
          </div>
        </header>

        <OracleDrawerContent bill={bill} hideHeader />
      </aside>
    </>
  );
}

/**
 * Inner content of the oracle drawer. Both the desktop <aside> and the mobile
 * <MobileSheet> render this. `hideHeader` skips the kicker+title block when
 * the desktop path already painted its own sticky header.
 */
function OracleDrawerContent({
  bill,
  hideHeader = false,
}: {
  bill: Bill;
  hideHeader?: boolean;
}) {
  const t = useT();
  const { lang } = useLang();
  return (
    <div className={hideHeader ? "px-5 py-5 space-y-5" : "space-y-5"}>
      {!hideHeader && (
        <section>
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
              {countryName(bill.country, lang) || bill.country} · {bill.date_introduced}
            </span>
            <FlagPill flag={bill.flag} />
          </div>
          <h2 className="text-[18px] leading-tight text-[var(--ink)] mb-1">{bill.title}</h2>
          <p className="font-mono text-[11px] text-[var(--ink-2)]">{bill.sponsor}</p>
        </section>
      )}

      <section>
        <header className="flex items-center justify-between mb-2">
          <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]">
            {t("components-governance-OracleDrawer.status")}
          </h3>
        </header>
        <p className="text-[13px] text-[var(--ink)]">{bill.status}</p>
      </section>

      <section>
        <header className="flex items-center justify-between mb-2">
          <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]">
            {t("components-governance-OracleDrawer.oracle_flag")}
          </h3>
        </header>
        <p className="text-[13px] text-[var(--ink)]">{bill.flag_label}</p>
      </section>

      <section>
        <header className="flex items-center justify-between mb-2">
          <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]">
            {t("components-governance-OracleDrawer.parameters_touched")}
          </h3>
        </header>
        <ul className="flex flex-wrap gap-1">
          {bill.parameters.map((p) => {
            const param = paramBySlug(p);
            return (
              <li
                key={p}
                className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-2)] border border-[var(--hairline)] rounded-full px-2 py-0.5"
              >
                {param?.icon ?? "•"} {paramAbbrev(p, lang)}
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <header className="flex items-center justify-between mb-2">
          <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]">
            {t("components-governance-OracleDrawer.bill_excerpt")}
          </h3>
          {bill.synthetic_for_demo && (
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--warn)] border border-[var(--warn)]/40 bg-[var(--warn-soft)]/40 rounded-full px-2 py-0.5">
              {t("components-governance-OracleDrawer.synthetic_for_demo")}
            </span>
          )}
        </header>
        <blockquote className="text-[13px] leading-7 text-[var(--ink)] border-l-2 border-[var(--accent)]/40 pl-4 py-2 bg-[var(--paper-2)]/40">
          {bill.excerpt}
        </blockquote>
      </section>

      <section>
        <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)] mb-2">
          {t("components-governance-OracleDrawer.oracle_analysis")}
        </h3>
        <div className="space-y-3">
          <div>
            <h4 className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-1">
              {t("components-governance-OracleDrawer.what_it_says")}
            </h4>
            <p className="text-[13px] leading-7 text-[var(--ink)]">{bill.analysis.what_it_says}</p>
          </div>
          <div>
            <h4 className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-1">
              {t("components-governance-OracleDrawer.who_it_affects")}
            </h4>
            <p className="text-[13px] leading-7 text-[var(--ink)]">{bill.analysis.who_it_affects}</p>
          </div>
          <div>
            <h4 className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-1">
              {t("components-governance-OracleDrawer.what_to_watch")}
            </h4>
            <p className="text-[13px] leading-7 text-[var(--ink)]">{bill.analysis.what_to_watch}</p>
          </div>
        </div>
      </section>

      <ProvenanceFooter
        model={bill.ai_provenance.model}
        ranAt={bill.ai_provenance.ran_at}
        promptHash={bill.ai_provenance.prompt_hash}
        outputHash={bill.ai_provenance.output_hash}
      />
    </div>
  );
}
