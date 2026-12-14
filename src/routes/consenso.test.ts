// The anonymous participant id is a security boundary, not a convenience: it is
// the only key /api/consensus upserts a vote vector by, so a guessable id lets a
// stranger rewrite someone else's answers in the published aggregate. Plain .ts
// (no JSX) and I18nProvider stubbed — importing the route module for one pure
// helper must not drag in Vite's import.meta.glob namespace loader. Run with
// `bun test`.

import { test, expect, mock } from "bun:test";

mock.module("@/i18n/I18nProvider", () => ({
  LANGS: ["es", "en", "pt"],
  I18nProvider: ({ children }: { children: unknown }) => children,
  useLang: () => ({ lang: "es", setLang: () => {}, t: (k: string) => k }),
  useT: () => (k: string) => k,
}));
const { mintParticipantId } = await import("./consenso");

test("participant ids are CSPRNG uuids, not Math.random tokens", () => {
  const id = mintParticipantId();
  expect(id).toMatch(/^anon-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
});

test("minted ids satisfy the server's id shape (store.ts /^[a-z0-9-]{8,64}$/i)", () => {
  const id = mintParticipantId();
  expect(id).toMatch(/^[a-z0-9-]{8,64}$/i);
  expect(id.length).toBe(41); // "anon-" + 36-char uuid, inside the 64 cap
});

test("ids do not repeat across mints", () => {
  const ids = new Set(Array.from({ length: 200 }, () => mintParticipantId()));
  expect(ids.size).toBe(200);
});
