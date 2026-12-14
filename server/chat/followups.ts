// Suggested follow-up questions — the cheap half of the two-model design.
//
// The grounded answer runs on Sonnet (citation discipline matters). Follow-ups
// are a throwaway generation task — short, no grounding required — so they run
// on Haiku: ~5x cheaper, faster, and good enough. This is the principled
// Sonnet-vs-Haiku split: expensive model for the part where fidelity pays,
// cheap model for the part where it doesn't.
//
// Best-effort: any failure yields no follow-ups (never breaks the answer).

import { createChatClient, followupModel, type ChatProvider } from "./provider.js";
import { sanitizeDashes } from "./sanitize.js";
import type { ChatLang } from "./types.js";

const FOLLOWUPS_SCHEMA = {
  type: "object" as const,
  properties: {
    questions: {
      type: "array" as const,
      items: { type: "string" as const },
      minItems: 3,
      maxItems: 4,
    },
  },
  required: ["questions"],
  additionalProperties: false,
};

const LANG_NAME: Record<ChatLang, string> = { es: "Spanish", en: "English", pt: "Portuguese" };

/** System prompt for the follow-up generator. Exported for tests: the language
 *  contract here must stay in lockstep with the answer prompt's mirror rule
 *  (prompt.ts) — follow-ups ride under the answer as clickable chips, so a chip
 *  in the UI locale while the answer mirrored the question's language (a Dutch
 *  question in an es-locale session, an EN paste into the ES UI) would flip the
 *  thread's language the moment the user clicks one. The Haiku call already
 *  receives the answer text, so it detects the conversation language itself;
 *  `lang` (the UI locale) is only the fallback when that language is unclear. */
export function followupsSystemPrompt(lang: ChatLang): string {
  return (
    "You suggest follow-up questions for a data assistant about Latin American development indicators, pilots, and governance (10 ejes × 25 countries). " +
    "Given a question and its answer, propose three or four SHORT, specific follow-ups that a policy analyst, journalist, or investor would naturally ask next to go DEEPER — " +
    "drilling into one country, comparing peers, asking for the trend over time, the driver behind a number, a source contradiction, or the pilot that moves it. " +
    "Favor questions the answer makes newly interesting (a standout figure, an outlier, a gap) over generic ones. " +
    "Each ≤12 words, answerable from the same corpus, distinct from each other and the original. " +
    "Never use an em or en dash (—, –) in a question; use a comma or plain phrasing instead. " +
    `Write them in the language the Answer is written in, whatever it is, so the conversation never switches language; only if that language is genuinely unclear, write them in ${LANG_NAME[lang]}.`
  );
}

// Follow-ups run AFTER the answer has fully streamed but BEFORE the terminal
// `done` event (handler.ts), so a slow/hung Haiku call would delay the whole
// turn's completion. Bound it twice, so it can NEVER stall the turn (rank 4b):
//  - a short per-request SDK timeout (connect / TTFB), and
//  - a hard wall-clock deadline race that ALSO covers a stalled body read the
//    SDK timeout misses (the SDK timer is cleared once headers arrive, so for a
//    non-stream call it only bounds up to the response headers, not the body).
// The SDK bound is set below the deadline so its clean, catchable timeout wins
// the normal case; the race is the guaranteed backstop. Either firing degrades
// to "no follow-ups" — never a delayed `done`.
const FOLLOWUPS_TTFB_MS = 6_000;
const FOLLOWUPS_DEADLINE_MS = 8_000;

/** Resolve to `value` after `ms` — the losing side of a Promise.race timeout. */
function deadline<T>(ms: number, value: T): Promise<T> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(value), ms);
    // Don't let a pending deadline timer keep the runtime alive if the real call
    // already won the race (best-effort; unref is Node-only).
    (t as { unref?: () => void }).unref?.();
  });
}

export async function generateFollowups(opts: {
  apiKey: string;
  /** The provider that actually answered (present on the real path). Follow-ups run
   *  on the SAME host — after a failover, the primary is dead, so building a client
   *  off it would yield nothing every time. Falls back to env-resolved defaults. */
  provider?: ChatProvider;
  question: string;
  answer: string;
  /** UI locale — the FALLBACK language only. Follow-ups mirror the language the
   *  answer is written in (see followupsSystemPrompt). */
  lang: ChatLang;
}): Promise<string[]> {
  const answer = opts.answer.trim();
  if (!answer) return [];

  try {
    const client = opts.provider ? opts.provider.createClient() : createChatClient(opts.apiKey);
    // `.catch(() => null)` on the call itself both maps an error to "no follow-ups"
    // and swallows a LATE rejection if the deadline already won the race (so the
    // orphaned promise can't surface as an unhandledRejection).
    const call = client.messages
      .create(
        {
          model: opts.provider ? opts.provider.followupModel() : followupModel(),
          max_tokens: 300,
          system: followupsSystemPrompt(opts.lang),
          messages: [
            {
              role: "user",
              content: `Question: ${opts.question}\n\nAnswer: ${answer.slice(0, 1200)}\n\nPropose three or four follow-up questions.`,
            },
          ],
          output_config: {
            format: { type: "json_schema", schema: FOLLOWUPS_SCHEMA },
          },
        },
        { timeout: FOLLOWUPS_TTFB_MS },
      )
      .catch(() => null);
    const res = await Promise.race([call, deadline<null>(FOLLOWUPS_DEADLINE_MS, null)]);
    if (!res) return []; // timed out or failed → no follow-ups, `done` proceeds

    const text = res.content.find((b) => b.type === "text");
    if (!text || text.type !== "text") return [];
    const parsed = JSON.parse(text.text) as { questions?: unknown };
    if (!Array.isArray(parsed.questions)) return [];
    return parsed.questions
      .filter((q): q is string => typeof q === "string" && q.trim().length > 0)
      // Belt over the prompt's suspenders: chips become the next user turn
      // verbatim, so scrub any dash the model wrote anyway.
      .map((q) => sanitizeDashes(q.trim()))
      .slice(0, 4);
  } catch {
    return [];
  }
}
