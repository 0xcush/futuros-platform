// /invite/$id: accept or decline an organization invitation.
// Anonymous visitors go through the normal sign-in first (/login?next=/invite/<id>)
// and come back here; the server checks that the invitation was sent to the
// signed-in account's email, so a forwarded link does nothing for anyone else.
import { useEffect, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/auth/AuthProvider";
import { authOrgApi, switchActiveOrg, type InvitationView } from "@/auth/org-api";
import { loginUrlFor } from "@/auth/session-store";
import { PageShell } from "@/components/PageShell";
import { useT } from "@/i18n/I18nProvider";
import { haptic } from "@/lib/haptics";
import { track } from "@/lib/analytics";

const ROLE_KEY: Record<string, string> = {
  owner: "routes-org.role_owner",
  admin: "routes-org.role_admin",
  member: "routes-org.role_member",
};

const btn =
  "tap-bounce font-mono text-[11px] uppercase tracking-wider px-4 py-2 min-h-[44px] rounded-[2px] border border-[var(--accent)]/40 text-[var(--accent)] hover:bg-[var(--accent)]/10 disabled:opacity-40";
const btnQuiet =
  "tap-bounce font-mono text-[11px] uppercase tracking-wider px-4 py-2 min-h-[44px] rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--ink-3)] disabled:opacity-40";

export function InvitePage() {
  const t = useT();
  const qc = useQueryClient();
  const { id } = useParams({ strict: false }) as { id: string };
  const { status } = useSession();
  const [invite, setInvite] = useState<InvitationView | null | "invalid">(null);
  const [state, setState] = useState<"idle" | "busy" | "accepted" | "rejected">("idle");

  useEffect(() => {
    if (status === "loading") return;
    if (status === "anon") {
      window.location.assign(loginUrlFor(`/invite/${id}`, ""));
      return;
    }
    let live = true;
    authOrgApi
      .getInvitation(id)
      .then((d) => live && setInvite(d && d.status === "pending" ? d : "invalid"))
      .catch(() => live && setInvite("invalid"));
    return () => {
      live = false;
    };
  }, [id, status]);

  async function accept() {
    setState("busy");
    try {
      const res = await authOrgApi.accept(id);
      const orgId = res?.member?.organizationId ?? res?.invitation?.organizationId;
      // Make the new organization the active one, then re-read the session.
      if (orgId) await switchActiveOrg(orgId);
      track("org_invite_accepted");
      haptic.success();
      setState("accepted");
      await qc.invalidateQueries();
    } catch {
      haptic.warn();
      setInvite("invalid");
      setState("idle");
    }
  }

  async function reject() {
    setState("busy");
    try {
      await authOrgApi.reject(id);
      setState("rejected");
    } catch {
      setInvite("invalid");
      setState("idle");
    }
  }

  const ready = invite && invite !== "invalid";
  return (
    <PageShell crumb={t("routes-org.invite_page_crumb")} title={t("routes-org.invite_page_title")}>
      {invite === null && <p className="text-[14px] text-[var(--ink-2)]">{t("routes-org.invite_page_loading")}</p>}
      {invite === "invalid" && <p className="text-[14px] text-[var(--ink-2)] max-w-xl">{t("routes-org.invite_page_invalid")}</p>}
      {ready && state !== "accepted" && state !== "rejected" && (
        <div className="grid gap-5 max-w-xl">
          <p className="text-[15px] leading-7">
            {t("routes-org.invite_page_body", {
              inviter: invite.inviterEmail,
              org: invite.organizationName,
              role: t(ROLE_KEY[invite.role] ?? "routes-org.role_member"),
            })}
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className={btn} disabled={state === "busy"} onClick={() => void accept()}>
              {t("routes-org.invite_page_accept")}
            </button>
            <button type="button" className={btnQuiet} disabled={state === "busy"} onClick={() => void reject()}>
              {t("routes-org.invite_page_reject")}
            </button>
          </div>
        </div>
      )}
      {ready && state === "accepted" && (
        <div className="grid gap-3">
          <p className="text-[15px]">{t("routes-org.invite_page_accepted", { org: invite.organizationName })}</p>
          <Link to="/cuenta/organizacion" className="text-[var(--accent)] hover:underline text-[14px]">
            {t("routes-org.invite_page_go")}
          </Link>
        </div>
      )}
      {state === "rejected" && <p className="text-[15px]">{t("routes-org.invite_page_rejected")}</p>}
    </PageShell>
  );
}
