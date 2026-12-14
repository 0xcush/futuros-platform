import { stripReasoningFenceDisplay } from "@/lib/reasoning-fence";

const CLARIFY_FENCE_RE = /```futuros:clarify\b[^\n]*\n?[\s\S]*?```/g;

/** Minimum prose length (after fences/cites stripped) for a "long" first answer. */
export const SUBSTANTIVE_ANSWER_MIN_CHARS = 320;

export function stripClarifyFences(text: string): string {
  if (!text.includes("```futuros:clarify")) return text;
  let out = text.replace(CLARIFY_FENCE_RE, "");
  const dangling = out.indexOf("```futuros:clarify");
  if (dangling !== -1) out = out.slice(0, dangling);
  return out.replace(/\n{3,}/g, "\n\n").trim();
}

export function hasClarifyFence(text: string): boolean {
  return text.includes("```futuros:clarify");
}

export function isSubstantiveAssistantAnswer(content: string): boolean {
  const body = stripReasoningFenceDisplay(stripClarifyFences(content))
    .replace(/\[\[cite:[^\]]+\]\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return body.length >= SUBSTANTIVE_ANSWER_MIN_CHARS;
}

/** Follow-up chips belong after the first long answer — not on clarify-only turns. */
export function shouldShowAnswerFollowups(content: string, priorSubstantiveCount: number): boolean {
  if (hasClarifyFence(content)) return false;
  if (isSubstantiveAssistantAnswer(content)) return true;
  return priorSubstantiveCount > 0;
}
