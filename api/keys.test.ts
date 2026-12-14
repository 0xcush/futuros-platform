// The real api/keys.ts and api/embed-tokens.ts entries on a deployment without
// the accounts stack: anonymous callers are refused, nothing crashes.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { DELETE as DELETE_EMBED, GET as GET_EMBED, POST as POST_EMBED } from "./embed-tokens.js";
import { DELETE, GET, POST } from "./keys.js";

const SAVED = { ...process.env };
beforeEach(() => {
  delete process.env.DATABASE_URL;
  delete process.env.DATABASE_URL_UNPOOLED;
  delete process.env.BETTER_AUTH_SECRET;
  delete process.env.AUTH_SECRET;
  delete process.env.AUTH_WALL_DISABLED;
});
afterEach(() => {
  for (const k of Object.keys(process.env)) if (!(k in SAVED)) delete process.env[k];
  Object.assign(process.env, SAVED);
});

const send = (fn: (r: Request) => Promise<Response>, path: string, method: string, body?: unknown) =>
  fn(new Request(`https://futuros.xyz${path}`, { method, headers: { "content-type": "application/json", origin: "https://futuros.xyz" }, body: body === undefined ? undefined : JSON.stringify(body) }));

test("/api/keys without a session is 401 on every method (or 503 when the stack is absent), never a 500", async () => {
  for (const [fn, method] of [[GET, "GET"], [POST, "POST"], [DELETE, "DELETE"]] as const) {
    const r = await send(fn, "/api/keys", method, method === "GET" ? undefined : { name: "x", keyId: "k" });
    expect([401, 503]).toContain(r.status);
  }
});

test("/api/embed-tokens without a session is 401 on every method (or 503 when the stack is absent), never a 500", async () => {
  for (const [fn, method] of [[GET_EMBED, "GET"], [POST_EMBED, "POST"], [DELETE_EMBED, "DELETE"]] as const) {
    const r = await send(fn, "/api/embed-tokens", method, method === "GET" ? undefined : { label: "x", id: "i" });
    expect([401, 503]).toContain(r.status);
  }
});
