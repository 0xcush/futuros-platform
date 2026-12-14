import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { authClient } from "@/auth/client";
import { isGoogleOffered } from "@/auth/google-offered";
import { signOut } from "@/auth/AuthProvider";
import { useAuthStore } from "@/auth/session-store";
import { accountApi, WorkspaceApiError } from "@/auth/workspace-api";
import { useWorkspaceUser } from "@/auth/workspace-auth";
import { PageShell } from "@/components/PageShell";
import { toast } from "@/components/ui/Toast";
import { useLang, useT } from "@/i18n/I18nProvider";
import { track } from "@/lib/analytics";

/**
 * /cuenta: profile, sessions, linked Google, export, delete.
 * Also hosts the Organizations and access section (organizations, API keys, embed tokens).
 */

interface SessionRow {
  id: string;
  token: string;
  createdAt: string | Date;
  updatedAt: string | Date;
  expiresAt: string | Date;
  ipAddress?: string | null;
  userAgent?: string | null;
}

interface AccountRow {
  id: string;
  providerId: string;
}

const box = "bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 sm:p-5 mb-6";
const h2 = "font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3";
const input =
  "w-full min-h-[44px] bg-[var(--bg)] border border-[var(--hairline)] focus:border-[var(--accent)]/60 rounded-[2px] px-3 py-2 text-[16px] sm:text-[13px] text-[var(--ink)] outline-none";
const btn =
  "tap-bounce font-mono text-[11px] uppercase tracking-wider px-4 py-2 min-h-[44px] rounded-[2px] border border-[var(--accent)]/40 text-[var(--accent)] hover:bg-[var(--accent)]/10 disabled:opacity-40 disabled:cursor-not-allowed";
const btnDanger =
  "tap-bounce font-mono text-[11px] uppercase tracking-wider px-4 py-2 min-h-[44px] rounded-[2px] border border-[var(--bad)]/40 text-[var(--bad)] hover:bg-[var(--bad-soft)] disabled:opacity-40 disabled:cursor-not-allowed";

function uaLabel(ua: string | null | undefined): string {
  if (!ua) return "·";
  const browser = /firefox/i.test(ua) ? "Firefox" : /edg/i.test(ua) ? "Edge" : /chrome|crios/i.test(ua) ? "Chrome" : /safari/i.test(ua) ? "Safari" : "Browser";
  const os = /iphone|ipad/i.test(ua) ? "iOS" : /android/i.test(ua) ? "Android" : /mac os/i.test(ua) ? "macOS" : /windows/i.test(ua) ? "Windows" : /linux/i.test(ua) ? "Linux" : "";
  return os ? `${browser} · ${os}` : browser;
}

function goToLogin(): void {
  useAuthStore.getState().clear();
  window.location.assign("/login");
}

export function CuentaPage() {
  const t = useT();
  const { lang, setLang } = useLang();
  const { user, pending } = useWorkspaceUser();

  return (
    <PageShell crumb={t("routes-cuenta.crumb")} title={t("routes-cuenta.title")}>
      <p className="text-[14px] leading-7 text-[var(--ink-2)] mb-8 max-w-2xl">{t("routes-cuenta.lede")}</p>
      {pending && <div className="skeleton h-40" aria-busy="true" />}
      {user && (
        <>
          <ProfileSection initialName={user.name ?? ""} email={user.email} initialLocale={user.locale} onLocale={setLang} />
          <AccessSection />
          <SessionsSection lang={lang} />
          <GoogleSection />
          <ExportSection />
          <DeleteSection email={user.email} />
        </>
      )}
    </PageShell>
  );
}

