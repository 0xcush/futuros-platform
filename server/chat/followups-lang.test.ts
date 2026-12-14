// Follow-up language contract. Chips ride under the answer and clicking one
// becomes the next user turn — so a chip in the UI locale while the answer
// mirrored the question's language would flip the thread's language on click.
// The generator therefore writes chips in the ANSWER's language (it receives
// the answer text; no detection code needed) and uses the UI locale only as
// the ambiguity fallback. Run with `bun test`.

import { test, expect } from "bun:test";
import { followupsSystemPrompt, generateFollowups } from "./followups.js";
import type { ChatProvider } from "./provider.js";

test("system prompt orders answer-language chips, UI locale only as fallback", () => {
  for (const [lang, name] of [
    ["es", "Spanish"],
    ["en", "English"],
    ["pt", "Portuguese"],
  ] as const) {
    const p = followupsSystemPrompt(lang);
    expect(p).toContain("the language the Answer is written in, whatever it is");
    // Fallback is scoped to the unclear case — never an unconditional
    // "write them in <locale>" that overrides the conversation.
    expect(p).toContain(`genuinely unclear, write them in ${name}`);
    expect(p).not.toContain(`Write them in ${name}.`);
  }
});

test("generateFollowups sends exactly the exported system prompt to the model", async () => {
  // Capturing fake provider: proves the language contract tested above is the
  // one the live call actually ships, and that questions round-trip.
  let sentSystem: unknown;
  const fakeClient = {
    messages: {
      create: async (params: { system?: unknown }) => {
        sentSystem = params.system;
        return {
          content: [
            { type: "text", text: JSON.stringify({ questions: ["¿Y la tendencia?", "¿Comparar con Chile?", "¿Qué piloto lo mueve?"] }) },
          ],
        };
      },
    },
  };
  const provider = {
    info: { id: "anthropic", label: "Anthropic", sovereign: false, model: "test" },
    createClient: () => fakeClient,
    answerModel: () => "test-answer",
    followupModel: () => "test-followup",
  } as unknown as ChatProvider;

  const out = await generateFollowups({
    apiKey: "unused",
    provider,
    question: "Hoe doet Suriname het in onderwijs?",
    answer: "Suriname scoort 62 op onderwijsdekking [[cite:x]].",
    lang: "es",
  });
  expect(sentSystem).toBe(followupsSystemPrompt("es"));
  expect(out).toEqual(["¿Y la tendencia?", "¿Comparar con Chile?", "¿Qué piloto lo mueve?"]);
});
