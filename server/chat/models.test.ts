import { describe, expect, test } from "bun:test";
import {
  CHAT_MODEL_OPTIONS,
  DEFAULT_CHAT_MODEL_ID,
  chatModelLabel,
  isAllowedChatModel,
  resolveChatModel,
} from "./models.ts";

describe("chat model catalog", () => {
  test("default is Claude Sonnet 5", () => {
    expect(DEFAULT_CHAT_MODEL_ID).toBe("anthropic/claude-sonnet-5");
    expect(CHAT_MODEL_OPTIONS.some((m) => m.id === DEFAULT_CHAT_MODEL_ID && m.default)).toBe(true);
  });

  test("allowlist accepts catalog ids only", () => {
    for (const m of CHAT_MODEL_OPTIONS) {
      expect(isAllowedChatModel(m.id)).toBe(true);
      expect(resolveChatModel(m.id)).toBe(m.id);
    }
    expect(isAllowedChatModel("anthropic/claude-sonnet-4.6")).toBe(false);
    expect(resolveChatModel("openai/gpt-4o")).toBeUndefined();
    expect(resolveChatModel(null)).toBeUndefined();
    expect(resolveChatModel("")).toBeUndefined();
  });

  test("labels include name and version number", () => {
    expect(chatModelLabel("anthropic/claude-sonnet-5")).toBe("Claude Sonnet 5");
    expect(chatModelLabel("openai/gpt-5.6-sol")).toBe("GPT-5.6 Sol");
    expect(chatModelLabel("moonshotai/kimi-k3")).toBe("Kimi K3");
    expect(chatModelLabel("deepseek/deepseek-v4-pro")).toBe("DeepSeek V4 Pro");
    expect(chatModelLabel("anthropic/claude-fable-5")).toBe("Claude Fable 5");
    expect(chatModelLabel("openai/gpt-5.6-terra")).toBe("GPT-5.6 Terra");
  });
});
