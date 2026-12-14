// Rendering tests for ChatMessage's retry gating. The store's retry re-asks the
// LAST question and slices off everything after it, so the Retry affordance may
// only render on the newest turn — an older errored turn offering Retry would
// silently re-ask the wrong question and destroy the newer exchanges. Rendered
// via react-dom/server; error-only turns exercise no context-bound hooks.
// Plain .ts (createElement, no JSX) because the app tsconfig only excludes
// *.test.ts from the production typecheck. Run with `bun test`.

import { test, expect, mock } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChatTurn } from "@/store/chatStore";
import { CHAT_STRINGS } from "./strings";

// I18nProvider's namespace auto-loader uses Vite's import.meta.glob, which does
// not exist under bun; stub the two hooks the chat components call. The mock
// must land before the component module evaluates, hence the dynamic import.
mock.module("@/i18n/I18nProvider", () => ({
  useLang: () => ({ lang: "es", setLang: () => {}, t: (k: string) => k }),
  useT: () => (k: string) => k,
}));
const { ChatMessage } = await import("./ChatMessage");

const noop = () => {};

const render = (turn: ChatTurn, isLast: boolean) =>
  renderToStaticMarkup(
    createElement(ChatMessage, {
      turn,
      lang: "es",
      streaming: false,
      isLast,
      question: "¿Cómo va Brasil?",
      citations: [],
      onFollowup: noop,
      onRetry: noop,
      onFeedback: noop,
    }),
  );

const erroredTurn: ChatTurn = { id: "t2", role: "assistant", content: "", error: "upstream" };

test("an errored LAST turn offers Retry", () => {
  const html = render(erroredTurn, true);
  expect(html).toContain(CHAT_STRINGS.es.retry);
});

test("an errored OLDER turn shows the error but no Retry", () => {
  const html = render(erroredTurn, false);
  expect(html).toContain(CHAT_STRINGS.es.errorUpstream);
  expect(html).not.toContain(CHAT_STRINGS.es.retry);
});

test("the empty-answer fallback only offers Retry on the last turn", () => {
  const empty: ChatTurn = { id: "t2", role: "assistant", content: "" };
  expect(render(empty, true)).toContain(CHAT_STRINGS.es.retry);
  const older = render(empty, false);
  expect(older).toContain(CHAT_STRINGS.es.emptyAnswer);
  expect(older).not.toContain(CHAT_STRINGS.es.retry);
});

test("a refusal never offers Retry, last or not", () => {
  const declined: ChatTurn = { id: "t2", role: "assistant", content: "", error: "declined" };
  expect(render(declined, true)).not.toContain(CHAT_STRINGS.es.retry);
  expect(render(declined, false)).not.toContain(CHAT_STRINGS.es.retry);
});

test("no language pack advertises Expand / Ampliar", () => {
  for (const lang of ["es", "en", "pt"] as const) {
    const pack = CHAT_STRINGS[lang] as Record<string, unknown>;
    expect(pack.expand).toBeUndefined();
    expect(pack.expandHint).toBeUndefined();
    expect(pack.expandedMode).toBeUndefined();
    expect(pack.briefNote).toBeUndefined();
  }
});

test("ChatMessage has no Expand / Ampliar affordance (content turns need router+query, so this is source-level)", () => {
  const src = readFileSync(new URL("./ChatMessage.tsx", import.meta.url), "utf8");
  expect(src).not.toContain("onExpand");
  expect(src).not.toContain("s.expand");
  expect(src).not.toContain("turn.expandable");
  expect(src).not.toContain("briefNote");
});
