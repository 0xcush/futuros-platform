// SPA routes that render without a session. This is the CLIENT mirror of the
// wall allowlist (server/auth/wall.ts), restricted to routes the SPA itself
// serves — the static landing, /roles, /api/* never reach the router. The
// middleware remains the security boundary; this list only decides whether
// the root beforeLoad redirects before the first paint.
// "/investigacion" is exact: /investigacion/biblioteca still needs a session.
export const CLIENT_PUBLIC_PATHS = ["/login", "/invite", "/privacidad", "/terminos", "/embed", "/investigacion"] as const;

function normalize(pathname: string): string {
  const bare = pathname.split("?")[0]?.split("#")[0] ?? "/";
  if (bare.length > 1 && bare.endsWith("/")) return bare.slice(0, -1);
  return bare || "/";
}

export function isClientPublicPath(pathname: string): boolean {
  const p = normalize(pathname);
  for (const pre of CLIENT_PUBLIC_PATHS) {
    if (pre === "/invite" || pre === "/embed") {
      if (p.startsWith(`${pre}/`)) return true; // the bare prefix is not a route
    } else if (p === pre) {
      return true;
    }
  }
  return false;
}
