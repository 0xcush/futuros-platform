// title.ts — the conversation title, the other cheap Haiku job.
//
// First 60 characters of the first question is the title until the first
// answer finishes; then ONE Haiku call proposes a short title, in parallel
// with the follow-ups call so `done` is never delayed by it. Never regenerated
// (persist.ts only writes it when the conversation is new), never a failure
// mode: any error, timeout or junk output leaves the fallback in place.

import { createChatClient, followupModel, type ChatProvider } from "./provider.js";
import { sanitizeDashes } from "./sanitize.js";
import { TITLE_MAX_CHARS } from "./persist.js";
import type { ChatLang } from "./types.js";

const TITLE_SCHEMA = {
  type: "object" as const,
  properties: { title: { type: "string" as const } },
  required: ["title"],
  additionalProperties: false,
};

const LANG_NAME: Record<ChatLang, string> = { es: "Spanish", en: "English", pt: "Portuguese" };

export function titleSystemPrompt(lang: ChatLang): string {
  return (
    "You name conversations for a data assistant about Latin American development indicators, pilots and governance. " +
    "Given the first question and its answer, write ONE short title (3 to 8 words, at most 60 characters) that a reader would recognize in a sidebar list: " +
    "name the subject (country, indicator, pilot, law) rather than restating the question; no quotation marks, no trailing period, no emoji. " +
    "Never use an em or en dash; use a comma instead. " +
    `Write it in the language the Answer is written in; only if that language is genuinely unclear, write it in ${LANG_NAME[lang]}.`
  );
}

/** Normalize model output into a sidebar-safe title. null when unusable. */
export function cleanTitle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let t = sanitizeDashes(raw.replace(/\s+/g, " ").trim());
  t = t.replace(/^["'«“”‘’]+|["'»“”‘’]+$/g, "").trim();
  t = t.replace(/[.。]+$/g, "").trim();
  if (t.length > TITLE_MAX_CHARS) {
    const cut = t.slice(0, TITLE_MAX_CHARS);
    const sp = cut.lastIndexOf(" ");
    t = (sp > TITLE_MAX_CHARS / 2 ? cut.slice(0, sp) : cut).trim();
  }
  return t.length >= 3 ? t : null;
}

/** The slice of the Anthropic client this module uses; tests inject a fake. */
export interface TitleClientLike {
  messages: {
    create(
      params: {
        model: string;
        max_tokens: number;
        system: string;
        messages: Array<{ role: "user"; content: string }>;
        output_config?: { format: { type: "json_schema"; schema: typeof TITLE_SCHEMA } };
      },
      options?: { timeout?: number },
    ): Promise<{ content: Array<{ type: string; text?: string }> }>;
  };
}

const TITLE_TTFB_MS = 5_000;
const TITLE_DEADLINE_MS = 7_000;

function deadline<T>(ms: number, value: T): Promise<T> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(value), ms);
    (t as { unref?: () => void }).unref?.();
  });
}

export async function generateTitle(opts: {
  apiKey: string;
  /** The provider that answered — after a failover the primary is dead. */
  provider?: ChatProvider;
  question: string;
  answer: string;
  lang: ChatLang;
  client?: TitleClientLike;
  deadlineMs?: number;
}): Promise<string | null> {
  const answer = opts.answer.trim();
  if (!answer) return null;
  try {
    const client: TitleClientLike =
      opts.client ??
      ((opts.provider ? opts.provider.createClient() : createChatClient(opts.apiKey)) as unknown as TitleClientLike);
    const call = client.messages
      .create(
        {
          model: opts.provider ? opts.provider.followupModel() : followupModel(),
          max_tokens: 60,
          system: titleSystemPrompt(opts.lang),
          messages: [
            {
              role: "user",
              content: `Question: ${opts.question.slice(0, 600)}\n\nAnswer: ${answer.slice(0, 1200)}\n\nWrite the title.`,
            },
          ],
          output_config: { format: { type: "json_schema", schema: TITLE_SCHEMA } },
        },
        { timeout: TITLE_TTFB_MS },
      )
      .catch(() => null);
    const res = await Promise.race([call, deadline<null>(opts.deadlineMs ?? TITLE_DEADLINE_MS, null)]);
    if (!res) return null;
    const text = res.content.find((b) => b.type === "text");
    if (!text || typeof text.text !== "string") return null;
    const parsed = JSON.parse(text.text) as { title?: unknown };
    return cleanTitle(parsed.title);
  } catch {
    return null;
  }
}