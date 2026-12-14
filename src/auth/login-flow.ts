// Pure helpers behind the /login screen — normalization, error-code → copy
// mapping, "is this a signup" detection, and the note the Google redirect
// leaves for AuthProvider so analytics still see the login. No React, no
// network; everything is unit-tested in login-flow.test.ts.
import type { AuthUser } from "./session-store";

export type LoginMethod = "otp" | "magic_link" | "google";

export interface LoginSearch {
  next?: string;
  token?: string;
  error?: string;
  lang?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return email.length > 3 && email.length <= 200 && EMAIL_RE.test(email);
}

/** Six ASCII digits out of whatever a phone keyboard or a paste produced. */
export function normalizeOtp(raw: string): string {
  return raw
    .replace(/[０-９]/g, (d) => String(d.charCodeAt(0) - 0xff10))
    .replace(/\D/g, "");
}

export function isValidOtp(otp: string): boolean {
  return /^\d{6}$/.test(otp);
}

/** Better Auth error code → `routes-login.*` key. Generic by default, on purpose. */
export function loginErrorKey(code: string | undefined | null): string {
  const c = (code ?? "").toUpperCase();
  if (c.includes("ATTEMPT")) return "routes-login.err_attempts";
  if (c.includes("OTP")) return "routes-login.err_code";
  if (c.includes("TOKEN")) return "routes-login.err_link";
  if (c.includes("USER_NOT_FOUND") || c.includes("SIGNUP")) return "routes-login.err_signup_disabled";
  if (c.includes("RATE") || c.includes("SEND")) return "routes-login.err_send";
  return "routes-login.err_generic";
}

/** A user created within the window is a signup, not a returning login. */
export function isNewUser(createdAt: string, now: number, windowMs = 120_000): boolean {
  const t = Date.parse(createdAt);
  if (!Number.isFinite(t)) return false;
  return now - t >= 0 && now - t < windowMs;
}

export function parseLoginSearch(s: Record<string, unknown>): LoginSearch {
  const out: LoginSearch = {};
  if (typeof s.next === "string") out.next = s.next;
  if (typeof s.token === "string") out.token = s.token;
  if (typeof s.error === "string") out.error = s.error;
  if (typeof s.lang === "string") out.lang = s.lang;
  return out;
}

export const PENDING_LOGIN_KEY = "futuros_auth_pending_v1";

type NoteStorage = Pick<Storage, "getItem" | "removeItem"> & Partial<Pick<Storage, "setItem">>;

export function rememberPendingLogin(storage: NoteStorage | null, method: LoginMethod): void {
  try {
    storage?.setItem?.(PENDING_LOGIN_KEY, method);
  } catch {
    /* private mode */
  }
}

export function consumePendingLogin(
  storage: Pick<Storage, "getItem" | "removeItem"> | null,
  user: AuthUser | null,
  now: number,
): { method: LoginMethod; newUser: boolean } | null {
  if (!storage || !user) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(PENDING_LOGIN_KEY);
    if (raw) storage.removeItem(PENDING_LOGIN_KEY);
  } catch {
    return null;
  }
  if (raw !== "otp" && raw !== "magic_link" && raw !== "google") return null;
  return { method: raw, newUser: isNewUser(user.createdAt, now) };
}

/** Injected Better Auth client calls for `sendLoginEmail` (keeps tests network-free). */
export interface SendLoginEmailDeps {
  email: string;
  /** Where the magic link lands after verify (usually `/login?next=…`). */
  callbackURL: string;
  lang: string;
  sendMagicLink: (args: { email: string; callbackURL: string }) => Promise<{ error?: { code?: string } | null }>;
  sendOtp: (args: {
    email: string;
    type: "sign-in";
    fetchOptions?: { headers?: Record<string, string> };
  }) => Promise<{ error?: { code?: string } | null }>;
}

/**
 * One email, two paths: call `/sign-in/magic-link`
 * FIRST so the URL is stashed, then `/email-otp/send-verification-otp` so the
 * OTP callback can take the stash and send a single email with both code and link.
 */
export async function sendLoginEmail(
  deps: SendLoginEmailDeps,
): Promise<{ ok: true } | { ok: false; code?: string }> {
  const magic = await deps.sendMagicLink({ email: deps.email, callbackURL: deps.callbackURL });
  // A magic-link failure still leaves a code-only email usable; proceed to OTP.
  void magic;
  const otp = await deps.sendOtp({
    email: deps.email,
    type: "sign-in",
    fetchOptions: { headers: { "x-futuros-lang": deps.lang } },
  });
  if (otp.error) return { ok: false, code: otp.error.code ?? "SEND_FAILED" };
  return { ok: true };
}
