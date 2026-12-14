// Tests for the share-URL fallback: long conversations degrade to "most recent
// turns that fit" instead of a silent dead button. Run with `bun test`.

import { test, expect } from "bun:test";
import type { ChatCitation } from "@server/chat/types";
import { decodeShare, type ExportTurn } from "@/lib/chat-export";
import { buildShareUrlWithFallback } from "./share";

const ORIGIN = "https://futuros.xyz";

const cite = (id: string): ChatCitation => ({ id, source: "WB", title: `t-${id}` });

function turnPair(i: number, size: number): ExportTurn[] {
  return [
    { role: "user", content: `pregunta ${i}` },
    { role: "assistant", content: `respuesta ${i} [[cite:c${i}]] ${"x".repeat(size)}` },
  ];
}

function tokenOf(url: string): string {
  return decodeURIComponent(url.split("#ask=")[1]);
}

test("a small conversation shares whole, dropped = 0", () => {
  const turns = [...turnPair(1, 100), ...turnPair(2, 100)];
  const r = buildShareUrlWithFallback(turns, [cite("c1"), cite("c2")], "es", ORIGIN);
  expect(r).not.toBeNull();
  expect(r!.dropped).toBe(0);
  const payload = decodeShare(tokenOf(r!.url));
  expect(payload?.turns).toHaveLength(4);
});

test("an oversize conversation drops the oldest turns and keeps the newest", () => {
  // Each big exchange nearly fills the 24 KB cap on its own, so only the small
  // final exchange can fit; both older pairs must be dropped.
  const turns = [...turnPair(1, 23_800), ...turnPair(2, 23_800), ...turnPair(3, 500)];
  const r = buildShareUrlWithFallback(turns, [cite("c1"), cite("c2"), cite("c3")], "es", ORIGIN);
  expect(r).not.toBeNull();
  expect(r!.dropped).toBe(4);
  const payload = decodeShare(tokenOf(r!.url));
  // The shared thread opens with a QUESTION, and it is the newest one.
  expect(payload?.turns[0].role).toBe("user");
  expect(payload?.turns[0].content).toBe("pregunta 3");
});

test("only the citations the included turns reference are encoded", () => {
  const turns = [...turnPair(1, 23_800), ...turnPair(2, 23_800), ...turnPair(3, 500)];
  const r = buildShareUrlWithFallback(turns, [cite("c1"), cite("c2"), cite("c3")], "es", ORIGIN)!;
  const payload = decodeShare(tokenOf(r.url));
  expect(payload?.citations.map((c) => c.id)).toEqual(["c3"]);
});

test("returns null when even the newest exchange alone exceeds the cap", () => {
  const turns = turnPair(1, 30_000);
  expect(buildShareUrlWithFallback(turns, [cite("c1")], "es", ORIGIN)).toBeNull();
});

test("empty conversation → null", () => {
  expect(buildShareUrlWithFallback([], [], "es", ORIGIN)).toBeNull();
});

test("a case-variant cite token keeps its lowercase-minted record in the payload", () => {
  // The model sometimes upcases an ISO tail ([[cite:icr-BRA]]); the server
  // verifies it against the lowercase record, so the share payload must carry
  // it too or the recipient gets a dangling chip.
  const turns: ExportTurn[] = [
    { role: "user", content: "¿ICR de Brasil?" },
    { role: "assistant", content: "El ICR es 62,5 [[cite:icr-BRA]]" },
  ];
  const r = buildShareUrlWithFallback(turns, [cite("icr-bra")], "es", ORIGIN);
  expect(r).not.toBeNull();
  const payload = decodeShare(tokenOf(r!.url));
  expect(payload?.citations.map((c) => c.id)).toEqual(["icr-bra"]);
});
