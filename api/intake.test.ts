// Intake validation — the new `kind: "intro"` path (IntroRequestButton now
// delivers through /api/intake instead of PostHog person properties) plus the
// existing kinds stay honest about required fields and control-char sanitization.

import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { validateIntake, POST } from "./intake.js";
import { resetDefaultLimiter } from "../server/http/rate-limit.js";

test("kind intro accepts a complete pledge and lowercases the email", () => {
  const r = validateIntake({
    kind: "intro",
    name: "Ada",
    email: "  Ada@Example.COM ",
    target: "persona-mx-amlo",
    context: "Quiero una intro para un piloto de salud digital.",
    lang: "es",
  });
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  expect(r.item.kind).toBe("intro");
  if (r.item.kind !== "intro") return;
  expect(r.item.email).toBe("ada@example.com");
  expect(r.item.name).toBe("Ada");
  expect(r.item.target).toBe("persona-mx-amlo");
  expect(r.item.context).toContain("salud digital");
});

test("kind intro rejects a missing or short context", () => {
  expect(validateIntake({ kind: "intro", name: "Ada", email: "a@b.co", target: "x", context: "hi" }).ok).toBe(false);
  expect(validateIntake({ kind: "intro", name: "Ada", email: "a@b.co", target: "x" }).ok).toBe(false);
});

test("kind intro rejects a bad email or missing target", () => {
  expect(validateIntake({ kind: "intro", name: "Ada", email: "not-an-email", target: "x", context: "enough text" }).ok).toBe(false);
  expect(validateIntake({ kind: "intro", name: "Ada", email: "a@b.co", target: "", context: "enough text" }).ok).toBe(false);
});

test("kind intro collapses control characters in the name (Mailgun subject path)", () => {
  const r = validateIntake({
    kind: "intro",
    name: "Ada\r\nBcc: evil@x.tld",
    email: "a@b.co",
    target: "persona-x",
    context: "enough context here",
  });
  expect(r.ok).toBe(true);
  if (!r.ok || r.item.kind !== "intro") return;
  expect(r.item.name).not.toMatch(/[\r\n]/);
  expect(r.item.name).toContain("Ada");
});

test("unknown kind is rejected (fail closed — no silent drop into another queue)", () => {
  const r = validateIntake({ kind: "cohort", name: "Ada", email: "a@b.co" });
  expect(r.ok).toBe(false);
  if (r.ok) return;
  expect(r.error).toContain("kind");
});

// ---- Aggregate operator-notify ceiling ---------------------------------------------
// Every accepted submission mails the operator, and the only other bound is 8/min PER
// IP — so an attacker rotating IPs mail-bombs our own inbox (and our Mailgun spend and
// sending reputation) without limit. A global hourly ceiling closes that. It must shed
// ONLY the notification: the submission is still persisted, the response is still an
// honest 200, and it names why no email went out instead of returning a bare
// notified:false that reads as a transport failure and pushes a legitimate submitter
// onto the mailto fallback.

describe("POST /api/intake global notify ceiling", () => {
  const realFetch = globalThis.fetch;
  const ENV_KEYS = [
    "MAILGUN_API_KEY",
    "MAILGUN_DOMAIN",
    "MAILGUN_FROM",
    "MAILGUN_NOTIFY",
    "ALERTS_NOTIFY_EMAIL",
    "TRUST_PROXY_HEADERS",
    "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN",
    "KV_REST_API_URL",
    "KV_REST_API_TOKEN",
  ] as const;
  const saved: Record<string, string | undefined> = {};
  let mailgunSends = 0;
  let pushed: string[] = [];

  beforeEach(() => {
    for (const k of ENV_KEYS) saved[k] = process.env[k];
    process.env.MAILGUN_API_KEY = "k";
    process.env.MAILGUN_DOMAIN = "mg.test";
    process.env.MAILGUN_FROM = "Futuros <no-reply@test>";
    process.env.MAILGUN_NOTIFY = "inbox@futuros.xyz";
    process.env.TRUST_PROXY_HEADERS = "1";
    process.env.UPSTASH_REDIS_REST_URL = "https://store.test";
    process.env.UPSTASH_REDIS_REST_TOKEN = "t";
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    mailgunSends = 0;
    pushed = [];
    // One stub over three outbound paths: the rate-limit pipeline (real INCR counts, so
    // the ceiling is exercised on the cross-instance path rather than via the in-memory
    // fallback), the intake list append, and the Mailgun send.
    const counters = new Map<string, number>();
    globalThis.fetch = (async (url: string, init: { body: string }) => {
      const u = String(url);
      if (u.endsWith("/pipeline")) {
        const rows = (JSON.parse(init.body) as [string, string][]).map(([op, key]) => {
          if (op === "INCR") {
            const n = (counters.get(key) ?? 0) + 1;
            counters.set(key, n);
            return { result: n };
          }
          if (op === "PTTL") return { result: 3_600_000 };
          return { result: 1 };
        });
        return { ok: true, status: 200, json: async () => rows };
      }
      if (u.startsWith("https://store.test")) {
        const [op, , value] = JSON.parse(init.body) as [string, string, string];
        if (op === "RPUSH") pushed.push(value);
        return { ok: true, status: 200, json: async () => ({ result: op === "LLEN" ? pushed.length : 1 }) };
      }
      mailgunSends += 1;
      return { ok: true, status: 200 };
    }) as unknown as typeof fetch;
    resetDefaultLimiter();
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k]!;
    }
    resetDefaultLimiter();
  });

  const submit = (ip: string, n: number) =>
    POST(
      new Request("https://futuros.xyz/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-real-ip": ip },
        body: JSON.stringify({
          kind: "intro",
          name: `Sender ${n}`,
          email: `s${n}@example.com`,
          target: "persona-x",
          context: "Suficiente contexto para pasar la validación.",
          lang: "es",
        }),
      }),
    );

  test("past 60 notifies/hour the email is shed but the submission is still stored", async () => {
    for (let i = 0; i < 60; i++) {
      // One fresh IP per request — the exact rotation the 8/min per-IP cap concedes.
      const res = await submit(`10.40.0.${i}`, i);
      expect(res.status).toBe(200);
      const b = (await res.json()) as { ok: boolean; notified: boolean };
      expect(b.ok).toBe(true);
      expect(b.notified).toBe(true);
    }
    expect(mailgunSends).toBe(60);

    const res = await submit("10.41.0.1", 999);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; persisted: boolean; notified: boolean; notify_reason?: string };
    expect(body.ok).toBe(true);
    expect(body.notified).toBe(false);
    expect(body.notify_reason).toBe("notify_rate_limited"); // explicit, not a silent success
    expect(body.persisted).toBe(true); // nothing lost — only the notification is shed
    expect(pushed).toHaveLength(61);
    expect(mailgunSends).toBe(60); // no 61st email
  });
});
