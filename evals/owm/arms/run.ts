// Model-aware arm driver — bare (no tools) + corpus (full Futuros runChat).
// Mirrors evals/h2h/arms/ab.ts but parameterises model id and provider route.

import Anthropic from "@anthropic-ai/sdk";
import { runChat, type ChatClientLike, type RunChatDeps } from "../../../server/chat/handler.js";
import { collectReturnedIds, collectSourceValues } from "../../../server/chat/faithfulness.js";
import type { ChatProvider } from "../../../server/chat/provider.js";
import { drain } from "../../h2h/sse.js";
import type { Lang } from "../../h2h/types.js";
import { modelById } from "../models/manifest.js";
import type { ModelManifestEntry, ModelRunResult, OwmArm, OwmRoute } from "../types.js";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api";
const OPENROUTER_HEADERS = {
  "HTTP-Referer": "https://futuros.xyz",
  "X-Title": "Futuros OWM eval",
};
const CLIENT_OPTS = { timeout: 120_000, maxRetries: 2 } as const;
const BUDGET_MS = 100_000;

export interface RunModelArmOpts {
  modelId: string;
  arm: OwmArm;
  itemId: string;
  dimension: "D3" | "D4";
  question: string;
  lang: Lang;
  apiKey: string;
  route: OwmRoute;
  sovereignBaseUrl?: string;
  data: RunChatDeps["data"];
  createClient?: RunChatDeps["createClient"];
}

function resolveModel(modelId: string): ModelManifestEntry {
  return modelById(modelId);
}

function modelSlug(model: ModelManifestEntry, route: OwmRoute): string {
  if (route === "sovereign") return model.sovereignModelName;
  if (!model.openRouterSlug) throw new Error(`${model.id}: no OpenRouter slug`);
  return model.openRouterSlug;
}

export function buildModelProvider(
  model: ModelManifestEntry,
  route: OwmRoute,
  apiKey: string,
  sovereignBaseUrl?: string,
): ChatProvider {
  const slug = modelSlug(model, route);
  if (route === "sovereign") {
    if (!sovereignBaseUrl) throw new Error("sovereign route requires sovereignBaseUrl");
    return {
      info: { id: "sovereign", label: "Soberano", sovereign: true, model: slug },
      createClient: () => new Anthropic({ apiKey, baseURL: sovereignBaseUrl, ...CLIENT_OPTS }),
      answerModel: () => slug,
      followupModel: () => slug,
    };
  }
  return {
    info: { id: "openrouter", label: "OpenRouter", sovereign: false, model: slug },
    createClient: () =>
      new Anthropic({
        apiKey,
        baseURL: OPENROUTER_BASE_URL,
        defaultHeaders: OPENROUTER_HEADERS,
        ...CLIENT_OPTS,
      }),
    answerModel: () => slug,
    followupModel: () => slug,
  };
}

function bareClient(
  provider: ChatProvider,
  apiKey: string,
  createClient?: RunChatDeps["createClient"],
): ChatClientLike {
  return createClient ? createClient(apiKey) : provider.createClient();
}

export async function runModelArm(opts: RunModelArmOpts): Promise<ModelRunResult> {
  const model = resolveModel(opts.modelId);
  const provider = buildModelProvider(model, opts.route, opts.apiKey, opts.sovereignBaseUrl);
  const slug = provider.answerModel();

  try {
    if (opts.arm === "bare") {
      const client = bareClient(provider, opts.apiKey, opts.createClient);
      let text = "";
      const stream = client.messages.stream({
        model: slug,
        max_tokens: 8192,
        messages: [{ role: "user", content: opts.question }],
      });
      stream.on("text", (d) => { text += d; });
      const msg = await stream.finalMessage();
      if (!text) {
        for (const block of msg.content) if (block.type === "text") text += block.text;
      }
      return {
        modelId: opts.modelId,
        arm: "bare",
        itemId: opts.itemId,
        dimension: opts.dimension,
        text,
        truncated: msg.stop_reason === "max_tokens",
        hadDone: true,
        returnedIds: [],
        sourceValues: [],
        tools: [],
        evidence: "",
      };
    }

    const returnedIds = new Set<string>();
    const sourceValues = new Map<string, number[]>();
    const evidence: string[] = [];

    const stream = await runChat(
      {
        messages: [{ role: "user", content: opts.question }],
        lang: opts.lang,
        mode: "full",
      },
      {
        data: opts.data,
        apiKey: opts.apiKey,
        budgetMs: BUDGET_MS,
        followups: false,
        providers: opts.createClient ? undefined : [provider],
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
      modelId: opts.modelId,
      arm: "corpus",
      itemId: opts.itemId,
      dimension: opts.dimension,
      text: d.text,
      truncated: d.truncated,
      hadDone: d.hadDone,
      returnedIds: [...returnedIds],
      sourceValues: [...sourceValues.entries()],
      tools: d.tools,
      evidence: evidence.join("\n\n"),
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      modelId: opts.modelId,
      arm: opts.arm,
      itemId: opts.itemId,
      dimension: opts.dimension,
      text: "",
      truncated: false,
      hadDone: false,
      returnedIds: [],
      sourceValues: [],
      tools: [],
      evidence: "",
      error: msg,
    };
  }
}
