/** Cursor-hosted judge models. Claude is arms A and B — it never judges. */

export const JUDGE_MODELS = {
  gpt: "gpt-5.6-sol-high",
  gemini: "gemini-3.7-flash-high",
} as const;

/** OpenRouter slugs for the automated judge runner. Same families, never Claude. */
export const OPENROUTER_JUDGE_MODELS = {
  gpt: "openai/gpt-4o",
  gemini: "google/gemini-2.5-flash",
} as const;

export type JudgeFamily = keyof typeof JUDGE_MODELS;

export function assertJudgeModelAllowed(slug: string): void {
  const s = slug.toLowerCase();
  if (s.includes("claude") || s.includes("anthropic")) {
    throw new Error(`Claude/Anthropic must never judge (it is arms A and B): ${slug}`);
  }
}

export function judgeModel(family: JudgeFamily, via: "cursor" | "openrouter" = "cursor"): string {
  const slug = via === "openrouter" ? OPENROUTER_JUDGE_MODELS[family] : JUDGE_MODELS[family];
  assertJudgeModelAllowed(slug);
  return slug;
}

// ─────────────────────────────── optional THIRD judge family (V2, amendment-gated)

/** Candidate slugs for an optional third judge family (V2 amendment §"Judges").
 *  SCAFFOLDING ONLY — no third family is active until the dated V2 amendment
 *  names one. Deepseek is the named default candidate because it is independent
 *  of BOTH sides (Claude = arms A/B; Latam-GPT is Llama-3.1-based, so a Llama
 *  judge would share a lineage with arms C/D and is listed only as an alternate). */
export const THIRD_JUDGE_CANDIDATES = {
  deepseek: "deepseek/deepseek-chat",
  qwen: "qwen/qwen-2.5-72b-instruct",
  llama: "meta-llama/llama-3.3-70b-instruct",
} as const;

export type ThirdJudgeFamily = keyof typeof THIRD_JUDGE_CANDIDATES;

export interface ThirdJudge {
  family: ThirdJudgeFamily;
  slug: string;
}

/** Validate-and-enable a third judge family. Refuses any Claude/Anthropic slug
 *  (Claude never judges — it is arms A and B) and any slug from the two
 *  ALREADY-SEATED families (a "third" family must be a genuinely new one, not
 *  a second GPT or Gemini vote). */
export function enableThirdJudge(
  family: ThirdJudgeFamily,
  slug: string = THIRD_JUDGE_CANDIDATES[family],
): ThirdJudge {
  assertJudgeModelAllowed(slug);
  const s = slug.toLowerCase();
  if (/openai|gpt|gemini|google/.test(s)) {
    throw new Error(
      `third judge family must be distinct from the seated GPT and Gemini families: ${slug}`,
    );
  }
  return { family, slug };
}
