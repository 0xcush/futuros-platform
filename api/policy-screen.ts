// POST /api/policy-screen — deterministic Bhutan/NZ/Humphrey rubric over a proposal.
// Additive; no secrets. Human override still required to export.

import { screenPolicy } from "../server/chat/policy-screen.js";
import { readJsonLimited, BodyTooLargeError } from "../server/http/body-limit.js";

export const config = { maxDuration: 10 };

const MAX_BODY = 16_000;

// A proposal is a policy text, not a payload. The rubric is a linear word-boundary
// scan over ~10 ejes × dozens of keywords, so the only ceiling on the work one
// request can buy was the 16 KB body limit — cheap CPU amplification. No real
// proposal we screen comes near 8k characters.
// Over the cap we screen the leading 8k rather than reject, but we SAY SO: a
// silently trimmed policy document returns a verdict the caller believes covers
// their whole text, and a screen that quietly misses the second half of a proposal
// is worse than no screen at all. The flag mirrors the chat handler's
// `done.truncated` — present only when it is true.
const MAX_PROPOSAL = 8_000;

export async function POST(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await readJsonLimited(req, MAX_BODY);
  } catch (e) {
    if (e instanceof BodyTooLargeError) {
      return Response.json({ error: "body_too_large" }, { status: 413 });
    }
    return Response.json({ error: "parse_error" }, { status: 400 });
  }
  // Type-CHECK, never coerce. `String(x)` accepts anything: an object became
  // "[object Object]" and an array its comma-joined elements, so a non-string
  // `proposal` was screened and scored as though it were a real policy text —
  // handing the caller an authoritative-looking rubric verdict over a stringified
  // object. Only a string is a proposal; anything else is a malformed request.
  const raw =
    typeof body === "object" && body !== null
      ? (body as { proposal?: unknown }).proposal
      : undefined;
  if (typeof raw !== "string" || !raw.trim()) {
    return Response.json({ error: "proposal_required" }, { status: 400 });
  }
  const proposal = raw.length > MAX_PROPOSAL ? raw.slice(0, MAX_PROPOSAL) : raw;
  const result = screenPolicy(proposal);
  return Response.json(
    { ...result, ...(proposal.length < raw.length ? { truncated: true } : {}) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
