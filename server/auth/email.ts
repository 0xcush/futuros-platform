// The one login email (code + magic link) and its transports (AgentMail, or
// Resend as the alternative); createAuthEmailSender is the only place that
// picks between them.
// sendAuthEmail NEVER throws: Better Auth calls sendVerificationOTP inside the
// send-OTP endpoint, and a thrown error there would (a) 500 a request whose
// response must be identical for every address, and (b) turn Resend's sandbox
// "only your own address" 403 into an oracle. Failures are logged as
// `[auth] email_failed` without the address and audited by the caller.
import { Resend } from "resend";
import { EMAIL_COPY } from "./email-copy.js";
import { type EmailBlock, renderBrandedEmail } from "./email-layout.js";
import { agentMailEnv, resendEnv, type Env } from "./env.js";
import type { AuthLocale } from "./locale.js";

export interface AuthEmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export type SendResult = { ok: true; id: string | null } | { ok: false; error: string };

/** The slice of the Resend SDK we use, so tests inject a fake. */
export interface ResendLike {
  emails: {
    send(params: { from: string; to: string[]; subject: string; html: string; text: string }): Promise<{
      data: { id: string } | null;
      error: { message: string; name?: string } | null;
    }>;
  };
}

export type AuthEmailSender = (msg: AuthEmailMessage) => Promise<SendResult>;

export const OTP_MINUTES = 5;

function fill(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => (params[k] !== undefined ? String(params[k]) : `{${k}}`));
}

export function renderOtpEmail(input: {
  otp: string;
  magicUrl: string | null;
  locale: AuthLocale;
  minutes?: number;
}): { subject: string; html: string; text: string } {
  const c = EMAIL_COPY[input.locale];
  const minutes = input.minutes ?? OTP_MINUTES;
  const subject = fill(c.subject, { otp: input.otp });
  const preheader = fill(c.preheader, { minutes });
  const expiry = fill(c.expiry, { minutes });
  const blocks: EmailBlock[] = [
    { type: "paragraph", text: c.code_intro },
    { type: "code", text: input.otp },
  ];
  if (input.magicUrl) {
    blocks.push({ type: "paragraph", text: c.link_intro });
    blocks.push({ type: "button", href: input.magicUrl, label: c.link_cta });
  }
  blocks.push({ type: "muted", text: expiry });
  blocks.push({ type: "muted", text: c.ignore });
  const html = renderBrandedEmail({
    lang: input.locale,
    preheader,
    kicker: c.kicker,
    heading: c.heading,
    blocks,
    footer: { brand: c.footer_brand, note: c.footer },
  });
  const text = [
    c.heading,
    "",
    c.code_intro,
    input.otp,
    "",
    ...(input.magicUrl ? [c.link_intro, input.magicUrl, ""] : []),
    expiry,
    c.ignore,
    "",
    c.footer_brand,
    c.footer,
  ].join("\n");
  return { subject, html, text };
}

export async function sendAuthEmail(client: ResendLike, from: string, msg: AuthEmailMessage): Promise<SendResult> {
  try {
    const res = await client.emails.send({ from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text });
    if (res.error) {
      const error = `${res.error.name ?? "error"}: ${res.error.message}`;
      console.error("[auth] email_failed", error);
      return { ok: false, error };
    }
    return { ok: true, id: res.data?.id ?? null };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error("[auth] email_failed", error);
    return { ok: false, error };
  }
}

/** Resend transport bound to the env. Builds the client lazily (the SDK throws
 *  on a missing key at construction) and once per process. */
export function createResendTransport(
  env: Env = process.env,
  makeClient: (apiKey: string) => ResendLike = (k) => new Resend(k) as unknown as ResendLike,
): AuthEmailSender {
  let client: ResendLike | null = null;
  return async (msg) => {
    const cfg = resendEnv(env);
    if (!cfg) {
      console.error("[auth] email_failed", "not_configured (RESEND_API_KEY unset)");
      return { ok: false, error: "not_configured" };
    }
    if (!client) client = makeClient(cfg.apiKey);
    return sendAuthEmail(client, cfg.from, msg);
  };
}

export const AGENTMAIL_API_BASE = "https://api.agentmail.to/v0";
export const AGENTMAIL_TIMEOUT_MS = 8_000;

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** AgentMail transport: POST /v0/inboxes/{inbox}/messages/send. The inbox id is
 *  the sender address. Never throws; the address is never logged. */
export function createAgentMailSender(
  env: Env = process.env,
  fetchImpl: FetchLike = (url, init) => fetch(url, init),
  timeoutMs: number = AGENTMAIL_TIMEOUT_MS,
): AuthEmailSender {
  return async (msg) => {
    const cfg = agentMailEnv(env);
    if (!cfg) {
      console.error("[auth] email_failed", "not_configured (AGENTMAIL_API_KEY unset)");
      return { ok: false, error: "not_configured" };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(`${AGENTMAIL_API_BASE}/inboxes/${encodeURIComponent(cfg.inbox)}/messages/send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ to: [msg.to], subject: msg.subject, text: msg.text, html: msg.html }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const error = `agentmail_http_${res.status}`;
        console.error("[auth] email_failed", error);
        return { ok: false, error };
      }
      let id: string | null = null;
      try {
        const body = (await res.json()) as { message_id?: unknown };
        id = typeof body.message_id === "string" ? body.message_id : null;
      } catch {
        id = null;
      }
      return { ok: true, id };
    } catch (e) {
      const error = controller.signal.aborted ? "agentmail_timeout" : e instanceof Error ? e.message : String(e);
      console.error("[auth] email_failed", error);
      return { ok: false, error };
    } finally {
      clearTimeout(timer);
    }
  };
}

export interface AuthEmailTransports {
  fetchImpl?: FetchLike;
  makeResendClient?: (apiKey: string) => ResendLike;
}

/** THE provider selector; every caller uses this and none names a provider.
 *  AgentMail when AGENTMAIL_API_KEY is set, else Resend when RESEND_API_KEY is
 *  set, else fail closed with `not_configured`. Env is read per send. */
export function createAuthEmailSender(env: Env = process.env, t: AuthEmailTransports = {}): AuthEmailSender {
  const agentmail = createAgentMailSender(env, t.fetchImpl);
  const resend = createResendTransport(env, t.makeResendClient);
  return (msg) => {
    if (agentMailEnv(env)) return agentmail(msg);
    if (resendEnv(env)) return resend(msg);
    console.error("[auth] email_failed", "not_configured (AGENTMAIL_API_KEY and RESEND_API_KEY unset)");
    return Promise.resolve({ ok: false, error: "not_configured" });
  };
}

/** @deprecated Provider-neutral alias kept for server/orgs/real-deps.ts, which
 *  still imports this name; it now selects the provider like everyone else. */
export function createResendSender(env: Env = process.env): AuthEmailSender {
  return createAuthEmailSender(env);
}
