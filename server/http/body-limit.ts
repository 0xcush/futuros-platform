// Bounded JSON body reader — refuse oversized request bodies before (and while)
// materializing them, so a hostile `Content-Length` or a slow/large stream can't
// exhaust memory. The endpoints currently do a bare `await req.json()` with no size
// guard; this is the drop-in replacement.
//
// Two-stage guard:
//   1. If `Content-Length` exceeds the cap, reject IMMEDIATELY (no bytes read).
//   2. While reading, count bytes and abort if the aggregate exceeds the cap
//      (defends against a missing/lying Content-Length + chunked transfer).
//
// Supports BOTH request shapes the endpoints use: a Web `Request` (headers.get +
// body ReadableStream / .text()) and a Node `IncomingMessage` (async-iterable).

import { readHeader } from "./client-ip.js";

export class BodyTooLargeError extends Error {
  readonly status = 413;
  constructor(message = "request body too large") {
    super(message);
    this.name = "BodyTooLargeError";
  }
}

function byteLength(s: string): number {
  return new TextEncoder().encode(s).length;
}

function isWebRequest(req: unknown): req is Request {
  const h = (req as { headers?: unknown } | null)?.headers as { get?: unknown } | undefined;
  return !!h && typeof h.get === "function";
}

async function readWebBody(req: Request, maxBytes: number): Promise<string> {
  const body = req.body as ReadableStream<Uint8Array> | null;
  // No streamable body (or a runtime without one): read text and check size.
  if (!body || typeof body.getReader !== "function") {
    const text = await req.text();
    if (byteLength(text) > maxBytes) throw new BodyTooLargeError();
    return text;
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new BodyTooLargeError();
      }
      chunks.push(value);
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(merged);
}

async function readNodeBody(
  req: AsyncIterable<Uint8Array | string>,
  maxBytes: number,
): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) throw new BodyTooLargeError();
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Read + JSON.parse the request body, rejecting anything over `maxBytes`.
 *  Throws BodyTooLargeError when the cap is exceeded (before or during read);
 *  a parse failure surfaces as a SyntaxError for the caller to map to 400. */
export async function readJsonLimited(req: unknown, maxBytes = 65536): Promise<unknown> {
  const contentLength = readHeader(req, "content-length");
  if (contentLength) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) throw new BodyTooLargeError();
  }

  const text = isWebRequest(req)
    ? await readWebBody(req, maxBytes)
    : await readNodeBody(req as AsyncIterable<Uint8Array | string>, maxBytes);

  return JSON.parse(text);
}
