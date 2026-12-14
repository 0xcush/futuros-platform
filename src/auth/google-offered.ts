// "Continue with Google" is off unless the build sets VITE_AUTH_GOOGLE=1
// (accounts email is the one login path by default). When on, it also needs a
// registered redirect URI: Google refuses wildcard hosts, so *.vercel.app
// previews cannot be registered and the button stays hidden there.
// localhost is exempt from Google's HTTPS rule and is registered for
// development.
export function isGoogleOffered(hostname: string, flag: string | undefined = import.meta.env?.VITE_AUTH_GOOGLE): boolean {
  if (flag !== "1") return false;
  const h = hostname.toLowerCase();
  if (h === "futuros.xyz" || h.endsWith(".futuros.xyz")) return true;
  if (h === "localhost" || h === "127.0.0.1") return true;
  return false;
}
