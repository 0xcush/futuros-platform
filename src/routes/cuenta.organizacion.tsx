// /cuenta/organizacion: create an organization, edit it, manage members,
// invitations, ownership, and what is shared with it. Role gates here
// only decide what to OFFER; every rule is enforced by /api/orgs/* and
// re-checked against `member` rows. State comes from the session store
// (useSession / useActiveOrg); there is no Better Auth SDK on this page.
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useActiveOrg, useSession } from "@/auth/AuthProvider";
import { orgApi, sharingApi, switchActiveOrg, type OrgDetail, type OrgRole } from "@/auth/org-api";
import { useAuthStore } from "@/auth/session-store";
import { WorkspaceApiError } from "@/auth/workspace-api";
import { PageShell } from "@/components/PageShell";
import { ShareToOrgToggle } from "@/components/ShareToOrgToggle";
import { toast } from "@/components/ui/Toast";
import { useLang, useT } from "@/i18n/I18nProvider";
import { haptic } from "@/lib/haptics";
import { track } from "@/lib/analytics";

const box = "bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 sm:p-5 mb-6";
const h2 = "font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3";
const input =
  "w-full min-h-[44px] bg-[var(--bg)] border border-[var(--hairline)] focus:border-[var(--accent)]/60 rounded-[2px] px-3 py-2 text-[16px] sm:text-[13px] text-[var(--ink)] outline-none disabled:opacity-50";
const btn =
  "tap-bounce font-mono text-[11px] uppercase tracking-wider px-4 py-2 min-h-[44px] rounded-[2px] border border-[var(--accent)]/40 text-[var(--accent)] hover:bg-[var(--accent)]/10 disabled:opacity-40 disabled:cursor-not-allowed";
const btnDanger =
  "tap-bounce font-mono text-[11px] uppercase tracking-wider px-4 py-2 min-h-[44px] rounded-[2px] border border-[var(--bad)]/40 text-[var(--bad)] hover:bg-[var(--bad-soft)] disabled:opacity-40 disabled:cursor-not-allowed";

const ROLE_KEY: Record<OrgRole, string> = {
  owner: "routes-org.role_owner",
  admin: "routes-org.role_admin",
  member: "routes-org.role_member",
};
const RANK: Record<OrgRole, number> = { member: 1, admin: 2, owner: 3 };

export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

/** Server error code to the sentence the user should read. */
export function orgErrorKey(e: unknown, fallback = "routes-org.action_error"): string {
  if (!(e instanceof WorkspaceApiError)) return fallback;
  if (e.status === 429) return "routes-org.invite_throttled";
  switch (e.code) {
    case "last_owner":
      return "routes-org.last_owner";
    case "slug_taken":
      return "routes-org.create_slug_taken";
    case "too_many_organizations":
      return "routes-org.create_too_many";
    case "invite_cap":
      return "routes-org.invite_cap";
    case "already_invited":
      return "routes-org.invite_dup";
    case "already_member":
      return "routes-org.invite_member_exists";
    case "email_failed":
      return "routes-org.invite_email_failed";
    case "forbidden":
      return "routes-org.forbidden";
    default:
      return fallback;
  }
}

