/** Recorded-seed RNG. Mulberry32 + Fisher–Yates. Hash inputs are `\n`-joined
 *  UTF-8 — never NUL — so `file` on the bytes stays text and a third party
 *  can recompute the draw. */
import { createHash } from "node:crypto";

export const ANCHOR_SEED = 20260823;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function fisherYates<T>(items: readonly T[], rand: () => number): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = a[i];
    a[i] = a[j]!;
    a[j] = tmp!;
  }
  return a;
}

/** First 32 bits of sha256(seed + "\\n" + id). No NUL in the input. */
export function itemSeed(globalSeed: number, id: string): number {
  if (id.includes("\0")) throw new Error("itemSeed: id contains a NUL byte");
  const buf = createHash("sha256").update(`${globalSeed}\n${id}`, "utf8").digest();
  return buf.readUInt32BE(0);
}
