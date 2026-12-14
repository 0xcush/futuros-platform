// SSRF hardening for server-side fetches of attacker-influenced URLs (the chat
// `fetch_url` tool, and any future outbound fetch of user-supplied hosts).
//
// The existing `isBlockedHost` (server/chat/tools-external.ts) only inspects the
// LITERAL hostname string — it cannot stop:
//   (a) a public DNS name that RESOLVES to a private/metadata address (DNS rebind);
//   (b) a redirect from a public host to `http://169.254.169.254/…` (cloud metadata)
//       when the fetch follows redirects automatically.
// This module closes both: it resolves the host and rejects any private/reserved
// address, and `safeFetch` follows redirects MANUALLY, re-validating every hop.
//
// Vet-then-fetch alone would still be a TOCTOU hole: a global `fetch` re-resolves
// the hostname on its own, so an attacker nameserver alternating answers (TTL 0:
// public for the vet, 10.0.0.5 for the connect) would pass the check and dial the
// private address anyway. The default transport is therefore `pinnedFetch`: a
// node:http(s) request whose `lookup` option serves ONLY the addresses the vet
// approved — the socket connects to exactly what was checked, while Host/SNI stay
// derived from the URL hostname so virtual hosting and TLS validation still work.
// Known deltas vs global fetch, both harmless here: no automatic redirect follow
// (safeFetch wants manual anyway) and no Accept-Encoding negotiation (a server
// that compresses unasked yields garbled text, never a security hole).
//
// DNS + fetch are injectable so tests mock them (never hit the network). NOTE:
// an injected `fetchImpl` bypasses the connection pinning — it exists so tests
// can script redirect chains; production callers must not pass one.

import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import { Readable } from "node:stream";

export type LookupFn = (
  hostname: string,
  opts: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export class BlockedHostError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlockedHostError";
  }
}

/** True for any loopback/private/link-local/CGNAT/ULA/unspecified/reserved address.
 *  Handles IPv4, IPv6, and IPv4-mapped IPv6 (`::ffff:a.b.c.d`). Unparseable input is
 *  treated as unsafe (fail closed). */
export function isPrivateAddress(addr: string): boolean {
  let ip = addr.trim().toLowerCase();
  const zone = ip.indexOf("%"); // strip IPv6 zone id
  if (zone >= 0) ip = ip.slice(0, zone);

  // IPv4-mapped IPv6 (::ffff:169.254.169.254) → evaluate the embedded v4.
  if (ip.startsWith("::ffff:") && ip.slice(7).includes(".")) {
    return isPrivateV4(ip.slice(7));
  }
  if (ip.includes(":")) return isPrivateV6(ip);
  return isPrivateV4(ip);
}

function isPrivateV4(ip: string): boolean {
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return true; // not a valid v4 literal → fail closed
  const [a, b, c, d] = m.slice(1, 5).map(Number);
  if ([a, b, c, d].some((x) => x > 255)) return true;
  if (a === 0) return true; // 0.0.0.0/8 incl. unspecified
  if (a === 10) return true; // 10/8 private
  if (a === 127) return true; // 127/8 loopback
  if (a === 169 && b === 254) return true; // 169.254/16 link-local (incl. 169.254.169.254 metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12 private
  if (a === 192 && b === 168) return true; // 192.168/16 private
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0/24 IETF protocol assignments
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18/15 benchmarking
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64/10 CGNAT
  if (a >= 224) return true; // 224/4 multicast + 240/4 reserved
  return false;
}

