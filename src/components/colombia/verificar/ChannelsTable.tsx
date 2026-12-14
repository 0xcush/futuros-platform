import { Traced } from "@/components/Traced";
import { useT } from "@/i18n/I18nProvider";
import type { DonationChannel } from "./types";

/**
 * The registry IS the page: the full verified-channels table stays visible
 * whether or not anything was typed in the verifier, followed by the negative
 * registry (entities that do NOT collect money). Real data, no demo banner;
 * every NIT and account number wears its citation.
 */
export function ChannelsTable({ channels }: { channels: DonationChannel[] }) {
  const t = useT();
  const verified = channels.filter((c) => c.kind === "verificada");
  const negative = channels.filter((c) => c.kind === "no_recauda");

  return (
    <>
      <section id="canales-verificados" className="mt-8">
        <div className="kicker">{t("colombia-i.registry.title")}</div>
        <p className="mt-1.5 text-xs text-[var(--ink-2)] leading-relaxed max-w-[68ch]">
          {t("colombia-i.registry.note")}
        </p>
        <div className="mt-3 border border-[var(--hairline)] rounded-[2px] overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[720px]">
            <thead>
              <tr className="border-b border-[var(--hairline)]">
                <Th>{t("colombia-i.registry.col_entity")}</Th>
                <Th>{t("colombia-i.registry.col_campaign")}</Th>
                <Th>{t("colombia-i.registry.col_nit")}</Th>
                <Th>{t("colombia-i.registry.col_accounts")}</Th>
                <Th>{t("colombia-i.registry.col_note")}</Th>
              </tr>
            </thead>
            <tbody>
              {verified.map((c) => {
                const cite = c.citations[0];
                return (
                  <tr key={c.id} className="border-b border-[var(--hairline-2)] last:border-b-0 align-top hover:bg-[var(--paper-2)] transition-colors">
                    <td className="px-2.5 py-2">
                      <div className="flex items-start gap-1.5">
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0 mt-1"
                          style={{ background: "var(--good)" }}
                          aria-hidden
                        />
                        <span className="text-[13px] text-[var(--ink)]">{c.entity}</span>
                      </div>
                    </td>
                    <td className="px-2.5 py-2 font-mono text-[10px] text-[var(--ink-3)] whitespace-nowrap">
                      {c.campaign ?? "—"}
                    </td>
                    <td className="px-2.5 py-2 font-mono text-xs text-[var(--ink)] whitespace-nowrap">
                      {c.nit ? <Traced display={c.nit} cite={cite} strict /> : "—"}
                    </td>
                    <td className="px-2.5 py-2">
                      {c.accounts.map((a) => (
                        <div key={a.number} className="whitespace-nowrap">
                          <span className="font-mono text-xs text-[var(--ink)]">
                            <Traced display={a.number} cite={cite} strict />
                          </span>
                          <span className="font-mono text-[10px] text-[var(--ink-3)] ml-1.5">
                            {[a.bank, a.account_type ? t(`colombia-i.registry.type.${a.account_type}`) : null]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </div>
                      ))}
                      {c.bre_b_key && (
                        <div className="whitespace-nowrap">
                          <span className="font-mono text-xs text-[var(--ink)]">
                            <Traced display={c.bre_b_key} cite={cite} strict />
                          </span>
                          <span className="font-mono text-[10px] text-[var(--ink-3)] ml-1.5">
                            {t("colombia-i.registry.bre_b")}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="px-2.5 py-2 text-xs text-[var(--ink-2)] leading-relaxed min-w-[220px]">
                      {c.note_es}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-8">
        <div className="kicker" style={{ color: "var(--bad)" }}>
          {t("colombia-i.negative.title")}
        </div>
        <p className="mt-1.5 text-xs text-[var(--ink-2)] leading-relaxed max-w-[68ch]">
          {t("colombia-i.negative.note")}
        </p>
        <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3">
          {negative.map((c) => (
            <div
              key={c.id}
              className="border rounded-[2px] px-4 py-3"
              style={{ borderColor: "color-mix(in srgb, var(--bad) 40%, transparent)" }}
            >
              <div className="flex items-start gap-1.5">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0 mt-1"
                  style={{ background: "var(--bad)" }}
                  aria-hidden
                />
                <span className="text-[13px] text-[var(--ink)]">{c.entity}</span>
              </div>
              {c.statement_es && (
                <blockquote className="mt-2 text-xs text-[var(--ink-2)] leading-relaxed">
                  {c.statement_es}
                </blockquote>
              )}
              {c.statement_by && (
                <div className="mt-1.5 font-mono text-[10px] text-[var(--ink-3)]">
                  {c.statement_by}
                </div>
              )}
              <p className="mt-2 pt-2 border-t border-[var(--hairline-2)] text-xs text-[var(--ink-2)] leading-relaxed">
                {c.note_es}
              </p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th className="px-2.5 py-2 text-[9px] uppercase tracking-wider font-mono font-medium text-[var(--ink-3)]">
      {children}
    </th>
  );
}
