// Cosmetic client guard. Boots the session store once, re-checks on
// tab focus (at most once a minute) and, if the session is gone while on a
// protected route, performs a DOCUMENT navigation to /login so the wall's
// cookie state and the SPA agree. Hooks read the zustand store directly; no
// React context is needed.
import { useEffect, type ReactNode } from "react";
import { isClientPublicPath } from "./public-paths";
import {
  loginUrlFor,
  shouldRecheck,
  useAuthStore,
  type AuthSession,
  type AuthStatus,
  type AuthUser,
} from "./session-store";
import { consumePendingLogin } from "./login-flow";
import { identifyLead, track } from "@/lib/analytics";

export function AuthProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    void useAuthStore
      .getState()
      .ensureLoaded()
      .then((status) => {
        // Google sign-in returns through a full redirect; the login page cannot
        // emit its events, so it leaves a note and we emit them here (no email).
        if (status !== "authed") return;
        const user = useAuthStore.getState().user;
        const pending = consumePendingLogin(safeSessionStorage(), user, Date.now());
        if (!pending || !user) return;
        track("auth_login", { method: pending.method, new_user: pending.newUser });
        if (pending.newUser) track("auth_signup", { method: pending.method });
        identifyLead(user.id, { auth_method: pending.method, locale: user.locale });
      });

    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const st = useAuthStore.getState();
      if (st.status === "loading" || !shouldRecheck(st.lastCheckedAt, Date.now())) return;
      void st.load().then((status) => {
        if (useAuthStore.getState().wallDisabled) return;
        if (status === "anon" && !isClientPublicPath(window.location.pathname)) {
          window.location.assign(loginUrlFor(window.location.pathname, window.location.search));
        }
      });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  return <>{children}</>;
}

function safeSessionStorage(): Pick<Storage, "getItem" | "removeItem"> | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export async function signOut(): Promise<void> {
  try {
    const { authClient } = await import("./client");
    await authClient.signOut();
  } catch {
    /* the cookie may already be gone; the wall decides either way */
  }
  useAuthStore.getState().clear();
  window.location.assign("/login");
}

export function useSession(): {
  status: AuthStatus;
  user: AuthUser | null;
  session: AuthSession | null;
  refresh: () => Promise<AuthStatus>;
  signOut: () => Promise<void>;
} {
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const session = useAuthStore((s) => s.session);
  return { status, user, session, refresh: () => useAuthStore.getState().load(), signOut };
}

export function useUser(): AuthUser | null {
  return useAuthStore((s) => s.user);
}

export function useActiveOrg(): string | null {
  return useAuthStore((s) => s.session?.activeOrganizationId ?? null);
}
