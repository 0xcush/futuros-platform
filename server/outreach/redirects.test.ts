import { test, expect } from "bun:test";
import {
  destinationWithOutreachQuery,
  isAllowedDestination,
  isOpaqueOutreachToken,
  lookupOutreachDestination,
  OUTREACH_COOKIE_MAX_AGE_SECONDS,
  outreachSetCookie,
  parseOutreachRedirects,
  OUTREACH_PRODUCT_LANDING_PATH,
  resolveHopLanding,
  tokenFromRequestUrl,
} from "./redirects";
import { existsSync } from "node:fs";
import path from "node:path";
import { isWallPublicPath } from "../auth/wall.js";
import { safeNextPath } from "../auth/next-path.js";

const UUID = "550e8400-e29b-41d4-a716-446655440000";

test("opaque token accepts UUID and nanoid, rejects email and names", () => {
  expect(isOpaqueOutreachToken(UUID)).toBe(true);
  expect(isOpaqueOutreachToken("AbCdEf12-_zz99xx")).toBe(true);
  expect(isOpaqueOutreachToken("ada@example.com")).toBe(false);
  expect(isOpaqueOutreachToken("Ada Lovelace")).toBe(false);
  expect(isOpaqueOutreachToken("short")).toBe(false);
});

test("parseOutreachRedirects reads token→url object and drops non-opaque keys", () => {
  const map = parseOutreachRedirects(
    JSON.stringify({
      [UUID]: "https://docs.futuros.xyz/plataforma/recorrido",
      "ada@example.com": "https://futuros.xyz/atlas",
      skip: "https://futuros.xyz/",
    }),
  );
  expect(map.get(UUID)).toBe("https://docs.futuros.xyz/plataforma/recorrido");
  expect(map.has("ada@example.com")).toBe(false);
  expect(map.size).toBe(1);
});

test("parseOutreachRedirects fails closed on junk and non-object shapes", () => {
  expect(parseOutreachRedirects(undefined).size).toBe(0);
  expect(parseOutreachRedirects("{").size).toBe(0);
  expect(parseOutreachRedirects("[]").size).toBe(0);
  expect(parseOutreachRedirects('"nope"').size).toBe(0);
  expect(
    parseOutreachRedirects(
      JSON.stringify([{ token: UUID, url: "https://futuros.xyz/atlas" }]),
    ).size,
  ).toBe(0);
});

test("allowlist accepts futuros hosts over https only", () => {
  expect(isAllowedDestination("https://futuros.xyz/atlas")).toBe(true);
  expect(isAllowedDestination("https://docs.futuros.xyz/")).toBe(true);
  expect(isAllowedDestination("https://v2.futuros.xyz/mercados")).toBe(true);
  expect(isAllowedDestination("https://www.futuros.xyz/")).toBe(false);
  expect(isAllowedDestination("http://futuros.xyz/atlas")).toBe(false);
  expect(isAllowedDestination("https://evil.com/")).toBe(false);
  expect(isAllowedDestination("https://futuros.xyz.evil.com/")).toBe(false);
  expect(isAllowedDestination("https://evil.com/?next=https://futuros.xyz")).toBe(false);
  expect(isAllowedDestination("https://user:pass@futuros.xyz/")).toBe(false);
});

test("lookup unknown token or disallowed dest is null (same failure)", () => {
  const env = {
    OUTREACH_REDIRECTS: JSON.stringify({
      [UUID]: "https://docs.futuros.xyz/plataforma/recorrido",
      "7c9e6679-7425-40de-944b-e07fc1f90ae7": "https://evil.example/phish",
    }),
  };
  expect(lookupOutreachDestination(UUID, env)).toBe("https://docs.futuros.xyz/plataforma/recorrido");
  expect(lookupOutreachDestination("00000000-0000-4000-8000-000000000000", env)).toBeNull();
  expect(lookupOutreachDestination("7c9e6679-7425-40de-944b-e07fc1f90ae7", env)).toBeNull();
  expect(lookupOutreachDestination("ada@example.com", env)).toBeNull();
});

