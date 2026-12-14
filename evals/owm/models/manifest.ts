// Five-model slate — locked at prereg before any scored generation.
// Fine-tune readiness and deployability are STATIC rubric scores (0–1), not
// measured at run time. Corpus-facing metrics come from the D3/D4 battery.

import type { ModelManifestEntry } from "../types.js";

/** Rubric helpers — each criterion is 0 or 1; mean → 0–1 score. */
function ft(...criteria: boolean[]): number {
  return criteria.length ? criteria.filter(Boolean).length / criteria.length : 0;
}

export const OWM_MODELS: ModelManifestEntry[] = [
  {
    id: "llama-3.3-70b",
    displayName: "Meta Llama 3.3 70B Instruct",
    huggingFaceId: "meta-llama/Llama-3.3-70B-Instruct",
    openRouterSlug: "meta-llama/llama-3.3-70b-instruct",
    sovereignModelName: "meta-llama/Llama-3.3-70B-Instruct",
    license: "Llama 3.3 Community",
    contextTokens: 128_000,
    fineTuneReadiness: ft(
      true,  // weights on HF
      true,  // commercial fine-tune permitted under Llama license
      true,  // model card + training docs
      true,  // widespread LoRA/full recipes
      true,  // 70B fits 2×H100 with quantisation
    ),
    deployability: ft(true, true, true, true, true),
  },
  {
    id: "nemotron-70b",
    displayName: "NVIDIA Llama 3.1 Nemotron 70B Instruct",
    huggingFaceId: "nvidia/Llama-3.1-Nemotron-70B-Instruct",
    // Nemotron-70B is not on OpenRouter; Nemotron-3-Super is the OR proxy for screening.
    openRouterSlug: "nvidia/nemotron-3-super-120b-a12b",
    sovereignModelName: "nvidia/Llama-3.1-Nemotron-70B-Instruct",
    license: "NVIDIA Open Model",
    contextTokens: 128_000,
    fineTuneReadiness: ft(true, true, true, true, true),
    deployability: ft(true, true, true, false, true), // MoE 120B proxy on OR ≠ 70B box fit
    tier1Notes: "OpenRouter screens via nemotron-3-super-120b; sovereign runs use the 70B HF weights.",
  },
  {
    id: "kimi-k3",
    displayName: "Moonshot Kimi K3",
    huggingFaceId: "moonshotai/Kimi-K2-Instruct", // K3 API-only at lock; nearest public weights
    openRouterSlug: "moonshotai/kimi-k3",
    sovereignModelName: "moonshotai/kimi-k3",
    license: "API / weights unclear",
    contextTokens: 256_000,
    fineTuneReadiness: ft(
      false, // public weight download not confirmed for K3 at prereg lock
      false, // license for sovereign fine-tune unclear
      true,  // vendor docs exist
      false, // no public fine-tune recipe for K3 weights
      true,  // API inference available
    ),
    deployability: ft(true, false, true, false, true),
    tier1Notes:
      "Tier-1 self-host eligibility is UNVERIFIED at lock — API-available but public weights/license for fine-tune may fail strict open-weight criteria. Scored honestly on the static rubric.",
  },
  {
    id: "qwen-2.5-72b",
    displayName: "Qwen 2.5 72B Instruct",
    huggingFaceId: "Qwen/Qwen2.5-72B-Instruct",
    openRouterSlug: "qwen/qwen-2.5-72b-instruct",
    sovereignModelName: "Qwen/Qwen2.5-72B-Instruct",
    license: "Qwen License",
    contextTokens: 128_000,
    fineTuneReadiness: ft(true, true, true, true, true),
    deployability: ft(true, true, true, true, true),
  },
  {
    id: "deepseek-v3",
    displayName: "DeepSeek V3",
    huggingFaceId: "deepseek-ai/DeepSeek-V3",
    openRouterSlug: "deepseek/deepseek-chat-v3-0324",
    sovereignModelName: "deepseek-ai/DeepSeek-V3",
    license: "DeepSeek License",
    contextTokens: 64_000,
    fineTuneReadiness: ft(true, true, true, true, false), // 671B MoE — fine-tune needs cluster
    deployability: ft(true, true, true, false, true), // inference via API/MoE; full weights heavy
    tier1Notes: "Frontier MoE — strong API/OR screening; sovereign full-weight hosting is out of 2×H100 scope.",
  },
];

export function modelById(id: string): ModelManifestEntry {
  const m = OWM_MODELS.find((x) => x.id === id);
  if (!m) throw new Error(`unknown model id: ${id}`);
  return m;
}
