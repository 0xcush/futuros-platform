// `next` (post-login destination) validation — open-redirect guard.
//
// Pure, dependency-free, shared by the edge wall (builds `/login?next=`), the
// login page (consumes it via the `@server/auth/next-path` Vite alias) and the
// outreach hop test. The regex is the spec's verbatim; the extra rules are:
//   - no `/api…` segment (an attacker must not be able to bounce a fresh login
//     into a state-changing endpoint),
//   - never `/login` itself (redirect loop),
//   - never `/` (that is the static landing, not an SPA route — the index route
//     would only bounce to /atlas anyway),
//   - ≤ 2048 chars (URL sanity; Vercel's own limit is 14 KB).

export const NEXT_PATH_RE = /^\/(?!\/)[^\s]*$/;
export const NEXT_PATH_MAX = 2048;
export const DEFAULT_NEXT = "/atlas";

export function isSafeNextPath(s: string): boolean {
  if (s.length === 0 || s.length > NEXT_PATH_MAX) return false;
  if (!NEXT_PATH_RE.test(s)) return false;
  if (s.includes("\\")) return false;
  if (s === "/") return false;
  if (s === "/api" || s.startsWith("/api/") || s.startsWith("/api?")) return false;
  if (s === "/login" || s.startsWith("/login/") || s.startsWith("/login?")) return false;
  return true;
}

/** The destination to send a just-logged-in person to. Never throws. */
export function safeNextPath(raw: unknown, fallback: string = DEFAULT_NEXT): string {
  if (typeof raw !== "string") return fallback;
  return isSafeNextPath(raw) ? raw : fallback;
}
