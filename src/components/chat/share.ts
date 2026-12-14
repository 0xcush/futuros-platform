// Share-URL assembly for the whole conversation. buildShareUrl refuses payloads
// over its byte cap (URLs must stay under practical limits), which used to turn
// "Compartir conversación" into a silently dead button for exactly the power
// users most likely to share — multi-turn sessions with a couple of briefing
// answers easily exceed the cap. Instead of failing, degrade honestly: keep the
// most recent turns that fit (a shared thread must open with a question, so
// candidate cuts start at user turns) and tell the caller how many were dropped
// so the UI can say so. Pure so it is unit-testable (share.test.ts).

import type { ChatCitation } from "@server/chat/types";
import { buildShareUrl, citedIds, type ExportTurn } from "@/lib/chat-export";

export interface ShareResult {
  url: string;
  /** How many leading turns had to be dropped to fit the URL cap (0 = whole
   *  conversation shared). */
  dropped: number;
}

/** Only the citations the included turns actually reference — sending the whole
 *  session registry would waste share-payload bytes on unused records. */
function usedCitations(turns: ExportTurn[], citations: ChatCitation[]): ChatCitation[] {
  // Case-insensitive: a [[cite:icr-BRA]] token must keep its lowercase-minted
  // record in the payload, or the recipient gets a dangling chip.
  const used = new Set(turns.flatMap((t) => citedIds(t.content).map((id) => id.toLowerCase())));
  return citations.filter((c) => used.has(c.id.toLowerCase()));
}

export function buildShareUrlWithFallback(
  turns: ExportTurn[],
  citations: ChatCitation[],
  lang: string,
  origin: string,
): ShareResult | null {
  // Candidate starting points: the full conversation, then each later user turn.
  const starts: number[] = [0];
  for (let i = 1; i < turns.length; i++) if (turns[i].role === "user") starts.push(i);
  for (const start of starts) {
    const slice = turns.slice(start);
    if (!slice.length) continue;
    const url = buildShareUrl({ v: 1, turns: slice, citations: usedCitations(slice, citations), lang }, origin);
    if (url) return { url, dropped: start };
  }
  return null;
}
