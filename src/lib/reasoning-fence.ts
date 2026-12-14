/**
 * Client-side display filter for the private ```futuros:reasoning``` fence.
 * The server strips it before shipping; this catches anything that leaked live
 * during streaming so the user never sees the model's scratchpad.
 *
 * Mirrors server/chat/clarify.ts stripReasoningFence, and must stay in sync:
 * the block runs from its opener line to the first line that is EXACTLY ```.
 * The opener of another block (```futuros:viz) carries an info string on the
 * same line, so it can never be mistaken for the close — a non-greedy
 * /```…```/ used to false-close there and let scratchpad through.
 */

const REASONING_OPEN = "```futuros:reasoning";
const CLOSING_FENCE_RE = /^```[ \t]*$/m;

export function stripReasoningFenceDisplay(text: string): string {
  if (!text.includes(REASONING_OPEN)) return text;
  let out = text;
  for (let at = out.indexOf(REASONING_OPEN); at !== -1; at = out.indexOf(REASONING_OPEN)) {
    const openLineEnd = out.indexOf("\n", at);
    let end = -1; // index just past the closing ``` line, or -1 when dangling
    if (openLineEnd !== -1) {
      const m = CLOSING_FENCE_RE.exec(out.slice(openLineEnd + 1));
      if (m) end = openLineEnd + 1 + m.index + m[0].length;
    }
    out = end === -1 ? out.slice(0, at) : out.slice(0, at) + out.slice(end);
  }
  return out.replace(/\n{3,}/g, "\n\n").trim();
}

/** True when a live stream still carries an open or closed reasoning fence. */
export function hasActiveReasoningFence(text: string): boolean {
  return text.includes(REASONING_OPEN);
}
