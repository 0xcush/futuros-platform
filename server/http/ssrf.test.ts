// SSRF guards: address classification, DNS-rebind rejection, and manual-redirect
// re-validation. DNS + fetch are mocked — no network.

import { test, expect } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  isPrivateAddress,
  assertPublicHost,
  safeFetch,
  pinnedFetch,
  BlockedHostError,
  type LookupFn,
  type FetchFn,
} from "./ssrf.js";

test("isPrivateAddress flags loopback/private/link-local/CGNAT/ULA/unspecified", () => {
  for (const bad of [
    "127.0.0.1",
    "10.0.0.5",
    "172.16.9.9",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254", // cloud metadata
    "100.64.0.1", // CGNAT
    "0.0.0.0", // unspecified
    "::1", // IPv6 loopback
    "::", // IPv6 unspecified
    "fc00::1", // ULA
    "fd12:3456::1", // ULA
    "fe80::1", // link-local
    "::ffff:169.254.169.254", // IPv4-mapped metadata
    "224.0.0.1", // multicast
  ]) {
    expect(isPrivateAddress(bad)).toBe(true);
  }
});

test("isPrivateAddress allows genuine public addresses", () => {
  for (const ok of ["8.8.8.8", "203.0.113.10", "1.1.1.1", "2606:4700:4700::1111"]) {
    expect(isPrivateAddress(ok)).toBe(false);
  }
});

test("isPrivateAddress flags the added v4 special ranges (benchmarking + protocol assignments)", () => {
  for (const bad of [
    "198.18.0.1", // 198.18/15 benchmarking
    "198.19.255.255", // 198.18/15 benchmarking (top)
    "192.0.0.1", // 192.0.0/24 IETF protocol assignments
    "192.0.0.171", // 192.0.0/24 (NAT64 well-known prefix host)
  ]) {
    expect(isPrivateAddress(bad)).toBe(true);
  }
  // Adjacent public addresses stay allowed (no over-block of the /15 or /24 edges).
  for (const ok of ["198.20.0.1", "198.17.255.255", "192.0.1.1", "192.1.0.1"]) {
    expect(isPrivateAddress(ok)).toBe(false);
  }
});

test("isPrivateAddress flags translated/embedded-IPv4 IPv6 forms wrapping a PRIVATE v4", () => {
  for (const bad of [
    "64:ff9b::7f00:1", // NAT64 /96 → 127.0.0.1 loopback
    "64:ff9b::a9fe:a9fe", // NAT64 /96 → 169.254.169.254 metadata
    "64:ff9b:1::a00:5", // NAT64 /48 → 10.0.0.5 private
    "2002:7f00:1::", // 6to4 → 127.0.0.1 loopback
    "2002:c0a8:1::1", // 6to4 → 192.168.0.1 private
    "2001:0::7f00:1", // Teredo 2001:0::/32 → raw low32 = 127.0.0.1 (non-spec, uninverted literal)
    "2001:0::80ff:fffe", // Teredo, spec-correct RFC 4380 inversion → client = 127.0.0.1 loopback
    "2001:0::5601:5601", // Teredo, spec-correct inversion → client = 169.254.169.254 metadata
    "2001:0:c000:221:2345:6789:5601:5601", // full Teredo (server+flags set), inverted → metadata
    "::ffff:7f00:1", // hex-form v4-mapped → 127.0.0.1 (dotted branch can't see this)
    "::ffff:a9fe:a9fe", // hex-form v4-mapped → 169.254.169.254 metadata
    "::7f00:1", // IPv4-compatible ::/96 → 127.0.0.1
  ]) {
    expect(isPrivateAddress(bad)).toBe(true);
  }
});

test("isPrivateAddress allows translated/embedded-IPv4 IPv6 forms wrapping a PUBLIC v4 (no over-block)", () => {
  for (const ok of [
    "64:ff9b::808:808", // NAT64 of 8.8.8.8 — legitimate public destination
    "2002:0808:0808::", // 6to4 of 8.8.8.8
    "::ffff:808:808", // hex-form v4-mapped 8.8.8.8
    "2001:4860:4860::8888", // genuine public v6 that starts with 2001 but is NOT Teredo
  ]) {
    expect(isPrivateAddress(ok)).toBe(false);
  }
});

test("assertPublicHost rejects a DNS-rebind: public name → private IP", async () => {
  const rebind: LookupFn = async () => [{ address: "10.0.0.7", family: 4 }];
  await expect(assertPublicHost("evil.example.com", rebind)).rejects.toBeInstanceOf(BlockedHostError);
});

test("assertPublicHost rejects the metadata IP even via a public-looking name", async () => {
  const meta: LookupFn = async () => [{ address: "169.254.169.254", family: 4 }];
  await expect(assertPublicHost("metadata.evil.com", meta)).rejects.toBeInstanceOf(BlockedHostError);
});

test("assertPublicHost passes a public resolution and returns the vetted addresses for pinning", async () => {
  const pub: LookupFn = async () => [{ address: "93.184.216.34", family: 4 }];
  await expect(assertPublicHost("example.com", pub)).resolves.toEqual([
    { address: "93.184.216.34", family: 4 },
  ]);
});