test("www.futuros.xyz is not on the locked allowlist", () => {
  const env = {
    OUTREACH_REDIRECTS: JSON.stringify({
      [UUID]: "https://www.futuros.xyz/atlas",
    }),
  };
  expect(lookupOutreachDestination(UUID, env)).toBeNull();
});

test("tokenFromRequestUrl reads rewrite query or /o/{token} path", () => {
  expect(tokenFromRequestUrl(new URL(`https://futuros.xyz/api/o?token=${UUID}`))).toBe(UUID);
  expect(tokenFromRequestUrl(new URL(`https://futuros.xyz/o/${UUID}`))).toBe(UUID);
  expect(tokenFromRequestUrl(new URL(`https://futuros.xyz/api/o/${UUID}`))).toBe(UUID);
  expect(tokenFromRequestUrl(new URL("https://futuros.xyz/api/o"))).toBe("");
});

test("cookie is first-party, not HttpOnly, and HOST-ONLY on every host", () => {
  const c = outreachSetCookie(UUID);
  expect(c).toContain(`futuros_o=${UUID}`);
  expect(c).toContain("SameSite=Lax");
  expect(c).toContain("Secure");
  expect(c).not.toMatch(/HttpOnly/i);
  // No Domain attribute anywhere: a domain-scoped identity token would be
  // readable AND overwritable by every *.futuros.xyz subdomain, and would
  // coexist with the host-only cookie the client writes (src/lib/outreach.ts).
  expect(c).not.toContain("Domain=");
});

test("cookie lives one outreach cycle (90d), not a year", () => {
  expect(outreachSetCookie(UUID)).toContain(`Max-Age=${OUTREACH_COOKIE_MAX_AGE_SECONDS}`);
  expect(OUTREACH_COOKIE_MAX_AGE_SECONDS).toBe(7_776_000);
  expect(outreachSetCookie(UUID)).not.toContain("Max-Age=31536000");
});

test("a token can never inject a header: the gate rejects it and the encode escapes it", () => {
  const crlf = `${UUID}\r\nX-Injected: 1`;
  // Layer one — nothing shaped like this resolves to a destination, so no
  // caller ever reaches outreachSetCookie with it.
  expect(isOpaqueOutreachToken(crlf)).toBe(false);
  expect(lookupOutreachDestination(crlf, { OUTREACH_REDIRECTS: "{}" })).toBeNull();
  // Layer two — even called directly, the value cannot break out of the header.
  const c = outreachSetCookie(crlf);
  expect(c).not.toMatch(/[\r\n]/);
  expect(c).toContain("%0D%0A");
  expect(outreachSetCookie(`${UUID}; Domain=.evil.example`)).not.toContain("Domain=");
});

test("both product and docs dests carry the ?o= token", () => {
  expect(destinationWithOutreachQuery("https://futuros.xyz/atlas", UUID)).toBe(
    `https://futuros.xyz/atlas?o=${UUID}`,
  );
  // Docs used to be exempt and stitched off the shared-domain cookie; with a
  // host-only cookie the query param is its only channel.
  expect(destinationWithOutreachQuery("https://docs.futuros.xyz/plataforma/recorrido", UUID)).toBe(
    `https://docs.futuros.xyz/plataforma/recorrido?o=${UUID}`,
  );
  // Idempotent — a dest that already carries the token is returned untouched.
  expect(destinationWithOutreachQuery(`https://futuros.xyz/atlas?o=${UUID}`, UUID)).toBe(
    `https://futuros.xyz/atlas?o=${UUID}`,
  );
});

