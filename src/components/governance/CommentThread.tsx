import { useState } from "react";
import { useLang, useT } from "@/i18n/I18nProvider";
import { useCivic } from "@/auth/useCivic";

/**
 * CommentThread: identified comments on a proposal (civic_action kind=comment).
 * Replaces the pre-accounts CommentGate stub: the signed-in user is the author,
 * the display name comes from the account, and an author can withdraw.
 */
export function CommentThread({ proposalId }: { proposalId: string }) {
  const t = useT();
  const { lang } = useLang();
  const { data, isLoaded, write, revoke } = useCivic("comment", `proposal:${proposalId}`);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const comments = data?.items ?? [];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (draft.trim().length < 3 || busy) return;
    setBusy(true);
    await write({ text: draft.trim() });
    setDraft("");
    setBusy(false);
  }

  return (
    <section className="border border-[var(--hairline)] rounded-[2px] p-4 bg-[var(--paper)]">
      <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3">
        {t("components-governance-CommentThread.heading")}
      </div>
      <form onSubmit={submit} className="mb-4">
        <textarea
          rows={3}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t("components-governance-CommentThread.comment_placeholder")}
          className="w-full bg-[var(--bg)] border border-[var(--hairline)] rounded-[2px] px-2 py-1.5 text-[13px] text-[var(--ink)] resize-y"
        />
        <div className="flex items-center justify-between mt-2">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
            {t("components-governance-CommentThread.char_count", { count: draft.length })}
          </span>
          <button
            type="submit"
            disabled={busy || !isLoaded || draft.trim().length < 3}
            className="font-mono text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-[2px] border border-[var(--accent)]/40 text-[var(--accent)] hover:bg-[var(--accent)]/10 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {t("components-governance-CommentThread.submit")}
          </button>
        </div>
      </form>
      <ul className="space-y-2">
        {comments.length === 0 && (
          <li className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
            {t("components-governance-CommentThread.empty")}
          </li>
        )}
        {comments.map((c) => (
          <li key={c.id} className="border border-[var(--hairline)] rounded-[2px] p-3 bg-[var(--bg)]">
            <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-1">
              <span>
                {String(c.payload.display_name ?? "")} · {new Date(c.created_at).toLocaleDateString(lang)}
              </span>
              {c.mine && (
                <button type="button" onClick={() => void revoke(c.id)} className="hover:text-[var(--bad)]">
                  {t("components-governance-CommentThread.withdraw")}
                </button>
              )}
            </div>
            <p className="text-[13px] leading-6 text-[var(--ink-2)]">{String(c.payload.text ?? "")}</p>
          </li>
        ))}
      </ul>
      <p className="font-mono text-[10px] tracking-wider text-[var(--ink-3)] mt-3">
        {t("components-governance-CommentThread.identified_note")}
      </p>
    </section>
  );
}