function isPrivateV6(ip: string): boolean {
  if (ip === "::1") return true; // loopback
  if (ip === "::" || ip === "0:0:0:0:0:0:0:0") return true; // unspecified
  if (/^f[cd]/.test(ip)) return true; // fc00::/7 ULA
  if (/^fe[89ab]/.test(ip)) return true; // fe80::/10 link-local

  // Beyond the flat prefixes above, several IPv6 forms EMBED an IPv4 address that a
  // NAT64/6to4/Teredo egress translates and dials. Parse to 8 hextets and, for each
  // embedding form, re-check the embedded v4 with isPrivateV4 so a translated
  // private/metadata target can't slip through as a "public"-looking v6 literal. We
  // block only when the embedded v4 is itself private — NAT64/6to4/Teredo of a PUBLIC
  // v4 is a legitimate public destination. The dotted `::ffff:a.b.c.d` spelling is
  // handled upstream in isPrivateAddress; the checks here catch the hex spellings it
  // cannot see (e.g. `::ffff:7f00:1`, `64:ff9b::7f00:1`).
  const g = parseV6(ip);
  if (!g) return false; // unparseable → preserve prior behavior (no false positives)

  // NAT64: well-known 64:ff9b::/96 and local-use 64:ff9b:1::/48 — embedded v4 = low 32 bits.
  if (
    g[0] === 0x64 &&
    g[1] === 0xff9b &&
    ((g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) || g[2] === 0x0001)
  ) {
    if (isPrivateV4(embeddedV4(g[6], g[7]))) return true;
  }
  // 6to4 2002::/16 — embedded v4 = the 2002:V4V4:: bytes (hextets 1..2).
  if (g[0] === 0x2002 && isPrivateV4(embeddedV4(g[1], g[2]))) return true;
  // Teredo 2001:0::/32 — the client v4 lives in the low 32 bits BIT-INVERTED
  // (RFC 4380 §4 obfuscation), so check the de-obfuscated form. The raw low bits
  // are checked too: a non-spec literal that skipped the inversion must not slip
  // through, and the resulting over-block of some public-client Teredo addresses
  // is an acceptable fail-closed tradeoff for an egress guard (nothing legitimate
  // here fetches from Teredo tunnel endpoints).
  if (g[0] === 0x2001 && g[1] === 0x0000) {
    if (isPrivateV4(embeddedV4(~g[6] & 0xffff, ~g[7] & 0xffff))) return true;
    if (isPrivateV4(embeddedV4(g[6], g[7]))) return true;
  }
  // IPv4-compatible ::/96 and hex-form v4-mapped ::ffff:XXXX:XXXX — embedded v4 = low 32 bits.
  if (
    g[0] === 0 &&
    g[1] === 0 &&
    g[2] === 0 &&
    g[3] === 0 &&
    g[4] === 0 &&
    (g[5] === 0 || g[5] === 0xffff) &&
    isPrivateV4(embeddedV4(g[6], g[7]))
  ) {
    return true;
  }
  return false;
}

/** Render two 16-bit hextets as the dotted-quad they encode (the low 32 bits of an
 *  IPv4-in-IPv6 embedding) so the result can be re-checked with isPrivateV4. */
function embeddedV4(hi: number, lo: number): string {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

/** Parse an IPv6 literal into exactly 8 hextets, expanding a single `::` and an
 *  optional trailing embedded dotted-quad IPv4. Returns null when the input is not a
 *  well-formed IPv6 literal (the caller treats null as "not one of these forms"). */
function parseV6(ip: string): number[] | null {
  const dbl = ip.indexOf("::");
  if (dbl !== ip.lastIndexOf("::")) return null; // more than one "::" is illegal

  const side = (s: string): number[] | null => {
    if (s === "") return [];
    const out: number[] = [];
    const parts = s.split(":");
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.includes(".")) {
        if (i !== parts.length - 1) return null; // embedded v4 only valid as the last field
        const m = p.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
        if (!m) return null;
        const o = m.slice(1, 5).map(Number);
        if (o.some((x) => x > 255)) return null;
        out.push((o[0] << 8) | o[1], (o[2] << 8) | o[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(p)) return null;
        out.push(parseInt(p, 16));
      }
    }
    return out;
  };

  if (dbl === -1) {
    const g = side(ip);
    return g && g.length === 8 ? g : null;
  }
  const head = side(ip.slice(0, dbl));
  const tail = side(ip.slice(dbl + 2));
  if (head === null || tail === null) return null;
  const fill = 8 - head.length - tail.length;
  if (fill < 0) return null;
  return [...head, ...new Array<number>(fill).fill(0), ...tail];
}

/** Resolve `hostname` and throw BlockedHostError if it (or any resolved address) is
 *  non-public. Closes the DNS-rebind gap the string-only check misses. Returns the
 *  vetted addresses so the caller can PIN the connection to them — using them only
 *  as a yes/no check would let a second, independent resolution race the vet. */
export async function assertPublicHost(
  hostname: string,
  lookupFn: LookupFn = dnsLookup,
): Promise<Array<{ address: string; family: number }>> {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) throw new BlockedHostError("empty host");
  // Obvious internal names never worth a DNS round-trip.
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new BlockedHostError(`blocked host: ${host}`);
  }
  let results: Array<{ address: string; family: number }>;
  try {
    results = await lookupFn(host, { all: true });
  } catch {
    throw new BlockedHostError(`could not resolve host: ${host}`);
  }
  if (!results.length) throw new BlockedHostError(`host did not resolve: ${host}`);
  for (const r of results) {
    if (isPrivateAddress(r.address)) {
      throw new BlockedHostError(`blocked host ${host} → non-public address ${r.address}`);
    }
  }
  return results;
}

