// The one JSON Response implementation. `json` defaults to `no-store` +
// `Vary: Cookie`: callers are authenticated or internal endpoints whose body
// must never sit in a shared cache. Endpoints that need different base headers
// (CORS, a shared cache, noindex) build their own `json` with `makeJson(base)`;
// per-call `headers` are merged over the base.

export const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  Vary: "Cookie",
} as const;

export type JsonFn = (payload: unknown, status?: number, headers?: Record<string, string>) => Response;

export function makeJson(base: Record<string, string>): JsonFn {
  return (payload, status = 200, headers = {}) =>
    new Response(JSON.stringify(payload), { status, headers: { ...base, ...headers } });
}

export const json: JsonFn = makeJson(JSON_HEADERS);
