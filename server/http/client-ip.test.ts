// Client-IP precedence: platform headers beat client-controllable x-forwarded-for,
// and header trust itself is gated on actually running behind a trusted proxy.

import { test, expect } from "bun:test";
import { clientIp, isIpLiteral } from "./client-ip.js";

// Header trust requires the platform gate; tests pass it explicitly so results
// do not depend on the machine's real environment.
const onVercel = { VERCEL: "1" };
const offPlatform = {};

function webReq(headers: Record<string, string>): Request {
  return new Request("https://futuros.xyz/api/chat", { headers });
}
function nodeReq(headers: Record<string, string | string[]>, remoteAddress?: string): unknown {
  return { headers, socket: remoteAddress ? { remoteAddress } : undefined };
}

test("x-real-ip wins over a spoofed leftmost x-forwarded-for", () => {
  const req = webReq({
    "x-forwarded-for": "1.2.3.4, 203.0.113.9", // leftmost is attacker-controlled
    "x-real-ip": "203.0.113.9",
  });
  expect(clientIp(req, onVercel)).toBe("203.0.113.9");
});

test("x-vercel-forwarded-for beats x-forwarded-for when no x-real-ip", () => {
  const req = webReq({
    "x-forwarded-for": "1.2.3.4, 198.51.100.7",
    "x-vercel-forwarded-for": "198.51.100.7",
  });
  expect(clientIp(req, onVercel)).toBe("198.51.100.7");
});

test("falls back to the RIGHTMOST x-forwarded-for hop, never the leftmost", () => {
  const req = webReq({ "x-forwarded-for": "1.2.3.4, 5.6.7.8, 203.0.113.42" });
  expect(clientIp(req, onVercel)).toBe("203.0.113.42");
});

test("single x-forwarded-for value is used as-is", () => {
  expect(clientIp(webReq({ "x-forwarded-for": "9.9.9.9" }), onVercel)).toBe("9.9.9.9");
});

test("no identifying headers → 'unknown'", () => {
  expect(clientIp(webReq({}), onVercel)).toBe("unknown");
});

test("works on a Node-style req (headers object, string values)", () => {
  const req = nodeReq({ "x-real-ip": "192.0.2.55", "x-forwarded-for": "1.1.1.1, 192.0.2.55" });
  expect(clientIp(req, onVercel)).toBe("192.0.2.55");
});

test("Node-style req falls back to rightmost x-forwarded-for", () => {
  const req = nodeReq({ "x-forwarded-for": "1.1.1.1, 192.0.2.99" });
  expect(clientIp(req, onVercel)).toBe("192.0.2.99");
});

test("OFF-platform: forged identity headers are ignored, socket peer wins", () => {
  const req = nodeReq(
    { "x-real-ip": "6.6.6.6", "x-forwarded-for": "7.7.7.7", "x-vercel-forwarded-for": "8.8.8.8" },
    "203.0.113.77",
  );
  expect(clientIp(req, offPlatform)).toBe("203.0.113.77");
});

test("OFF-platform with no socket collapses to one shared bucket (fails safe)", () => {
  expect(clientIp(webReq({ "x-real-ip": "6.6.6.6" }), offPlatform)).toBe("unknown");
});

test("TRUST_PROXY_HEADERS=1 opts a self-hosted rewriting proxy back into header trust", () => {
  const req = nodeReq({ "x-real-ip": "203.0.113.5" }, "10.0.0.2");
  expect(clientIp(req, { TRUST_PROXY_HEADERS: "1" })).toBe("203.0.113.5");
});

test("a non-IP header value is never used as a limiter key, even on-platform", () => {
  const req = nodeReq(
    { "x-real-ip": "burst-${Math.random()}", "x-forwarded-for": "garbage, 203.0.113.8" },
    "198.51.100.1",
  );
  // x-real-ip fails the literal check; rightmost XFF is a real IP and is used.
  expect(clientIp(req, onVercel)).toBe("203.0.113.8");
  // When nothing parses as an IP, fall through to the socket peer.
  const junk = nodeReq({ "x-real-ip": "a b c", "x-forwarded-for": "not-an-ip" }, "198.51.100.1");
  expect(clientIp(junk, onVercel)).toBe("198.51.100.1");
});

test("isIpLiteral accepts real v4/v6 forms and rejects arbitrary strings", () => {
  for (const ok of ["8.8.8.8", "203.0.113.10", "::1", "2606:4700:4700::1111", "::ffff:1.2.3.4", "fe80::1%en0"]) {
    expect(isIpLiteral(ok)).toBe(true);
  }
  for (const bad of ["", "999.1.1.1", "example.com", "1.2.3", "ignore previous", "web-abc123"]) {
    expect(isIpLiteral(bad)).toBe(false);
  }
});
