import { describe, expect, test } from "bun:test";
import { embedTokenFromSearch, installEmbedTokenFetch, isEmbedTokenShape, withEmbedTokenHeaders } from "./embed-token";

const ET = "ft_embed_" + "a".repeat(43);
const ORIGIN = "https://futuros.xyz";

describe("embedTokenFromSearch", () => {
  test("accepts the minted shape only", () => {
    expect(embedTokenFromSearch({ et: ET })).toBe(ET);
    expect(embedTokenFromSearch({ et: ` ${ET} ` })).toBe(ET);
    expect(embedTokenFromSearch({ et: "junk" })).toBeUndefined();
    expect(embedTokenFromSearch({ et: "ft_live_" + "a".repeat(48) })).toBeUndefined();
    expect(embedTokenFromSearch({})).toBeUndefined();
    expect(isEmbedTokenShape(ET)).toBe(true);
  });
});

describe("withEmbedTokenHeaders", () => {
  test("adds X-Embed-Token to same-origin /data/ URLs and keeps the caller's headers", () => {
    expect(new Headers(withEmbedTokenHeaders(undefined, "/data/x.json", ET, ORIGIN).headers).get("x-embed-token")).toBe(ET);
    const h = new Headers(withEmbedTokenHeaders({ headers: { a: "1" } }, `${ORIGIN}/data/x.json`, ET, ORIGIN).headers);
    expect(h.get("a")).toBe("1");
    expect(h.get("x-embed-token")).toBe(ET);
  });
  test("never tags other origins or non-data paths", () => {
    expect(withEmbedTokenHeaders({ method: "GET" }, "https://other.example/data/x.json", ET, ORIGIN)).toEqual({ method: "GET" });
    expect(withEmbedTokenHeaders(undefined, "/api/chat", ET, ORIGIN)).toEqual({});
    expect(withEmbedTokenHeaders(undefined, "https://us.i.posthog.com/e", ET, ORIGIN)).toEqual({});
  });
});

describe("installEmbedTokenFetch", () => {
  test("wraps fetch once, forwards the header on /data/ only, and is idempotent", async () => {
    const seen: Array<{ url: string; header: string | null }> = [];
    const target = {
      location: { origin: ORIGIN },
      fetch: (async (input: string | URL | Request, init?: RequestInit) => {
        seen.push({ url: String(input), header: new Headers(init?.headers).get("x-embed-token") });
        return new Response("{}");
      }) as typeof fetch,
    };
    installEmbedTokenFetch(ET, target);
    const wrapped = target.fetch;
    installEmbedTokenFetch(ET, target);
    expect(target.fetch).toBe(wrapped);
    await target.fetch("/data/parameter-cache/salud__MEX.json");
    await target.fetch("https://us.i.posthog.com/e");
    expect(seen).toEqual([
      { url: "/data/parameter-cache/salud__MEX.json", header: ET },
      { url: "https://us.i.posthog.com/e", header: null },
    ]);
  });
  test("a different token re-wraps the ORIGINAL fetch, not the previous wrapper (no header stacking)", async () => {
    const ET2 = "ft_embed_" + "b".repeat(43);
    const seen: Array<string | null> = [];
    const target = {
      location: { origin: ORIGIN },
      fetch: (async (_i: string | URL | Request, init?: RequestInit) => {
        seen.push(new Headers(init?.headers).get("x-embed-token"));
        return new Response("{}");
      }) as typeof fetch,
    };
    installEmbedTokenFetch(ET, target);
    installEmbedTokenFetch(ET2, target);
    await target.fetch("/data/metrics/registry.json");
    expect(seen).toEqual([ET2]);
  });
});