export function CuentaOrganizacionPage() {
  const t = useT();
  const qc = useQueryClient();
  const { status } = useSession();
  const activeId = useActiveOrg();
  const authed = status === "authed";
  const orgs = useQuery({ queryKey: ["orgs"], queryFn: orgApi.list, enabled: authed });
  const list = orgs.data ?? [];
  const activeOrg = list.find((o) => o.id === activeId) ?? null;

  const refreshAll = async () => {
    await useAuthStore.getState().load();
    await qc.invalidateQueries();
  };

  return (
    <PageShell crumb={t("routes-org.crumb")} title={t("routes-org.title")}>
      <p className="text-[14px] leading-7 text-[var(--ink-2)] mb-8 max-w-2xl">{t("routes-org.intro")}</p>

      <CreateSection
        onCreated={async (id) => {
          await switchActiveOrg(id);
          await qc.invalidateQueries();
        }}
      />

      <section className={box} aria-labelledby="org-pick">
        <h2 id="org-pick" className={h2}>{t("routes-org.pick_title")}</h2>
        {list.length === 0 ? (
          <p className="text-[13px] text-[var(--ink-3)]">{t("routes-org.pick_none")}</p>
        ) : (
          <ul className="divide-y divide-[var(--hairline)]">
            {list.map((o) => (
              <li key={o.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <span className="min-w-0 truncate">
                  {o.name} <span className="kicker text-[var(--ink-3)]">{t(ROLE_KEY[o.role])}</span>
                  {o.id === activeId && <span className="ml-2 kicker text-[var(--accent)]">{t("routes-org.pick_active")}</span>}
                </span>
                {o.id !== activeId && (
                  <button
                    type="button"
                    className={btn}
                    onClick={() => void switchActiveOrg(o.id).then(() => qc.invalidateQueries()).catch(() => toast(t("routes-org.switch_error"), { tone: "warn" }))}
                  >
                    {t("routes-org.pick_open")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {authed && !activeOrg && list.length > 0 && <p className="text-[13px] text-[var(--ink-2)] mb-6">{t("routes-org.no_active")}</p>}
      {activeOrg && <ActiveOrg orgId={activeOrg.id} onChanged={refreshAll} />}
    </PageShell>
  );
}

function CreateSection({ onCreated }: { onCreated: (id: string) => Promise<void> }) {
  const t = useT();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!touched) setSlug(slugify(name));
  }, [name, touched]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const org = await orgApi.create(name.trim(), slug);
      track("org_created");
      haptic.success();
      toast(t("routes-org.create_ok"), { tone: "success" });
      setName("");
      setSlug("");
      setTouched(false);
      await onCreated(org.id);
    } catch (err) {
      haptic.warn();
      toast(t(orgErrorKey(err, "routes-org.create_error")), { tone: "warn" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={box} aria-labelledby="org-create">
      <h2 id="org-create" className={h2}>{t("routes-org.create_title")}</h2>
      <form onSubmit={submit} className="grid gap-3 max-w-md">
        <label className="block">
          <span className="kicker block mb-1">{t("routes-org.create_name")}</span>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("routes-org.create_name_placeholder")} required minLength={2} maxLength={80} />
        </label>
        <label className="block">
          <span className="kicker block mb-1">{t("routes-org.create_slug")}</span>
          <input
            className={`${input} font-mono`}
            value={slug}
            onChange={(e) => {
              setTouched(true);
              setSlug(e.target.value.toLowerCase());
            }}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            minLength={2}
            maxLength={48}
            required
          />
          <span className="block text-[11px] text-[var(--ink-3)] mt-1">{t("routes-org.create_slug_hint")}</span>
        </label>
        <div>
          <button type="submit" className={btn} disabled={busy}>{t("routes-org.create_submit")}</button>
        </div>
      </form>
    </section>
  );
}

function ActiveOrg({ orgId, onChanged }: { orgId: string; onChanged: () => Promise<void> }) {
  const t = useT();
  const { lang } = useLang();
  const qc = useQueryClient();
  const { user } = useSession();
  const myId = user?.id ?? "";
  const detail = useQuery({ queryKey: ["org-detail", orgId], queryFn: () => orgApi.detail(orgId) });
  const d = detail.data;
  const myRole: OrgRole = d?.my_role ?? "member";
  const isAdmin = RANK[myRole] >= RANK.admin;
  const isOwner = myRole === "owner";
  const reload = () => qc.invalidateQueries({ queryKey: ["org-detail", orgId] });

  async function act(run: () => Promise<unknown>, okKey?: string, after?: () => Promise<void>) {
    try {
      await run();
      if (okKey) toast(t(okKey), { tone: "success" });
      await reload();
      if (after) await after();
    } catch (err) {
      haptic.warn();
      toast(t(orgErrorKey(err)), { tone: "warn" });
    }
  }

  if (!d) return <div className="skeleton h-40" aria-busy="true" />;
  const org = d.organization;
  const members = [...d.members].sort((a, b) => a.name.localeCompare(b.name, lang));

  return (
    <>
      <section className={box} aria-labelledby="org-members">
        <h2 id="org-members" className={h2}>{org.name}</h2>
        <p className="kicker text-[var(--ink-3)] mb-3">
          {t("routes-org.your_role")}: {t(ROLE_KEY[myRole])} · {t("routes-org.members_title")} ({members.length})
        </p>
        <ul className="divide-y divide-[var(--hairline)]">
          {members.map((m) => {
            const self = m.user_id === myId;
            // Offer only what the server will accept: owners manage everyone, admins plain members.
            const canRemove = !self && isAdmin && (isOwner || RANK[m.role] < RANK.admin);
            return (
              <li key={m.member_id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]">
                <div className="min-w-0">
                  <div className="truncate">
                    {m.name} {self && <span className="kicker text-[var(--ink-3)]">({t("routes-org.you")})</span>}
                  </div>
                  {m.email && <div className="font-mono text-[11px] text-[var(--ink-3)] truncate">{m.email}</div>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {isOwner && !self ? (
                    <select
                      aria-label={t("routes-org.col_role")}
                      className={`${input} w-auto`}
                      value={m.role}
                      onChange={(e) => void act(() => orgApi.setRole(orgId, m.user_id, e.target.value as OrgRole), "routes-org.role_changed_ok")}
                    >
                      {(["member", "admin", "owner"] as OrgRole[]).map((r) => (
                        <option key={r} value={r}>{t(ROLE_KEY[r])}</option>
                      ))}
                    </select>
                  ) : (
                    <span className="kicker text-[var(--ink-2)]">{t(ROLE_KEY[m.role])}</span>
                  )}
                  {canRemove && (
                    <button
                      type="button"
                      className={btn}
                      onClick={() => {
                        if (window.confirm(t("routes-org.remove_confirm", { name: m.name }))) void act(() => orgApi.removeMember(orgId, m.user_id), "routes-org.removed_ok");
                      }}
                    >
                      {t("routes-org.remove")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="mt-4">
          <button
            type="button"
            className={btnDanger}
            onClick={() => {
              if (window.confirm(t("routes-org.leave_confirm", { org: org.name }))) void act(() => orgApi.leave(orgId), "routes-org.leave_ok", onChanged);
            }}
          >
            {t("routes-org.leave")}
          </button>
        </div>
      </section>

      {isAdmin && <EditSection detail={d} onSaved={reload} />}
      {isAdmin && <InviteSection detail={d} onChanged={reload} />}
      {isOwner && <TransferSection detail={d} myId={myId} onDone={async () => { await reload(); await qc.invalidateQueries({ queryKey: ["orgs"] }); }} />}
      {isOwner && <DeleteSection detail={d} onDeleted={onChanged} />}
      <SharedSection orgId={orgId} />
    </>
  );
}

function EditSection({ detail, onSaved }: { detail: OrgDetail & { ok: true }; onSaved: () => Promise<void> }) {
  const t = useT();
  const org = detail.organization;
  const [name, setName] = useState(org.name);
  const [slug, setSlug] = useState(org.slug);
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await orgApi.update(org.id, { ...(name.trim() !== org.name ? { name: name.trim() } : {}), ...(slug !== org.slug ? { slug } : {}) });
      toast(t("routes-org.edit_ok"), { tone: "success" });
      await onSaved();
    } catch (err) {
      haptic.warn();
      toast(t(orgErrorKey(err, "routes-org.edit_error")), { tone: "warn" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={box} aria-labelledby="org-edit">
      <h2 id="org-edit" className={h2}>{t("routes-org.edit_title")}</h2>
      <form onSubmit={save} className="grid gap-3 max-w-md">
        <label className="block">
          <span className="kicker block mb-1">{t("routes-org.edit_name")}</span>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} />
        </label>
        <label className="block">
          <span className="kicker block mb-1">{t("routes-org.edit_slug")}</span>
          <input
            className={`${input} font-mono`}
            value={slug}
            disabled={org.slug_locked}
            onChange={(e) => setSlug(e.target.value.toLowerCase())}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            minLength={2}
            maxLength={48}
          />
          <span className="block text-[11px] text-[var(--ink-3)] mt-1">{org.slug_locked ? t("routes-org.edit_slug_locked") : t("routes-org.edit_slug_once")}</span>
        </label>
        <div>
          <button type="submit" className={btn} disabled={busy}>{t("routes-org.edit_save")}</button>
        </div>
      </form>
    </section>
  );
}

function InviteSection({ detail, onChanged }: { detail: OrgDetail & { ok: true }; onChanged: () => Promise<void> }) {
  const t = useT();
  const orgId = detail.organization.id;
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await orgApi.invite(orgId, email.trim(), role);
      toast(t("routes-org.invite_ok"), { tone: "success" });
      setEmail("");
      await onChanged();
    } catch (err) {
      haptic.warn();
      toast(t(orgErrorKey(err, "routes-org.invite_error")), { tone: "warn" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={box} aria-labelledby="org-invite">
      <h2 id="org-invite" className={h2}>{t("routes-org.invite_title")}</h2>
      <form onSubmit={submit} className="grid gap-3 max-w-md">
        <label className="block">
          <span className="kicker block mb-1">{t("routes-org.invite_email")}</span>
          <input className={input} type="email" inputMode="email" autoComplete="off" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="block">
          <span className="kicker block mb-1">{t("routes-org.invite_role")}</span>
          <select className={input} value={role} onChange={(e) => setRole(e.target.value as "member" | "admin")}>
            <option value="member">{t("routes-org.role_member")}</option>
            <option value="admin">{t("routes-org.role_admin")}</option>
          </select>
        </label>
        <div>
          <button type="submit" className={btn} disabled={busy}>{t("routes-org.invite_submit")}</button>
        </div>
      </form>
      <h3 className="kicker mt-6 mb-2">{t("routes-org.pending_title")}</h3>
      {detail.invitations.length === 0 ? (
        <p className="text-[13px] text-[var(--ink-3)]">{t("routes-org.pending_none")}</p>
      ) : (
        <ul className="divide-y divide-[var(--hairline)]">
          {detail.invitations.map((i) => (
            <li key={i.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <span className="min-w-0 truncate">
                <span className="font-mono text-[12px]">{i.email}</span> <span className="kicker text-[var(--ink-3)]">{t(ROLE_KEY[i.role])} · {t("routes-org.pending_expires", { date: i.expires_at.slice(0, 10) })}</span>
              </span>
              <button
                type="button"
                className={btn}
                onClick={() =>
                  void orgApi
                    .cancelInvite(orgId, i.id)
                    .then(onChanged)
                    .catch(() => toast(t("routes-org.action_error"), { tone: "warn" }))
                }
              >
                {t("routes-org.cancel_invite")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TransferSection({ detail, myId, onDone }: { detail: OrgDetail & { ok: true }; myId: string; onDone: () => Promise<void> }) {
  const t = useT();
  const others = detail.members.filter((m) => m.user_id !== myId);
  const [target, setTarget] = useState("");
  if (others.length === 0) return null;
  const chosen = others.find((m) => m.user_id === target);
  return (
    <section className={box} aria-labelledby="org-transfer">
      <h2 id="org-transfer" className={h2}>{t("routes-org.transfer_title")}</h2>
      <p className="text-[13px] text-[var(--ink-2)] mb-3 max-w-xl">{t("routes-org.transfer_intro")}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block min-w-[220px]">
          <span className="kicker block mb-1">{t("routes-org.transfer_pick")}</span>
          <select className={input} value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="" />
            {others.map((m) => (
              <option key={m.user_id} value={m.user_id}>{m.name}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={btn}
          disabled={!chosen}
          onClick={() => {
            if (!chosen || !window.confirm(t("routes-org.transfer_confirm", { name: chosen.name }))) return;
            void orgApi
              .transfer(detail.organization.id, chosen.user_id)
              .then(() => {
                toast(t("routes-org.transfer_ok"), { tone: "success" });
                setTarget("");
                return onDone();
              })
              .catch((err) => toast(t(orgErrorKey(err)), { tone: "warn" }));
          }}
        >
          {t("routes-org.transfer_submit")}
        </button>
      </div>
    </section>
  );
}

function DeleteSection({ detail, onDeleted }: { detail: OrgDetail & { ok: true }; onDeleted: () => Promise<void> }) {
  const t = useT();
  const slug = detail.organization.slug;
  const [typed, setTyped] = useState("");
  return (
    <section className={box} aria-labelledby="org-delete">
      <h2 id="org-delete" className={h2}>{t("routes-org.delete_title")}</h2>
      <p className="text-[13px] text-[var(--ink-2)] mb-3 max-w-xl">{t("routes-org.delete_intro")}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block min-w-[220px]">
          <span className="kicker block mb-1">{t("routes-org.delete_confirm_label", { slug })}</span>
          <input className={`${input} font-mono`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </label>
        <button
          type="button"
          className={btnDanger}
          disabled={typed !== slug}
          onClick={() =>
            void orgApi
              .remove(detail.organization.id, typed)
              .then(() => {
                toast(t("routes-org.delete_ok"), { tone: "success" });
                return onDeleted();
              })
              .catch((err) => toast(t(orgErrorKey(err)), { tone: "warn" }))
          }
        >
          {t("routes-org.delete_submit")}
        </button>
      </div>
    </section>
  );
}

interface SharedRow {
  key: string;
  id: string;
  kind: "conversation" | "saved_item";
  title: string;
  visibility: "private" | "org";
  mine: boolean;
  /** Null owner = a former member's row. */
  owned: boolean;
}

function SharedSection({ orgId }: { orgId: string }) {
  const t = useT();
  const qc = useQueryClient();
  const rows = useQuery({
    queryKey: ["org-shared", orgId],
    queryFn: async () => {
      const [conv, mySaved, orgSaved] = await Promise.all([sharingApi.conversations(), sharingApi.mySaved().catch(() => []), sharingApi.orgSaved(orgId).catch(() => [])]);
      const conversations: SharedRow[] = conv
        .filter((c) => c.mine || (c.visibility === "org" && c.organization_id === orgId))
        .map((c) => ({ key: `c:${c.id}`, id: c.id, kind: "conversation", title: c.title, visibility: c.visibility, mine: c.mine, owned: c.owner_user_id !== null }));
      const seen = new Set<string>();
      const saved: SharedRow[] = [];
      for (const s of orgSaved) {
        seen.add(s.id);
        saved.push({ key: `s:${s.id}`, id: s.id, kind: "saved_item", title: s.name || s.kind, visibility: s.visibility, mine: s.mine, owned: s.owner_user_id !== null });
      }
      for (const s of mySaved) {
        if (!seen.has(s.id)) saved.push({ key: `s:${s.id}`, id: s.id, kind: "saved_item", title: s.name || s.kind, visibility: s.visibility, mine: true, owned: true });
      }
      return { conversations, saved };
    },
  });
  const groups = useMemo(
    () => [
      { key: "routes-org.shared_conversations", items: rows.data?.conversations ?? [] },
      { key: "routes-org.shared_saved", items: rows.data?.saved ?? [] },
    ],
    [rows.data],
  );
  return (
    <section className={box} aria-labelledby="org-shared">
      <h2 id="org-shared" className={h2}>{t("routes-org.shared_title")}</h2>
      <p className="text-[13px] text-[var(--ink-2)] mb-4 max-w-2xl">{t("routes-org.shared_intro")}</p>
      {groups.map((g) => (
        <div key={g.key} className="mb-5">
          <h3 className="kicker mb-2">{t(g.key)}</h3>
          {g.items.length === 0 ? (
            <p className="text-[13px] text-[var(--ink-3)]">{t("routes-org.shared_none")}</p>
          ) : (
            <ul className="divide-y divide-[var(--hairline)]">
              {g.items.map((r) => (
                <li key={r.key} className="py-2 flex items-center justify-between gap-3 text-[13px]">
                  <span className="min-w-0 truncate">
                    {r.title}
                    {r.visibility === "org" && !r.owned && <span className="ml-2 kicker text-[var(--ink-3)]">{t("routes-org.former_member")}</span>}
                    {r.visibility === "org" && r.owned && !r.mine && <span className="ml-2 kicker text-[var(--ink-3)]">{t("routes-org.from_member")}</span>}
                  </span>
                  {r.mine ? (
                    <ShareToOrgToggle kind={r.kind} id={r.id} visibility={r.visibility} onChanged={() => void qc.invalidateQueries({ queryKey: ["org-shared", orgId] })} />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </section>
  );
}
