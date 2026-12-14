// Own-traffic exemption: the internal-fetch header must fail CLOSED on a real
// deployment (an unset/default token is a publicly-known constant, so honoring it in
// production would let any client suppress its own counting with one static header).

import { test, expect } from "bun:test";
import { isInternalFetch, internalFetchHeaders, INTERNAL_HEADER } from "./internal.js";

function hdrs(v: string | null): { get(name: string): string | null } {
  return { get: (n: string) => (n === INTERNAL_HEADER && v !== null ? v : null) };
}

test("isInternalFetch: no header is never internal", () => {
  expect(isInternalFetch(hdrs(null), {})).toBe(false);
});

test("isInternalFetch: a configured secret requires an exact match", () => {
  const env = { SCRAPE_INTERNAL_TOKEN: "s3cret" };
  expect(isInternalFetch(hdrs("s3cret"), env)).toBe(true);
  expect(isInternalFetch(hdrs("1"), env)).toBe(false);
  expect(isInternalFetch(hdrs("wrong"), env)).toBe(false);
});

test("isInternalFetch: unset/default token is honored OUTSIDE production only", () => {
  // No secret, non-production: permissive so local corpus grounding isn't counted.
  expect(isInternalFetch(hdrs("1"), {})).toBe(true);
  expect(isInternalFetch(hdrs("1"), { VERCEL_ENV: "preview" })).toBe(true);
  // No secret in PRODUCTION: fail closed — a publicly-known static header must not
  // suppress counting (that would be a total detection bypass).
  expect(isInternalFetch(hdrs("1"), { VERCEL_ENV: "production" })).toBe(false);
  // The built-in default value "1" counts as "no secret" even if set explicitly.
  expect(isInternalFetch(hdrs("1"), { SCRAPE_INTERNAL_TOKEN: "1", VERCEL_ENV: "production" })).toBe(false);
  // An empty/whitespace token is "no secret".
  expect(isInternalFetch(hdrs("x"), { SCRAPE_INTERNAL_TOKEN: "   ", VERCEL_ENV: "production" })).toBe(false);
  // A real secret still works in production.
  expect(isInternalFetch(hdrs("s3cret"), { SCRAPE_INTERNAL_TOKEN: "s3cret", VERCEL_ENV: "production" })).toBe(true);
});

test("internalFetchHeaders emits the configured token, or the default when unset", () => {
  expect(internalFetchHeaders({ SCRAPE_INTERNAL_TOKEN: "s3cret" })[INTERNAL_HEADER]).toBe("s3cret");
  expect(internalFetchHeaders({})[INTERNAL_HEADER]).toBe("1");
});
