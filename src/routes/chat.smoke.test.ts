// Mount the /chat route module without a browser (same technique as
// critical-routes.smoke.test.ts): catches broken imports and i18n file names.
import { expect, test } from "bun:test";

test("the /chat route module and its builder load", async () => {
  const page = await import("./chat.tsx");
  expect(typeof page.ChatPage).toBe("function");
  const routes = await import("./_chat-routes");
  expect(typeof routes.buildChatRoutes).toBe("function");
});

test("routes-chat has the same keys in es, en and pt", async () => {
  const es = (await import("../i18n/es/routes-chat.json")).default as Record<string, string>;
  const en = (await import("../i18n/en/routes-chat.json")).default as Record<string, string>;
  const pt = (await import("../i18n/pt/routes-chat.json")).default as Record<string, string>;
  const keys = Object.keys(es).sort();
  expect(Object.keys(en).sort()).toEqual(keys);
  expect(Object.keys(pt).sort()).toEqual(keys);
  expect(keys.every((k) => k.startsWith("routes-chat."))).toBe(true);
  expect(keys.every((k) => es[k].trim() && en[k].trim() && pt[k].trim())).toBe(true);
});