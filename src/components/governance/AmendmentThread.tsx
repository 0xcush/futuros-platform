import { useState } from "react";
import { haptic } from "@/lib/haptics";
import { useLang, useT } from "@/i18n/I18nProvider";
import { useQueryClient } from "@tanstack/react-query";
import { useCivic } from "@/auth/useCivic";
import { civicApi } from "@/auth/workspace-api";
import type { Amendment } from "./types";

interface AmendmentThreadProps {
  proposalId: string;
}

export function AmendmentThread({ proposalId }: AmendmentThreadProps) {
  const t = useT();
  const { lang } = useLang();
  const target = `proposal:${proposalId}`;
  const { data, isLoaded, write, revoke, edit } = useCivic("amendment", target);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const amendments: Amendment[] = (data?.items ?? []).map((it) => ({
    id: it.id,
    proposalId,
    author: String(it.payload.display_name ?? ""),
    text: String(it.payload.text ?? ""),
    createdAt: it.created_at,
    endorsements: it.endorsements ?? 0,
    endorsed: it.endorsed_by_me ?? false,
    mine: it.mine,
    endorsementId: it.my_endorsement_id ?? null,
  }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    await write({ text: text.trim() });
    setText("");
    setBusy(false);
  }

  async function saveEdit() {
    if (!editing || editing.text.trim().length < 3) return;
    await edit(editing.id, editing.text.trim());
    setEditing(null);
  }

  const sorted = [...amendments].sort((a, b) => b.endorsements - a.endorsements);

  return (
    <section
      className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-5"
      aria-label={t("components-governance-AmendmentThread.section_aria")}
    >
      <header className="flex items-center justify-between mb-4 border-b border-[var(--hairline)] pb-3">
        <div>
          <h3 className="text-[14px] text-[var(--ink)] mb-0.5">{t("components-governance-AmendmentThread.heading")}</h3>
          <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
            {t(
              amendments.length === 1
                ? "components-governance-AmendmentThread.meta_one"
                : "components-governance-AmendmentThread.meta_other",
              { count: amendments.length },
            )}
          </p>
        </div>
      </header>

      <form onSubmit={submit} className="mb-5 space-y-2">
        <textarea
          placeholder={t("components-governance-AmendmentThread.text_placeholder")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          className="w-full bg-[var(--bg)] border border-[var(--hairline)] focus:border-[var(--accent)]/60 rounded-[2px] px-3 py-2 text-[13px] text-[var(--ink)] outline-none resize-y"
        />
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
            {t("components-governance-AmendmentThread.identified_note")}
          </span>
          <button
            type="submit"
            disabled={busy || !isLoaded || text.trim().length < 3}
            className="tap-bounce bg-[var(--accent)] text-[var(--bg)] disabled:bg-[var(--hairline)] disabled:text-[var(--ink-3)] font-mono text-[11px] uppercase tracking-wider px-4 py-2 min-h-[44px] rounded-[2px] hover:bg-[var(--accent-2)] transition-colors"
          >
            {t("components-governance-AmendmentThread.submit_button")}
          </button>
        </div>
      </form>

      <ul className="space-y-3">
        {sorted.length === 0 ? (
          <li className="font-mono text-[11px] text-[var(--ink-3)] uppercase tracking-wider text-center py-6 border border-dashed border-[var(--hairline)] rounded-[2px]">
            {t("components-governance-AmendmentThread.empty_state")}
          </li>
        ) : (
          sorted.map((a) => (
            <li key={a.id} className="bg-[var(--bg)]/60 border border-[var(--hairline)] rounded-[2px] p-3">
              <header className="flex items-center justify-between mb-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-2)]">{a.author}</span>
                <span className="font-mono text-[10px] tracking-wider text-[var(--ink-3)]">
                  {new Date(a.createdAt).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" })}
                </span>
              </header>
              {editing?.id === a.id ? (
                <div className="space-y-2 mb-3">
                  <textarea
                    value={editing.text}
                    onChange={(e) => setEditing({ id: a.id, text: e.target.value })}
                    rows={3}
                    className="w-full bg-[var(--bg)] border border-[var(--hairline)] rounded-[2px] px-3 py-2 text-[13px] text-[var(--ink)] outline-none resize-y"
                  />
                  <div className="flex gap-2">
                    <button type="button" onClick={() => void saveEdit()} className="font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-[2px] border border-[var(--accent)]/40 text-[var(--accent)]">
                      {t("components-governance-AmendmentThread.save_label")}
                    </button>
                    <button type="button" onClick={() => setEditing(null)} className="font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-[2px] border border-[var(--hairline)] text-[var(--ink-3)]">
                      {t("components-governance-AmendmentThread.cancel_label")}
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-[13px] leading-6 text-[var(--ink)] mb-3 whitespace-pre-wrap">{a.text}</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <EndorseButton amendment={a} target={target} />
                {a.mine && !editing && (
                  <>
                    <button type="button" onClick={() => setEditing({ id: a.id, text: a.text })} className="font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-[2px] border border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--ink)]">
                      {t("components-governance-AmendmentThread.edit_label")}
                    </button>
                    <button type="button" onClick={() => void revoke(a.id)} className="font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-[2px] border border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--bad)]">
                      {t("components-governance-AmendmentThread.withdraw_label")}
                    </button>
                  </>
                )}
              </div>
            </li>
          ))
        )}
      </ul>
    </section>
  );
}

/** One endorsement per person per amendment: civic_action kind=vote on amendment:<id>.
 *  Driven by the amendment list (counts, own endorsement id), so a thread of N
 *  amendments costs one request, not N. */
function EndorseButton({ amendment, target }: { amendment: Amendment; target: string }) {
  const t = useT();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  async function toggle() {
    if (busy) return;
    haptic.tick();
    setBusy(true);
    try {
      if (amendment.endorsementId) await civicApi.revoke(amendment.endorsementId);
      else await civicApi.write("vote", `amendment:${amendment.id}`, { value: "endorse" });
      await qc.invalidateQueries({ queryKey: ["civic", "amendment", target] });
    } catch {
      /* unchanged: the next refetch shows the truth */
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={busy}
      className={`tap-bounce tap-target font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-[2px] border transition-colors ${
        amendment.endorsed
          ? "bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent-2)]"
          : "bg-transparent border-[var(--hairline)] text-[var(--ink-3)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)]"
      }`}
      aria-pressed={amendment.endorsed}
    >
      {amendment.endorsed ? t("components-governance-AmendmentThread.endorsed_label") : t("components-governance-AmendmentThread.endorse_label")} · {amendment.endorsements}
    </button>
  );
}
