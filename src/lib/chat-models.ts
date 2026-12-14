// Client-side mirror of the OpenRouter answer-model catalog.
// Server allowlist in `server/chat/models.ts` is authoritative — keep ids in sync.

export interface ChatModelOption {
  id: string;
  label: string;
  default?: boolean;
}

export const CHAT_MODEL_OPTIONS: readonly ChatModelOption[] = [
  { id: "moonshotai/kimi-k3", label: "Kimi K3" },
  { id: "deepseek/deepseek-v4-pro", label: "DeepSeek V4 Pro" },
  { id: "anthropic/claude-sonnet-5", label: "Claude Sonnet 5", default: true },
  { id: "openai/gpt-5.6-terra", label: "GPT-5.6 Terra" },
  { id: "anthropic/claude-fable-5", label: "Claude Fable 5" },
  { id: "openai/gpt-5.6-sol", label: "GPT-5.6 Sol" },
] as const;

export const DEFAULT_CHAT_MODEL_ID =
  CHAT_MODEL_OPTIONS.find((m) => m.default)?.id ?? "anthropic/claude-sonnet-5";

/** Menu order: default model first, then the rest A→Z by label. */
export const CHAT_MODEL_OPTIONS_DISPLAY: readonly ChatModelOption[] = (() => {
  const pinned = CHAT_MODEL_OPTIONS.find((m) => m.id === DEFAULT_CHAT_MODEL_ID);
  const rest = CHAT_MODEL_OPTIONS.filter((m) => m.id !== DEFAULT_CHAT_MODEL_ID)
    .slice()
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
  return pinned ? [pinned, ...rest] : rest;
})();

const ALLOWED = new Set(CHAT_MODEL_OPTIONS.map((m) => m.id));

// Boot cache. The answer model is a per-user preference stored in
// user_preference(key=chat_model); this one localStorage key only lets the chat
// panel and /chat show the right model on the first paint, before the session
// and the preference have loaded (same role as `futuros_lang` for the i18n
// provider). The account copy is authoritative and replaces it on sign-in.
const BOOT_CACHE_KEY = "futuros_chat_model";
let sink: ((id: string) => void) | null = null;

export function isAllowedChatModel(id: unknown): id is string {
  return typeof id === "string" && ALLOWED.has(id);
}

export function chatModelLabel(id: string): string {
  return CHAT_MODEL_OPTIONS.find((m) => m.id === id)?.label ?? id;
}

function writeBootCache(id: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BOOT_CACHE_KEY, id);
  } catch {
    /* non-fatal */
  }
}

/** The boot-cached model, else Sonnet 5. */
export function loadChatModel(): string {
  if (typeof window === "undefined") return DEFAULT_CHAT_MODEL_ID;
  try {
    const raw = window.localStorage.getItem(BOOT_CACHE_KEY);
    if (isAllowedChatModel(raw)) return raw;
  } catch {
    /* quota / disabled */
  }
  return DEFAULT_CHAT_MODEL_ID;
}

export function saveChatModel(id: string): void {
  if (!isAllowedChatModel(id)) return;
  writeBootCache(id);
  sink?.(id);
}

/** Refresh the boot cache from the server copy and route later saves to `s`.
 *  Called by WorkspaceSync once the preference has loaded. */
export function bindChatModelSink(initial: unknown, s: (id: string) => void): void {
  sink = null;
  if (isAllowedChatModel(initial)) writeBootCache(initial);
  sink = s;
}

export function unbindChatModelSink(): void {
  sink = null;
}
