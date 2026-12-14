// resolveActor: null when unsigned; org ids from member rows when signed in.
import { expect, test } from "bun:test";
import { resetHistoryAuth, resolveActor } from "./history-auth.js";

test("resolveActor returns null when there is no session module / no cookie", async () => {
  resetHistoryAuth();
  // Force an unconfigured auth env so requireUser short-circuits without I/O.
  const prev = {
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
    DATABASE_URL: process.env.DATABASE_URL,
    DATABASE_URL_UNPOOLED: process.env.DATABASE_URL_UNPOOLED,
  };
  delete process.env.BETTER_AUTH_SECRET;
  delete process.env.BETTER_AUTH_URL;
  delete process.env.DATABASE_URL;
  delete process.env.DATABASE_URL_UNPOOLED;
  try {
    expect(await resolveActor(new Request("https://futuros.xyz/api/chat"))).toBeNull();
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetHistoryAuth();
  }
});
