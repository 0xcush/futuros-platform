// Client-side session state. Cosmetic by design: the edge wall is
// the boundary; this store only makes the /login redirect instant and gives
// components `useUser()`. One fetch to /api/auth/get-session on boot, shared
// by the root beforeLoad and AuthProvider through ensureLoaded(); a re-check on
// tab focus (AuthProvider) catches sessions that expired while a tab was open.
//
// Kill switch (AUTH_WALL_DISABLED=1): the auth handler stamps
// `X-Futuros-Auth-Wall: disabled` on get-session; when present the client
// guard treats the visitor as allowed through (same as today minus the gate).
//
// Pure helpers are exported for bun:test (session-store.test.ts); nothing here
// touches window/document.
import { create } from "zustand";

export type Locale = "es" | "en" | "pt";
export type AuthStatus = "loading" | "anon" | "authed";
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** Response header the auth handler sets when AUTH_WALL_DISABLED=1. */
export const AUTH_WALL_HEADER = "x-futuros-auth-wall";
export const AUTH_WALL_DISABLED_VALUE = "disabled";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  image: string | null;
  emailVerified: boolean;
  locale: Locale;
  /** ISO timestamp; "" when the server did not send one. */
  createdAt: string;
}

export interface AuthSession {
  id: string;
  expiresAt: string;
  /** Set by the organization plugin; null = personal workspace. */
  activeOrganizationId: string | null;
}

export interface SessionPayload {
  user: AuthUser;
  session: AuthSession;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** Better Auth's get-session body (`null` or `{ session, user }`) → our shape. */
export function parseSessionPayload(json: unknown): SessionPayload | null {
  if (!json || typeof json !== "object") return null;
  const u = (json as { user?: Record<string, unknown> }).user;
  const s = (json as { session?: Record<string, unknown> }).session ?? {};
  if (!u || typeof u.id !== "string" || u.id.length === 0 || typeof u.email !== "string") return null;
  const locale: Locale = u.locale === "en" || u.locale === "pt" ? u.locale : "es";
  const createdAt = u.createdAt instanceof Date ? u.createdAt.toISOString() : str(u.createdAt);
  return {
    user: {
      id: u.id,
      email: u.email,
      name: str(u.name),
      image: typeof u.image === "string" && u.image ? u.image : null,
      emailVerified: u.emailVerified === true,
      locale,
      createdAt,
    },
    session: {
      id: str(s.id),
      expiresAt: s.expiresAt instanceof Date ? s.expiresAt.toISOString() : str(s.expiresAt),
      activeOrganizationId: typeof s.activeOrganizationId === "string" && s.activeOrganizationId ? s.activeOrganizationId : null,
    },
  };
}

export async function fetchSession(
  fetchImpl: FetchLike,
): Promise<{ payload: SessionPayload | null; wallDisabled: boolean }> {
  try {
    const res = await fetchImpl("/api/auth/get-session", {
      method: "GET",
      credentials: "same-origin",
      headers: { accept: "application/json" },
    });
    const wallDisabled = res.headers.get(AUTH_WALL_HEADER)?.toLowerCase() === AUTH_WALL_DISABLED_VALUE;
    if (res.status !== 200) return { payload: null, wallDisabled };
    return { payload: parseSessionPayload(await res.json()), wallDisabled };
  } catch {
    return { payload: null, wallDisabled: false };
  }
}

interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  session: AuthSession | null;
  lastCheckedAt: number;
  /** True when AUTH_WALL_DISABLED=1 on the server (client guard is a no-op). */
  wallDisabled: boolean;
  load(fetchImpl?: FetchLike): Promise<AuthStatus>;
  ensureLoaded(): Promise<AuthStatus>;
  clear(): void;
}

let inflight: Promise<AuthStatus> | null = null;

export const useAuthStore = create<AuthState>((set, get) => ({
  status: "loading",
  user: null,
  session: null,
  lastCheckedAt: 0,
  wallDisabled: false,
  async load(fetchImpl?: FetchLike) {
    const impl = fetchImpl ?? ((url, init) => globalThis.fetch(url, init));
    const { payload, wallDisabled } = await fetchSession(impl);
    const status: AuthStatus = payload ? "authed" : "anon";
    set({
      status,
      user: payload?.user ?? null,
      session: payload?.session ?? null,
      lastCheckedAt: Date.now(),
      wallDisabled,
    });
    return status;
  },
  ensureLoaded() {
    if (get().status !== "loading") return Promise.resolve(get().status);
    if (!inflight) {
      inflight = get()
        .load()
        .finally(() => {
          inflight = null;
        });
    }
    return inflight;
  },
  clear() {
    set({ status: "anon", user: null, session: null, lastCheckedAt: Date.now() });
  },
}));

/** Re-validate at most once a minute on tab focus. `lastCheckedAt <= 0` = never. */
export function shouldRecheck(lastCheckedAt: number, now: number, minIntervalMs = 60_000): boolean {
  if (lastCheckedAt <= 0) return true;
  return now - lastCheckedAt >= minIntervalMs;
}

export function loginUrlFor(pathname: string, search: string): string {
  return `/login?next=${encodeURIComponent(pathname + search)}`;
}

export function __resetAuthStore(): void {
  inflight = null;
  useAuthStore.setState({ status: "loading", user: null, session: null, lastCheckedAt: 0, wallDisabled: false });
}
