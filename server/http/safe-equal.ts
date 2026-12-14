import { timingSafeEqual } from "node:crypto";

/** Constant-time string equality (timing-side-channel safe). `timingSafeEqual`
 *  throws on length mismatch, so burn a self-comparison first and reject:
 *  the branch cost does not depend on WHERE the strings differ. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) {
    timingSafeEqual(ab, ab); // equalize work; result discarded
    return false;
  }
  return timingSafeEqual(ab, bb);
}