test("resolveHopLanding re-points static marketing shells at the product SPA", () => {
  expect(resolveHopLanding("https://futuros.xyz/", UUID)).toBe(`https://futuros.xyz/atlas?o=${UUID}`);
  expect(resolveHopLanding("https://futuros.xyz", UUID)).toBe(`https://futuros.xyz/atlas?o=${UUID}`);
  expect(resolveHopLanding("https://futuros.xyz/en", UUID)).toBe(
    `https://futuros.xyz/atlas?lang=en&o=${UUID}`,
  );
  expect(resolveHopLanding("https://futuros.xyz/pt/", UUID)).toBe(
    `https://futuros.xyz/atlas?lang=pt&o=${UUID}`,
  );
  expect(resolveHopLanding("https://v2.futuros.xyz/", UUID)).toBe(
    `https://v2.futuros.xyz/atlas?o=${UUID}`,
  );
  // Query on the stored destination (e.g. ?via= attribution) survives the re-point.
  expect(resolveHopLanding("https://futuros.xyz/?via=li", UUID)).toBe(
    `https://futuros.xyz/atlas?via=li&o=${UUID}`,
  );
});

test("resolveHopLanding leaves real product routes untouched", () => {
  expect(resolveHopLanding("https://futuros.xyz/mercados", UUID)).toBe(
    `https://futuros.xyz/mercados?o=${UUID}`,
  );
  expect(resolveHopLanding("https://futuros.xyz/atlas", UUID)).toBe(
    `https://futuros.xyz/atlas?o=${UUID}`,
  );
  // /en must match the whole segment, not a prefix of another route.
  expect(resolveHopLanding("https://futuros.xyz/enlaces", UUID)).toBe(
    `https://futuros.xyz/enlaces?o=${UUID}`,
  );
});

// The /atlas re-point is a PRODUCT-host repair: it exists because futuros.xyz/
// serves a static shell the SPA never boots on. docs.futuros.xyz is a separate
// VitePress deploy where every path is real and /atlas does not exist, so a
// re-point there would 404 the recipient. Docs destinations keep their own path
// and only gain `?o=` — which since the cookie went host-only is the ONLY
// channel carrying the token across the hop (see destinationWithOutreachQuery).
test("resolveHopLanding never re-points docs at the SPA, but still hands it the token", () => {
  expect(resolveHopLanding("https://docs.futuros.xyz/", UUID)).toBe(
    `https://docs.futuros.xyz/?o=${UUID}`,
  );
  expect(resolveHopLanding("https://docs.futuros.xyz/plataforma/recorrido", UUID)).toBe(
    `https://docs.futuros.xyz/plataforma/recorrido?o=${UUID}`,
  );
  // The docs root is `/` too — the shell map must not reach across hosts.
  for (const dest of [
    "https://docs.futuros.xyz/",
    "https://docs.futuros.xyz/en",
    "https://docs.futuros.xyz/pt",
  ]) {
    expect(new URL(resolveHopLanding(dest, UUID)).pathname).not.toBe("/atlas");
  }
});

// The whole point of the re-point is that the recipient can actually USE where
// they land. Two things outside this module can quietly break that, and both
// look green here: dropping /atlas from PUBLIC_GATE_PATHS would put a password
// wall in front of every product hop, and renaming the route file would 404 it.
// Either one reproduces the original GTM-E symptom (hop_redirect + $identify,
// zero client sessions) from a file nobody would think to check against outreach.
// The whole point of the re-point is that the recipient can actually USE where
// they land. The landing sits behind the login wall: the hop itself
// (/o/<token>) must stay public so the cookie is set, the wall then sends the
// recipient to /login?next=<landing?o=token>, and `next` must survive the
// open-redirect guard so the ?o= token still reaches analytics after login.
// Renaming the route file would 404 it. Any of the three reproduces the
// original GTM-E symptom (hop_redirect + $identify, zero client sessions).
test("the hop is public, its landing is walled, and the landing survives the login round-trip", () => {
  expect(isWallPublicPath(`/o/${UUID}`)).toBe(true);
  expect(isWallPublicPath(OUTREACH_PRODUCT_LANDING_PATH)).toBe(false);
  const landing = `${OUTREACH_PRODUCT_LANDING_PATH}?o=${UUID}`;
  expect(safeNextPath(landing)).toBe(landing);

  const route = path.join(
    import.meta.dir,
    "..",
    "..",
    "src",
    "routes",
    `${OUTREACH_PRODUCT_LANDING_PATH.replace(/^\//, "")}.tsx`,
  );
  expect(existsSync(route)).toBe(true);
});
