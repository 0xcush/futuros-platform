// Client side of embed tokens. The iframe URL carries ?et=; the
// widget's corpus reads under /data/ must carry the same token as an
// X-Embed-Token header because a third-party iframe has no login cookie. The
// wrapper touches only same-origin /data/ URLs, so analytics and CDN requests
// are never tagged with the token. The edge only honours the few files the
// embedded views fetch (server/auth/embed-scope.ts), so this never widens access.
const SHAPE = /^ft_embed_[A-Za-z0-9_-]{43}$/;
const INSTALLED = Symbol.for("futuros.embedTokenFetch");

export function embedTokenFromSearch(search: Record<string, unknown>): string | undefined {
  const raw = typeof search.et === "string" ? search.et.trim() : "";
  return SHAPE.test(raw) ? raw : undefined;
}

export function isEmbedTokenShape(v: string): boolean {
  return SHAPE.test(v.trim());
}

function isSameOriginData(url: string, origin: string): boolean {
  if (url.startsWith("/data/")) return true;
  return origin !== "" && url.startsWith(`${origin}/data/`);
}

export function withEmbedTokenHeaders(init: RequestInit | undefined, url: string, token: string, origin: string): RequestInit {
  if (!isSameOriginData(url, origin)) return init ?? {};
  const headers = new Headers(init?.headers);
  headers.set("X-Embed-Token", token);
  return { ...(init ?? {}), headers };
}

interface FetchTarget {
  fetch: typeof fetch;
  location?: { origin: string };
}
type Wrapped = FetchTarget & { [INSTALLED]?: string; __futurosBaseFetch?: typeof fetch };

/** Idempotent per token. Installed synchronously while the embed route reads its
 *  params, i.e. before the first data effect fires. */
export function installEmbedTokenFetch(token: string, target: FetchTarget = globalThis as unknown as FetchTarget): void {
  const t = target as Wrapped;
  if (t[INSTALLED] === token) return;
  const origin = target.location?.origin ?? "";
  const base = t[INSTALLED] && t.__futurosBaseFetch ? t.__futurosBaseFetch : target.fetch;
  t.__futurosBaseFetch = base;
  t.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    return base(input, withEmbedTokenHeaders(init, url, token, origin));
  }) as typeof fetch;
  t[INSTALLED] = token;
}
