/**
 * The Futuros Institute invitation landing. Exactly `/investigacion` (with or
 * without a trailing slash); the paper library at `/investigacion/biblioteca`
 * is a different surface and keeps the app chrome. Nav, chat, install prompt,
 * onboarding and the skip link stay off this path.
 */
export function isInvestigacionLandingPath(pathname: string): boolean {
  const bare = pathname.split("?")[0]?.split("#")[0] ?? "/";
  const path = bare.length > 1 && bare.endsWith("/") ? bare.slice(0, -1) : bare;
  return path === "/investigacion";
}
