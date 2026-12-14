// One opaque id per chat turn.
//
// It exists to JOIN two records that are deliberately kept apart:
//   - the PostHog `chat_query` event, which carries the query's SHAPE only
//     (length, lang, route, tier) and never its text;
//   - the private question log (server/backlog/questions.ts), which carries the
//     text and is readable only with QUESTION_LOG_TOKEN.
//
// Keeping the words out of analytics is the point; without a shared key the two
// halves could never be read together, so this is what makes the split
// affordable. The id is opaque, non-secret and never used for authorization.
//
// Charset is constrained to what the server's `parseChatRequest` accepts
// (`[A-Za-z0-9._-]{1,64}`) so a value minted here always survives the round trip.

/** Mint a per-turn id. Uses crypto.randomUUID where available and degrades to a
 *  time+random token on older browsers (both match the server's charset). */
export function newGenerationId(): string {
  const c = typeof globalThis !== "undefined" ? (globalThis.crypto as Crypto | undefined) : undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