test("assertPublicHost short-circuits localhost without DNS", async () => {
  let called = false;
  const spy: LookupFn = async () => {
    called = true;
    return [{ address: "8.8.8.8", family: 4 }];
  };
  await expect(assertPublicHost("localhost", spy)).rejects.toBeInstanceOf(BlockedHostError);
  expect(called).toBe(false);
});

test("safeFetch blocks a redirect to the metadata endpoint", async () => {
  const lookupFn: LookupFn = async (host) => {
    if (host === "169.254.169.254") return [{ address: "169.254.169.254", family: 4 }];
    return [{ address: "93.184.216.34", family: 4 }]; // public for everything else
  };
  const fetchImpl: FetchFn = async (url) => {
    if (url.startsWith("https://good.example.com")) {
      return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } });
    }
    return new Response("should-not-reach", { status: 200 });
  };
  await expect(
    safeFetch("https://good.example.com/x", {}, { fetchImpl, lookupFn }),
  ).rejects.toBeInstanceOf(BlockedHostError);
});

test("safeFetch follows a redirect to another PUBLIC host and returns the final response", async () => {
  const lookupFn: LookupFn = async () => [{ address: "93.184.216.34", family: 4 }];
  const fetchImpl: FetchFn = async (url) => {
    if (url.startsWith("https://a.example.com")) {
      return new Response(null, { status: 301, headers: { location: "https://b.example.com/final" } });
    }
    return new Response("ok-final", { status: 200 });
  };
  const res = await safeFetch("https://a.example.com/start", {}, { fetchImpl, lookupFn });
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("ok-final");
});

test("safeFetch validates the INITIAL host before any fetch", async () => {
  let fetched = false;
  const lookupFn: LookupFn = async () => [{ address: "127.0.0.1", family: 4 }];
  const fetchImpl: FetchFn = async () => {
    fetched = true;
    return new Response("nope", { status: 200 });
  };
  await expect(safeFetch("http://localhost.attacker.com/", {}, { fetchImpl, lookupFn })).rejects.toBeInstanceOf(
    BlockedHostError,
  );
  expect(fetched).toBe(false);
});

test("safeFetch rejects non-http(s) schemes", async () => {
  await expect(safeFetch("file:///etc/passwd")).rejects.toBeInstanceOf(BlockedHostError);
});

/* ── pinnedFetch: the connection goes to the VETTED address, not a fresh DNS
 *    answer. The target hostname is a .invalid TLD (guaranteed unresolvable), so
 *    a successful response is proof the socket used the pinned 127.0.0.1 and
 *    never re-consulted DNS — exactly the rebind TOCTOU being closed. ───── */

async function withLocalServer(
  handler: Parameters<typeof createServer>[1],
  run: (port: number) => Promise<void>,
): Promise<void> {
  const srv: Server = createServer(handler);
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  try {
    await run((srv.address() as AddressInfo).port);
  } finally {
    await new Promise<void>((r) => srv.close(() => r()));
  }
}

test("pinnedFetch dials the pinned address while Host header keeps the URL hostname", async () => {
  await withLocalServer(
    (req, res) => {
      res.writeHead(200, { "content-type": "text/plain", "x-echo": "pinned" });
      res.end(`host=${req.headers.host}`);
    },
    async (port) => {
      const url = new URL(`http://pin-me.invalid:${port}/path?q=1`);
      const res = await pinnedFetch(url, {}, [{ address: "127.0.0.1", family: 4 }]);
      expect(res.status).toBe(200);
      expect(res.headers.get("x-echo")).toBe("pinned");
      expect(await res.text()).toBe(`host=pin-me.invalid:${port}`);
    },
  );
});

test("pinnedFetch streams the body and surfaces 3xx without following", async () => {
  await withLocalServer(
    (_req, res) => {
      res.writeHead(302, { location: "http://elsewhere.invalid/" });
      res.end();
    },
    async (port) => {
      const url = new URL(`http://pin-me.invalid:${port}/r`);
      const res = await pinnedFetch(url, {}, [{ address: "127.0.0.1", family: 4 }]);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe("http://elsewhere.invalid/");
    },
  );
});

test("pinnedFetch refuses an empty pinned list (fail closed)", async () => {
  const url = new URL("http://x.invalid/");
  await expect(pinnedFetch(url, {}, [])).rejects.toBeInstanceOf(BlockedHostError);
});

test("safeFetch caps redirect hops", async () => {
  const lookupFn: LookupFn = async () => [{ address: "93.184.216.34", family: 4 }];
  let n = 0;
  const fetchImpl: FetchFn = async () => {
    n++;
    return new Response(null, { status: 302, headers: { location: `https://loop${n}.example.com/` } });
  };
  await expect(safeFetch("https://loop0.example.com/", {}, { fetchImpl, lookupFn, maxHops: 3 })).rejects.toBeInstanceOf(
    BlockedHostError,
  );
});
