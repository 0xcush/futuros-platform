import { createHmac, timingSafeEqual } from "node:crypto";

export const EXPORT_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export interface ExportTokenPayload {
  uid: string;
  part: number;
  exp: number;
}

function key(secret: string): Buffer {
  return createHmac("sha256", "futuros-export-v1").update(secret).digest();
}

function sign(payloadB64: string, secret: string): string {
  return createHmac("sha256", key(secret)).update(payloadB64).digest("base64url");
}

export function signExportToken(p: ExportTokenPayload, secret: string): string {
  const payload = Buffer.from(JSON.stringify({ uid: p.uid, part: p.part, exp: p.exp })).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

export function verifyExportToken(token: string, secret: string, nowMs: number): ExportTokenPayload | null {
  if (!token || !secret) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = sign(payload, secret);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<ExportTokenPayload>;
    if (typeof p.uid !== "string" || !Number.isInteger(p.part) || typeof p.exp !== "number") return null;
    if (p.exp <= nowMs) return null;
    return { uid: p.uid, part: p.part as number, exp: p.exp };
  } catch {
    return null;
  }
}