function ProfileSection({
  initialName,
  email,
  initialLocale,
  onLocale,
}: {
  initialName: string;
  email: string;
  initialLocale: "es" | "en" | "pt";
  onLocale: (l: "es" | "en" | "pt") => void;
}) {
  const t = useT();
  const [name, setName] = useState(initialName);
  const [locale, setLocale] = useState(initialLocale);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await authClient.updateUser({ name: name.trim().slice(0, 80), locale } as never);
    setBusy(false);
    if (r.error) {
      toast(t("routes-cuenta.profile_error"), { tone: "error" });
      return;
    }
    onLocale(locale);
    void useAuthStore.getState().load(); // header name + comment display name follow
    toast(t("routes-cuenta.profile_saved"), { tone: "success" });
  }

  return (
    <section className={box} aria-labelledby="cuenta-profile">
      <h2 id="cuenta-profile" className={h2}>{t("routes-cuenta.profile_heading")}</h2>
      <form onSubmit={save} className="grid gap-3 max-w-md">
        <label className="block">
          <span className="kicker block mb-1">{t("routes-cuenta.email_label")}</span>
          <input className={input} value={email} readOnly aria-readonly="true" />
        </label>
        <label className="block">
          <span className="kicker block mb-1">{t("routes-cuenta.name_label")}</span>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={t("routes-cuenta.name_placeholder")} />
        </label>
        <label className="block">
          <span className="kicker block mb-1">{t("routes-cuenta.locale_label")}</span>
          <select className={input} value={locale} onChange={(e) => setLocale(e.target.value as "es" | "en" | "pt")}>
            <option value="es">Español</option>
            <option value="en">English</option>
            <option value="pt">Português</option>
          </select>
        </label>
        <div>
          <button type="submit" className={btn} disabled={busy}>{t("routes-cuenta.profile_save")}</button>
        </div>
      </form>
    </section>
  );
}

function AccessSection() {
  const t = useT();
  const link = "block min-h-[44px] py-3 text-[13px] text-[var(--accent)] hover:underline";
  return (
    <section className={box} aria-labelledby="cuenta-access">
      <h2 id="cuenta-access" className={h2}>{t("routes-cuenta.access_heading")}</h2>
      <p className="text-[13px] text-[var(--ink-2)] mb-2">{t("routes-cuenta.access_lede")}</p>
      <nav className="divide-y divide-[var(--hairline)]">
        <Link to="/cuenta/organizacion" className={link}>{t("routes-cuenta.access_orgs")}</Link>
        <Link to="/cuenta/claves" className={link}>{t("routes-cuenta.access_keys")}</Link>
        <Link to="/cuenta/embeds" className={link}>{t("routes-cuenta.access_embeds")}</Link>
      </nav>
    </section>
  );
}

