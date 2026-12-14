// Accept-Language → the three product locales. Spanish is the default of the
// platform (CLAUDE.md), so anything unrecognised resolves to "es".

export type AuthLocale = "es" | "en" | "pt";
export const AUTH_LOCALES: readonly AuthLocale[] = ["es", "en", "pt"];

export function isAuthLocale(v: unknown): v is AuthLocale {
  return v === "es" || v === "en" || v === "pt";
}

export function pickLocale(acceptLanguage: string | null | undefined): AuthLocale {
  if (!acceptLanguage) return "es";
  const candidates = acceptLanguage
    .split(",")
    .map((part, i) => {
      const [tagRaw = "", ...params] = part.trim().split(";");
      const tag = tagRaw.trim().toLowerCase();
      let q = 1;
      for (const p of params) {
        const m = /^\s*q=([0-9.]+)\s*$/i.exec(p);
        if (m) q = Number(m[1]);
      }
      return { tag, q: Number.isFinite(q) ? q : 0, i };
    })
    .filter((c) => c.tag !== "" && c.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  for (const c of candidates) {
    const base = c.tag.split("-")[0];
    if (isAuthLocale(base)) return base;
  }
  return "es";
}
