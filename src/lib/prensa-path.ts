/**
 * /prensa/<slug>: a confidential press brief. One segment only (trailing slash
 * allowed). These pages sit outside the login wall and outside the app chrome
 * (no nav, chat, install prompt or onboarding).
 */
export function prensaSlugFromPath(pathname: string): string | null {
  const bare = pathname.split("?")[0]?.split("#")[0] ?? "/";
  const m = /^\/prensa\/([^/]+)\/?$/.exec(bare);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]!);
  } catch {
    return null;
  }
}

export function isPrensaPath(pathname: string): boolean {
  return prensaSlugFromPath(pathname) !== null;
}
