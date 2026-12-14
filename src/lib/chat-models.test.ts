import { describe, expect, test } from "bun:test";
import { CHAT_MODEL_OPTIONS as serverOptions, DEFAULT_CHAT_MODEL_ID as serverDefault } from "../../server/chat/models.ts";
import { CHAT_MODEL_OPTIONS as clientOptions, CHAT_MODEL_OPTIONS_DISPLAY, DEFAULT_CHAT_MODEL_ID as clientDefault } from "./chat-models.ts";

describe("chat model catalog sync", () => {
  test("client mirror matches server allowlist", () => {
    expect(clientDefault).toBe(serverDefault);
    expect(clientOptions.map((m) => m.id)).toEqual(serverOptions.map((m) => m.id));
    expect(clientOptions.map((m) => m.label)).toEqual(serverOptions.map((m) => m.label));
  });

  test("menu lists default model first, then A→Z", () => {
    expect(CHAT_MODEL_OPTIONS_DISPLAY[0]?.id).toBe(clientDefault);
    const rest = CHAT_MODEL_OPTIONS_DISPLAY.slice(1).map((m) => m.label);
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })));
  });
});
