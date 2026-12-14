// Arm A/B driver for the head-to-head eval.
//
// Arm A is the bare-model control: a single direct Messages call — no tools,
// no system prompt, just the question. It deliberately does NOT go through
// runChat with `corpusOnly: true`: per server/chat/types.ts, corpusOnly
// withholds only the EXTERNAL web tools while corpus tools still run, so a
// corpusOnly run is not a bare control and B−A (the study's central
// measurement) would be invalid. Model resolution and OpenRouter/direct
// routing match production via answerModel()/createChatClient().
//
// Arm B is the real production loop: runChat in-process, full toolset, with
// the onTool observer harvesting returnedIds/sourceValues/evidence — the
// evidence the model actually saw (also the source of arm D's pre-baked
// evidence packet).

import { runChat } from "../../../server/chat/handler.js";
import type { RunChatDeps } from "../../../server/chat/handler.js";
import { collectReturnedIds, collectSourceValues } from "../../../server/chat/faithfulness.js";
import { answerModel, createChatClient } from "../../../server/chat/provider.js";
import { drain } from "../sse.js";
import type { Framing, Lang } from "../types.js";

export interface ArmResult {
  text: string;
  returnedIds: Set<string>;
  sourceValues: Map<string, number[]>;
  /** Concatenated tool results — the evidence the model actually saw. Also the
   *  source of arm D's pre-baked evidence packet. Empty for arm A. */
  evidence: string;
  tools: string[];
  truncated: boolean;
  hadDone: boolean;
}

export interface RunArmOpts {
  arm: "A" | "B";
  framing: Framing;
  question: string;
  lang: Lang;
  apiKey: string;
  data: RunChatDeps["data"];
  /** Test seam: injected for BOTH arms; scripted fakes replace the network. */
  createClient?: RunChatDeps["createClient"];
  /** Arm A output ceiling. Default 8192 (production's full-tier ceiling);
   *  matched-framing callers pass their own smaller budget. Arm B's ceiling is
   *  governed by runChat's mode tiers, not this field. */
  maxTokens?: number;
}

/** Both framings currently share the production wall-clock budget, so real
 *  truncation bites in either. The per-framing table is the extension point
 *  if matched is ever tuned down. */
const BUDGET_MS: Record<Framing, number> = { native: 100_000, matched: 100_000 };

/** Single entry point downstream tasks depend on; dispatches on `opts.arm`. */
export async function runArm(opts: RunArmOpts): Promise<ArmResult> {
  return opts.arm === "A" ? runArmA(opts) : runArmB(opts);
}

async function runArmA(opts: RunArmOpts): Promise<ArmResult> {
  const client = opts.createClient ? opts.createClient(opts.apiKey) : createChatClient(opts.apiKey);
  const params = {
    model: answerModel(),
    max_tokens: opts.maxTokens ?? 8192,
    messages: [{ role: "user" as const, content: opts.question }],
  };
  // Live OpenRouter: the SDK `.stream()` SSE hang we hit on this key. Tests
  // inject `createClient` and only implement `.stream()`, so they stay there.
  // Non-streaming `messages.create` is the Messages API we already smoke-tested.
  // Call on the resource directly — extracting `.create` loses `this._client`.
  const messages = client.messages;
  if (!opts.createClient && "create" in messages && typeof messages.create === "function") {
    const msg = await messages.create(params);
    let text = "";
    for (const block of msg.content) if (block.type === "text") text += block.text;
    return {
      text,
      returnedIds: new Set(),
      sourceValues: new Map(),
      evidence: "",
      tools: [],
      truncated: msg.stop_reason === "max_tokens",
      hadDone: true,
    };
  }
  let text = "";
  const stream = client.messages.stream(params);
  stream.on("text", (d) => { text += d; });
  const msg = await stream.finalMessage();
  // Scripted fakes replay deltas synchronously via on(); the real SDK streams
  // them before finalMessage resolves. Fall back to the final content blocks
  // in case a client surfaced no deltas at all.
  if (!text) for (const block of msg.content) if (block.type === "text") text += block.text;
  return {
    text,
    returnedIds: new Set(),
    sourceValues: new Map(),
    evidence: "",
    tools: [],
    truncated: msg.stop_reason === "max_tokens",
    hadDone: true,
  };
}

async function runArmB(opts: RunArmOpts): Promise<ArmResult> {
  const returnedIds = new Set<string>();
  const sourceValues = new Map<string, number[]>();
  const evidence: string[] = [];

  const stream = await runChat(
    {
      messages: [{ role: "user", content: opts.question }],
      lang: opts.lang,
      mode: opts.framing === "matched" ? "brief" : "full",
    },
    {
      data: opts.data,
      apiKey: opts.apiKey,
      budgetMs: BUDGET_MS[opts.framing],
      followups: false,
      createClient: opts.createClient,
      onTool: ({ name, result, citations }) => {
        evidence.push(`=== ${name} ===\n${JSON.stringify(result)}`);
        for (const cit of citations) if (cit?.id) returnedIds.add(cit.id);
        for (const id of collectReturnedIds(result)) returnedIds.add(id);
        for (const { id, value } of collectSourceValues(result)) {
          const arr = sourceValues.get(id) ?? [];
          arr.push(value);
          sourceValues.set(id, arr);
        }
      },
    },
  );

  const d = await drain(stream);
  return {
    text: d.text,
    returnedIds,
    sourceValues,
    evidence: evidence.join("\n\n"),
    tools: d.tools,
    truncated: d.truncated,
    hadDone: d.hadDone,
  };
}
