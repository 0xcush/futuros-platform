// Allowlisted OpenRouter answer models for the chat composer selector.
// The client may only send one of these ids; anything else is dropped and the
// server falls back to the env/provider default. Follow-ups stay on Haiku
// (CHAT_FOLLOWUP_MODEL) — the selector overrides the main answer model only.

export interface ChatModelOption {
  /** OpenRouter model slug (provider/name). */
  id: string;
  /** Display label shown in the UI (name + version). */
  label: string;
  /** True for the product default when the user has not chosen yet. */
  default?: boolean;
}

/** Catalog order matches the composer dropdown. Sonnet 5 is the default. */
export const CHAT_MODEL_OPTIONS: readonly ChatModelOption[] = [
  { id: "moonshotai/kimi-k3", label: "Kimi K3" },
  { id: "deepseek/deepseek-v4-pro", label: "DeepSeek V4 Pro" },
  { id: "anthropic/claude-sonnet-5", label: "Claude Sonnet 5", default: true },
  { id: "openai/gpt-5.6-terra", label: "GPT-5.6 Terra" },
  { id: "anthropic/claude-fable-5", label: "Claude Fable 5" },
  { id: "openai/gpt-5.6-sol", label: "GPT-5.6 Sol" },
] as const;

const ALLOWED = new Set(CHAT_MODEL_OPTIONS.map((m) => m.id));

export const DEFAULT_CHAT_MODEL_ID =
  CHAT_MODEL_OPTIONS.find((m) => m.default)?.id ?? "anthropic/claude-sonnet-5";

/** True when `id` is an allowlisted OpenRouter answer model. */
export function isAllowedChatModel(id: unknown): id is string {
  return typeof id === "string" && ALLOWED.has(id);
}

/** Resolve a request model field to an allowlisted id, or `undefined` when
 *  absent/invalid (caller keeps the provider-chain default). */
export function resolveChatModel(id: unknown): string | undefined {
  return isAllowedChatModel(id) ? id : undefined;
}

/** Label for an allowlisted id; falls back to the raw slug. */
export function chatModelLabel(id: string): string {
  return CHAT_MODEL_OPTIONS.find((m) => m.id === id)?.label ?? id;
}
