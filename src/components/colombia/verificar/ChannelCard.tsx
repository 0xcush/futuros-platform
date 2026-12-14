import { Traced } from "@/components/Traced";
import { useT } from "@/i18n/I18nProvider";
import type { DonationChannel } from "./types";

/**
 * Full detail of one registry entry: the thing a donor compares against their
 * banking app before transferring. NIT, account numbers and the Bre-B key are
 * the real figures of this page, so each wears <Traced/> with its citation.
 */
export function ChannelDetail({ channel }: { channel: DonationChannel }) {
  const t = useT();
  const cite = channel.citations[0];
  return (
    <div className="mt-2 space-y-2">
      <div className="flex items-baseline flex-wrap gap-x-3 gap-y-1">
        <span className="text-sm text-[var(--ink)]">{channel.entity}</span>
        {channel.campaign && (
          <span className="font-mono text-[10px] text-[var(--ink-3)]">{channel.campaign}</span>
        )}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {channel.nit && (
          <div>
            <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
              {t("colombia-i.registry.col_nit")}
            </div>
            <div className="text-[var(--ink)] text-xs font-mono">
              <Traced display={channel.nit} cite={cite} strict />
            </div>
          </div>
        )}
        {channel.accounts.map((a) => (
          <div key={a.number}>
            <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
              {[a.bank, a.account_type ? t(`colombia-i.registry.type.${a.account_type}`) : null]
                .filter(Boolean)
                .join(" · ") || t("colombia-i.registry.col_accounts")}
            </div>
            <div className="text-[var(--ink)] text-xs font-mono">
              <Traced display={a.number} cite={cite} strict />
            </div>
          </div>
        ))}
        {channel.bre_b_key && (
          <div>
            <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
              {t("colombia-i.registry.bre_b")}
            </div>
            <div className="text-[var(--ink)] text-xs font-mono">
              <Traced display={channel.bre_b_key} cite={cite} strict />
            </div>
          </div>
        )}
      </div>
      <p className="text-xs text-[var(--ink-2)] leading-relaxed max-w-[68ch]">{channel.note_es}</p>
    </div>
  );
}
