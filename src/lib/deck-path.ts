/** The private investor deck. Chrome (nav, chat, install) stays off this path. */
export function isDeckPath(pathname: string): boolean {
  const bare = pathname.split("?")[0]?.split("#")[0] ?? "/";
  const path = bare.length > 1 && bare.endsWith("/") ? bare.slice(0, -1) : bare;
  return path === "/deck";
}
