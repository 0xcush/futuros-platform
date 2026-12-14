// Body-limit: reject an over-cap Content-Length before reading, guard the streamed
// aggregate size, and accept a normal body. Web + Node request shapes.

import { test, expect } from "bun:test";
import { readJsonLimited, BodyTooLargeError } from "./body-limit.js";

function webPost(body: string, headers: Record<string, string> = {}): Request {
  return new Request("https://futuros.xyz/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });
}

test("accepts a small JSON body under the cap", async () => {
  const out = await readJsonLimited(webPost(JSON.stringify({ q: "hola" })), 65536);
  expect(out).toEqual({ q: "hola" });
});

test("rejects when Content-Length exceeds the cap (before materializing)", async () => {
  const req = webPost("{}", { "content-length": String(70_000) });
  await expect(readJsonLimited(req, 65536)).rejects.toBeInstanceOf(BodyTooLargeError);
});

test("rejects an oversized streamed body even without an honest Content-Length", async () => {
  const big = JSON.stringify({ blob: "x".repeat(200) });
  // Cap far below the actual body; the streamed guard must trip.
  await expect(readJsonLimited(webPost(big), 50)).rejects.toBeInstanceOf(BodyTooLargeError);
});

test("BodyTooLargeError carries a 413 status", async () => {
  try {
    await readJsonLimited(webPost("x".repeat(100)), 10);
    throw new Error("expected rejection");
  } catch (e) {
    expect(e).toBeInstanceOf(BodyTooLargeError);
    expect((e as BodyTooLargeError).status).toBe(413);
  }
});

test("propagates a JSON parse error for the caller to map to 400", async () => {
  await expect(readJsonLimited(webPost("not json"), 65536)).rejects.toBeInstanceOf(SyntaxError);
});

test("reads a Node-style req (async-iterable body, headers object)", async () => {
  async function* gen() {
    yield Buffer.from('{"a":');
    yield Buffer.from("1}");
  }
  const nodeReq = Object.assign(gen(), { headers: { "content-length": "7" } });
  const out = await readJsonLimited(nodeReq, 65536);
  expect(out).toEqual({ a: 1 });
});

test("Node-style req rejects an over-cap aggregate", async () => {
  async function* gen() {
    yield Buffer.from("x".repeat(40));
    yield Buffer.from("x".repeat(40));
  }
  const nodeReq = Object.assign(gen(), { headers: {} });
  await expect(readJsonLimited(nodeReq, 50)).rejects.toBeInstanceOf(BodyTooLargeError);
});