function SessionsSection({ lang }: { lang: string }) {
  const t = useT();
  const currentId = useAuthStore((s) => s.session?.id ?? null);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [busy, setBusy] = useState(false);

  async function load() {
    const list = await authClient.listSessions();
    setSessions(((list.data ?? []) as SessionRow[]).slice().sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()));
  }
  useEffect(() => {
    void load();
  }, []);

  async function revoke(token: string) {
    setBusy(true);
    await authClient.revokeSession({ token });
    await load();
    setBusy(false);
  }

  async function signOutEverywhere() {
    if (!window.confirm(t("routes-cuenta.sessions_everywhere_confirm"))) return;
    setBusy(true);
    await authClient.revokeSessions();
    setBusy(false);
    await signOut();
  }

  return (
    <section className={box} aria-labelledby="cuenta-sessions">
      <h2 id="cuenta-sessions" className={h2}>{t("routes-cuenta.sessions_heading")}</h2>
      <p className="text-[13px] text-[var(--ink-2)] mb-3">{t("routes-cuenta.sessions_lede")}</p>
      <ul className="divide-y divide-[var(--hairline)] mb-4">
        {sessions.map((s) => (
          <li key={s.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <div className="min-w-0">
              <div className="text-[var(--ink)]">
                {uaLabel(s.userAgent)}
                {s.id === currentId && <span className="ml-2 kicker text-[var(--accent)]">{t("routes-cuenta.sessions_current")}</span>}
              </div>
              <div className="kicker text-[var(--ink-3)]">
                {t("routes-cuenta.sessions_last_seen", { date: new Date(s.updatedAt).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" }) })}
              </div>
            </div>
            {s.id !== currentId && (
              <button type="button" className={btn} disabled={busy} onClick={() => void revoke(s.token)}>
                {t("routes-cuenta.sessions_revoke")}
              </button>
            )}
          </li>
        ))}
        {sessions.length === 0 && <li className="kicker py-2">{t("routes-cuenta.sessions_empty")}</li>}
      </ul>
      <button type="button" className={btnDanger} disabled={busy} onClick={() => void signOutEverywhere()}>
        {t("routes-cuenta.sessions_everywhere")}
      </button>
    </section>
  );
}

function GoogleSection() {
  const t = useT();
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [busy, setBusy] = useState(false);
  const googleRow = accounts.find((a) => a.providerId === "google");
  const linked = !!googleRow;
  const offered = typeof window !== "undefined" && isGoogleOffered(window.location.hostname);

  async function load() {
    const r = await authClient.listAccounts();
    setAccounts((r.data ?? []) as AccountRow[]);
  }
  useEffect(() => {
    if (offered) void load();
  }, [offered]);

  async function link() {
    setBusy(true);
    await authClient.linkSocial({ provider: "google", callbackURL: "/cuenta" });
    setBusy(false);
  }
  async function unlink() {
    if (!googleRow) return;
    setBusy(true);
    const r = await authClient.unlinkAccount({ accountId: googleRow.id });
    setBusy(false);
    if (r.error) toast(t("routes-cuenta.google_unlink_error"), { tone: "error" });
    await load();
  }

  if (!offered) return null;

  return (
    <section className={box} aria-labelledby="cuenta-google">
      <h2 id="cuenta-google" className={h2}>{t("routes-cuenta.google_heading")}</h2>
      <p className="text-[13px] text-[var(--ink-2)] mb-3">
        {linked ? t("routes-cuenta.google_linked") : t("routes-cuenta.google_not_linked")}
      </p>
      {linked ? (
        <button type="button" className={btn} disabled={busy} onClick={() => void unlink()}>{t("routes-cuenta.google_unlink")}</button>
      ) : (
        <button type="button" className={btn} disabled={busy} onClick={() => void link()}>{t("routes-cuenta.google_link")}</button>
      )}
    </section>
  );
}

function ExportSection() {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  async function request() {
    setBusy(true);
    try {
      const r = await accountApi.requestExport();
      track("account_export_requested", { parts: r.parts });
      setDone(t("routes-cuenta.export_sent", { parts: r.parts }));
    } catch (e) {
      const code = e instanceof WorkspaceApiError ? e.code : "error";
      toast(
        code === "rate_limited" ? t("routes-cuenta.export_rate_limited") : code === "not_configured" ? t("routes-cuenta.export_unavailable") : t("routes-cuenta.export_error"),
        { tone: "error" },
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={box} aria-labelledby="cuenta-export">
      <h2 id="cuenta-export" className={h2}>{t("routes-cuenta.export_heading")}</h2>
      <p className="text-[13px] text-[var(--ink-2)] mb-3">{t("routes-cuenta.export_lede")}</p>
      {done ? (
        <p className="text-[13px] text-[var(--accent-2)]">{done}</p>
      ) : (
        <button type="button" className={btn} disabled={busy} onClick={() => void request()}>{t("routes-cuenta.export_button")}</button>
      )}
    </section>
  );
}

function DeleteSection({ email }: { email: string }) {
  const t = useT();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const matches = typed.trim().toLowerCase() === email.trim().toLowerCase();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!matches || busy) return;
    if (!window.confirm(t("routes-cuenta.delete_confirm"))) return;
    setBusy(true);
    setBlocked(false);
    try {
      await accountApi.deleteAccount(typed);
      goToLogin();
    } catch (err) {
      const code = err instanceof WorkspaceApiError ? err.code : "error";
      if (code === "transfer_ownership_required") setBlocked(true);
      else toast(code === "email_mismatch" ? t("routes-cuenta.delete_mismatch") : t("routes-cuenta.delete_error"), { tone: "error" });
      setBusy(false);
    }
  }

  return (
    <section className={box} aria-labelledby="cuenta-delete">
      <h2 id="cuenta-delete" className={h2}>{t("routes-cuenta.delete_heading")}</h2>
      <p className="text-[13px] text-[var(--ink-2)] mb-3">{t("routes-cuenta.delete_lede")}</p>
      {blocked && (
        <p role="alert" className="text-[13px] text-[var(--bad)] mb-3">{t("routes-cuenta.delete_blocked_owner")}</p>
      )}
      <form onSubmit={submit} className="grid gap-3 max-w-md">
        <label className="block">
          <span className="kicker block mb-1">{t("routes-cuenta.delete_type_email")}</span>
          <input className={input} type="email" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={email} autoComplete="off" />
        </label>
        <div>
          <button type="submit" className={btnDanger} disabled={!matches || busy}>{t("routes-cuenta.delete_button")}</button>
        </div>
      </form>
    </section>
  );
}