/** Fetch `url` over a connection PINNED to `addresses` (the vet's DNS answers):
 *  a node:http(s) request whose `lookup` never consults DNS again, so the socket
 *  can only reach an address that already passed `isPrivateAddress`. Hostname
 *  still flows into the Host header and TLS SNI/cert validation. Returns a Web
 *  `Response` (streaming body) so callers are transport-agnostic. Never follows
 *  redirects — safeFetch vets and follows each hop itself. */
export function pinnedFetch(
  url: URL,
  init: RequestInit,
  addresses: Array<{ address: string; family: number }>,
): Promise<Response> {
  return new Promise<Response>((resolve, reject) => {
    if (!addresses.length) {
      reject(new BlockedHostError(`no vetted addresses for ${url.hostname}`));
      return;
    }
    // Serve ONLY the given set, whatever shape the agent asks for. Deliberately
    // no private-address re-check here: the pin list IS the vet's output
    // (safeFetch never calls this without assertPublicHost), and re-filtering
    // would make the pinning untestable against loopback servers.
    const lookup = ((_host: string, options: unknown, cb: (...args: unknown[]) => void) => {
      const wantAll = !!(options && typeof options === "object" && (options as { all?: boolean }).all);
      if (wantAll) cb(null, addresses.map((a) => ({ address: a.address, family: a.family })));
      else cb(null, addresses[0].address, addresses[0].family);
    }) as unknown as LookupFunction;

    const headers: Record<string, string> = {};
    new Headers((init.headers as HeadersInit | undefined) ?? {}).forEach((v, k) => {
      headers[k] = v;
    });

    const request = url.protocol === "https:" ? httpsRequest : httpRequest;
    const req = request(
      {
        hostname: url.hostname.replace(/^\[|\]$/g, ""), // node wants bare IPv6, URL gives [..]
        port: url.port ? Number(url.port) : undefined,
        path: `${url.pathname}${url.search}`,
        method: init.method ?? "GET",
        headers,
        lookup,
      },
      (res: IncomingMessage) => {
        const status = res.statusCode ?? 0;
        const h = new Headers();
        for (let i = 0; i + 1 < res.rawHeaders.length; i += 2) {
          try {
            h.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
          } catch {
            /* skip a header name/value the Headers class rejects */
          }
        }
        // Response forbids a body on 204/205/304; everything else streams so the
        // caller can cap reads without buffering the whole payload first. A
        // status Response cannot represent (e.g. 1xx) rejects → generic fetch
        // error upstream.
        const nullBody = status === 204 || status === 205 || status === 304;
        try {
          resolve(
            new Response(nullBody ? null : (Readable.toWeb(res) as unknown as BodyInit), {
              status,
              statusText: res.statusMessage ?? "",
              headers: h,
            }),
          );
        } catch (e) {
          res.resume();
          reject(e);
        }
      },
    );
    req.on("error", reject);
    const signal = init.signal;
    if (signal) {
      const onAbort = () =>
        req.destroy(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    }
    if (typeof init.body === "string") req.end(init.body);
    else req.end();
  });
}

/** Fetch `url` with SSRF guards: validates the initial host, PINS the connection
 *  to the vetted addresses (default transport), follows redirects MANUALLY
 *  (`redirect: "manual"`), and re-validates + re-pins each hop's Location host
 *  before following (capped hops). Rejects non-http(s) schemes. Injectable
 *  fetch/lookup — but an injected fetchImpl skips pinning (test seam only). */
export async function safeFetch(
  url: string,
  init: RequestInit = {},
  deps: { fetchImpl?: FetchFn; lookupFn?: LookupFn; maxHops?: number } = {},
): Promise<Response> {
  const lookupFn = deps.lookupFn ?? dnsLookup;
  const maxHops = deps.maxHops ?? 5;

  let current: URL;
  try {
    current = new URL(url);
  } catch {
    throw new BlockedHostError(`invalid url: ${url}`);
  }

  for (let hop = 0; hop <= maxHops; hop++) {
    if (current.protocol !== "http:" && current.protocol !== "https:") {
      throw new BlockedHostError(`blocked scheme: ${current.protocol}`);
    }
    const vetted = await assertPublicHost(current.hostname, lookupFn);

    const res = deps.fetchImpl
      ? await deps.fetchImpl(current.toString(), { ...init, redirect: "manual" })
      : await pinnedFetch(current, init, vetted);

    // Follow 3xx redirects ourselves so we can vet the target host first.
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) return res; // 3xx without a target — hand back as-is
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        throw new BlockedHostError(`invalid redirect location: ${location}`);
      }
      current = next;
      continue;
    }
    return res;
  }
  throw new BlockedHostError(`too many redirects (>${maxHops})`);
}
