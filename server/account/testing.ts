// Test fixtures shared by the server/account tests: a stub session, in-memory
// store, recording audit + email. Never imported by production code.

import type { AuditInput } from "../auth/audit.js";
import type { AuthEmailMessage } from "../auth/email.js";
import type { SessionUser } from "../auth/session.js";
import type { WorkspaceDeps } from "./deps.js";
import { createMemoryStore, type MemoryStore } from "./store-memory.js";
import type { AccountUser } from "./types.js";

export const SECRET = "k".repeat(40);
export const NOW = new Date("2026-10-14T12:00:00.000Z");

export const alice: AccountUser = {
  id: "u_alice",
  email: "alice@example.org",
  name: "Alice",
  locale: "es",
  image: null,
  deletedAt: null,
  createdAt: "2026-10-01T00:00:00.000Z",
};

export const bob: AccountUser = { ...alice, id: "u_bob", email: "bob@example.org", name: "Bob" };

export const sessionOf = (u: AccountUser): SessionUser => ({ id: u.id, email: u.email, name: u.name, locale: u.locale });

export interface TestDeps extends WorkspaceDeps {
  store: MemoryStore;
  audits: AuditInput[];
  sent: AuthEmailMessage[];
  posthog: string[];
}

export function depsFor(user: AccountUser | null, store: MemoryStore = createMemoryStore({ users: user ? [user] : [] })): TestDeps {
  const audits: AuditInput[] = [];
  const sent: AuthEmailMessage[] = [];
  const posthog: string[] = [];
  return {
    store,
    requireUser: async () => (user && !user.deletedAt ? sessionOf(user) : null),
    audit: async (i) => void audits.push(i),
    sendEmail: async (m) => {
      sent.push(m);
      return { ok: true, id: "email_1" };
    },
    env: { VERCEL_ENV: "development", BETTER_AUTH_SECRET: SECRET, RESEND_API_KEY: "re_test" },
    fetchImpl: async (url, init) => {
      posthog.push(`${url} ${String(init.body)}`);
      return { ok: true, status: 200 };
    },
    now: () => NOW,
    audits,
    sent,
    posthog,
  };
}

/** Same store + audit sinks, a different signed-in user. */
export function asUser(deps: TestDeps, user: AccountUser | null): TestDeps {
  return { ...deps, requireUser: async () => (user && !user.deletedAt ? sessionOf(user) : null) };
}

export function browserReq(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set("origin", "https://futuros.xyz");
  headers.set("x-real-ip", "10.0.0.7");
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  return new Request(`https://futuros.xyz${path}`, { ...init, headers });
}
