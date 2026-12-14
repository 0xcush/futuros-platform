// Owner-or-admin visibility switch for a conversation or a saved item (spec
// §4.3). "org" binds the row to the ACTIVE organization; the server re-checks
// membership, so this only decides what to offer. Conversations go through
// the PATCH /api/conversations/:id, saved items through PATCH /api/orgs/saved.
import { useState } from "react";
import { useActiveOrg } from "@/auth/AuthProvider";
import { sharingApi } from "@/auth/org-api";
import { WorkspaceApiError } from "@/auth/workspace-api";
import { toast } from "@/components/ui/Toast";
import { useT } from "@/i18n/I18nProvider";
import { haptic } from "@/lib/haptics";

export type ShareKind = "conversation" | "saved_item";
export type Visibility = "private" | "org";

interface Props {
  kind: ShareKind;
  id: string;
  visibility: Visibility;
  onChanged?: (next: Visibility) => void;
}

export function ShareToOrgToggle({ kind, id, visibility, onChanged }: Props) {
  const t = useT();
  const activeOrg = useActiveOrg();
  const [busy, setBusy] = useState(false);
  const shared = visibility === "org";

  const flip = async () => {
    if (busy) return;
    const next: Visibility = shared ? "private" : "org";
    if (next === "org" && !activeOrg) {
      haptic.warn();
      toast(t("routes-org.share_no_org"), { tone: "warn" });
      return;
    }
    setBusy(true);
    try {
      await (kind === "conversation" ? sharingApi.setConversation(id, next) : sharingApi.setSaved(id, next));
      haptic.success();
      onChanged?.(next);
    } catch (e) {
      haptic.warn();
      const code = e instanceof WorkspaceApiError ? e.code : "";
      toast(code === "no_active_org" ? t("routes-org.share_no_org") : code === "conflict" ? t("routes-org.share_conflict") : t("routes-org.share_error"), {
        tone: "warn",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={shared}
      aria-label={t("routes-org.share_toggle")}
      disabled={busy}
      onClick={() => void flip()}
      className={`tap-bounce inline-flex items-center gap-2 rounded-full border px-3 min-h-[44px] sm:min-h-[32px] text-xs ${
        shared ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--hairline)] text-[var(--ink-2)]"
      }`}
    >
      <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${shared ? "bg-[var(--accent)]" : "bg-[var(--ink-3)]"}`} />
      {shared ? t("routes-org.share_on") : t("routes-org.share_off")}
    </button>
  );
}
