// Header account control: avatar or initial, name and email, a link
// to /cuenta and sign-out. Rendered by TopNav when a session exists. The same
// two actions are repeated in the hamburger sheet (AccountSheetSection) because
// the bar itself has no room for the avatar below `sm` (see TopNav's tier math).
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useT } from "@/i18n/I18nProvider";
import { haptic } from "@/lib/haptics";
import { signOut } from "./AuthProvider";
import { useWorkspaceUser, type WorkspaceUser } from "./workspace-auth";

function initialOf(u: WorkspaceUser): string {
  const src = (u.name ?? u.email).trim();
  return (src[0] ?? "?").toUpperCase();
}

function Avatar({ user, size = 28 }: { user: WorkspaceUser; size?: number }) {
  const style = { width: size, height: size };
  if (user.image) {
    return <img src={user.image} alt="" referrerPolicy="no-referrer" style={style} className="rounded-full object-cover border border-[var(--hairline)]" />;
  }
  return (
    <span style={style} aria-hidden className="rounded-full grid place-items-center border border-[var(--hairline)] bg-[var(--paper-2)] font-mono text-[11px] text-[var(--accent)]">
      {initialOf(user)}
    </span>
  );
}

export function AccountMenu({ className = "" }: { className?: string }) {
  const t = useT();
  const { user } = useWorkspaceUser();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) return null;
  return (
    <div ref={root} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => {
          haptic.tick();
          setOpen((o) => !o);
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("nav.account_menu")}
        className="tap-target inline-flex items-center justify-center"
      >
        <Avatar user={user} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full mt-2 z-40 w-[240px] bg-[var(--bg)] border border-[var(--hairline)] rounded-[2px] shadow-xl p-3">
          <div className="kicker text-[var(--ink-3)]">{t("nav.signed_in_as")}</div>
          <div className="text-[13px] text-[var(--ink)] truncate">{user.name ?? user.email}</div>
          {user.name && <div className="text-[11px] text-[var(--ink-3)] truncate mb-2">{user.email}</div>}
          <Link
            to={"/cuenta" as never}
            role="menuitem"
            onClick={() => setOpen(false)}
            className="block min-h-[44px] leading-[44px] font-mono text-[11px] uppercase tracking-wider text-[var(--accent)] hover:text-[var(--accent-2)] border-t border-[var(--hairline)] mt-2"
          >
            {t("nav.account")}
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => void signOut()}
            className="block w-full text-left min-h-[44px] font-mono text-[11px] uppercase tracking-wider text-[var(--ink-2)] hover:text-[var(--bad)] border-t border-[var(--hairline)]"
          >
            {t("nav.sign_out")}
          </button>
        </div>
      )}
    </div>
  );
}

/** The same two actions inside the hamburger sheet (every width). */
export function AccountSheetSection({ onNavigate }: { onNavigate: () => void }) {
  const t = useT();
  const { user } = useWorkspaceUser();
  if (!user) return null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2.5 min-w-0">
        <Avatar user={user} size={32} />
        <div className="min-w-0">
          <div className="text-[13px] text-[var(--ink)] truncate">{user.name ?? user.email}</div>
          {user.name && <div className="text-[11px] text-[var(--ink-3)] truncate">{user.email}</div>}
        </div>
      </div>
      <div className="flex gap-2">
        <Link
          to={"/cuenta" as never}
          onClick={() => {
            haptic.tick();
            onNavigate();
          }}
          className="flex-1 text-center min-h-[44px] leading-[44px] border border-[var(--hairline)] hover:border-[var(--accent)] font-mono text-[11px] uppercase tracking-wider text-[var(--accent)]"
        >
          {t("nav.account")}
        </Link>
        <button
          type="button"
          onClick={() => void signOut()}
          className="flex-1 min-h-[44px] border border-[var(--hairline)] hover:border-[var(--bad)] font-mono text-[11px] uppercase tracking-wider text-[var(--ink-2)] hover:text-[var(--bad)]"
        >
          {t("nav.sign_out")}
        </button>
      </div>
    </div>
  );
}
