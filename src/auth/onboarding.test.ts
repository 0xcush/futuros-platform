// First-login onboarding gating. Run with `bun test src/auth/onboarding.test.ts`.
import { expect, test } from "bun:test";
import { ONBOARDING_KEY_PREFIX, ONBOARDING_WINDOW_MS, markOnboardingDone, shouldShowOnboarding } from "./onboarding";

function fakeStorage() {
  const bag: Record<string, string> = {};
  return {
    bag,
    getItem: (k: string) => bag[k] ?? null,
    setItem: (k: string, v: string) => {
      bag[k] = v;
    },
  };
}

const NOW = Date.parse("2026-10-14T12:00:00.000Z");

test("shows once for a user created inside the window, then never again for that user", () => {
  const s = fakeStorage();
  const u = { id: "u1", createdAt: "2026-10-14T11:58:00.000Z" };
  expect(shouldShowOnboarding(u, s, NOW)).toBe(true);
  markOnboardingDone("u1", s);
  expect(s.bag[`${ONBOARDING_KEY_PREFIX}u1`]).toBe("1");
  expect(shouldShowOnboarding(u, s, NOW)).toBe(false);
  expect(shouldShowOnboarding({ id: "u2", createdAt: "2026-10-14T11:58:00.000Z" }, s, NOW)).toBe(true); // other user, same device
});

test("never shows for accounts older than the window, unparsable dates, or without storage", () => {
  const s = fakeStorage();
  expect(shouldShowOnboarding({ id: "u3", createdAt: new Date(NOW - ONBOARDING_WINDOW_MS - 1).toISOString() }, s, NOW)).toBe(false);
  expect(shouldShowOnboarding({ id: "u4", createdAt: "" }, s, NOW)).toBe(false);
  expect(shouldShowOnboarding({ id: "u5", createdAt: "yesterday" }, s, NOW)).toBe(false);
  expect(shouldShowOnboarding({ id: "u6", createdAt: "2026-10-14T11:58:00.000Z" }, null, NOW)).toBe(false);
  markOnboardingDone("u6", null); // must not throw
});
