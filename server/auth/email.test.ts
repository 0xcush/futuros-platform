import { describe, expect, test } from "bun:test";
import {
  createAgentMailSender,
  createAuthEmailSender,
  createResendTransport,
  renderOtpEmail,
  sendAuthEmail,
  type ResendLike,
} from "./email.js";

const OTP = "483921";
const URL = "https://futuros.xyz/api/auth/magic-link/verify?token=abc&callbackURL=%2Flogin";

describe("renderOtpEmail", () => {
  test("ES by default: code and link in subject/html/text, no em dash", () => {
    const m = renderOtpEmail({ otp: OTP, magicUrl: URL, locale: "es" });
    expect(m.subject).toBe(`${OTP} es tu código de Futuros`);
    expect(m.html).toContain(OTP);
    expect(m.html).toContain(">FUTUROS<");
    expect(m.html).toContain("Acceso");
    expect(m.html).toContain("Entrar a Futuros");
    expect(m.html).toContain(`href="${URL.replace(/&/g, "&amp;")}"`);
    expect(m.text).toContain(OTP);
    expect(m.text).toContain(URL);
    expect(m.text).toContain("5 minutos");
    expect(m.html + m.text + m.subject).not.toContain("—");
  });
  test("PT and EN switch copy", () => {
    const pt = renderOtpEmail({ otp: OTP, magicUrl: URL, locale: "pt" });
    expect(pt.subject).toBe(`${OTP} é o seu código do Futuros`);
    expect(pt.html).toContain("Acesso");
    expect(pt.html).toContain("Entrar no Futuros");
    const en = renderOtpEmail({ otp: OTP, magicUrl: URL, locale: "en" });
    expect(en.subject).toBe(`${OTP} is your Futuros code`);
    expect(en.html).toContain("Sign in");
    expect(en.html).toContain("Sign in to Futuros");
  });
  test("no magic link: the link intro and button are absent", () => {
    const m = renderOtpEmail({ otp: OTP, magicUrl: null, locale: "es" });
    expect(m.html).not.toContain("O entra con un clic");
    expect(m.text).not.toContain("http");
  });
  test("html-escapes the otp and url", () => {
    const m = renderOtpEmail({ otp: "<b>", magicUrl: "https://x/?a=1&b=<2>", locale: "es" });
    expect(m.html).not.toContain("<b>");
    expect(m.html).toContain("&lt;b&gt;");
    expect(m.html).toContain("a=1&amp;b=&lt;2&gt;");
  });
});

function fakeResend(outcome: { data: { id: string } | null; error: { message: string; name?: string } | null } | Error) {
  const calls: Array<{ from: string; to: string[]; subject: string; html: string; text: string }> = [];
  const client: ResendLike = {
    emails: {
      async send(params) {
        calls.push(params);
        if (outcome instanceof Error) throw outcome;
        return outcome;
      },
    },
  };
  return { client, calls };
}

describe("sendAuthEmail", () => {
  const msg = { to: "ana@example.org", subject: "s", html: "<p>h</p>", text: "t" };

  test("ok on success, passes from/to through", async () => {
    const { client, calls } = fakeResend({ data: { id: "em_1" }, error: null });
    const r = await sendAuthEmail(client, "Futuros <acceso@futuros.xyz>", msg);
    expect(r).toEqual({ ok: true, id: "em_1" });
    expect(calls[0]!.from).toBe("Futuros <acceso@futuros.xyz>");
    expect(calls[0]!.to).toEqual(["ana@example.org"]);
  });

  test("returns ok:false on provider error (sandbox 403), never throws", async () => {
    const { client } = fakeResend({
      data: null,
      error: { name: "validation_error", message: "You can only send testing emails to your own email address" },
    });
    const r = await sendAuthEmail(client, "f", msg);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("validation_error");
  });

  test("returns ok:false when the client throws", async () => {
    const { client } = fakeResend(new Error("fetch failed"));
    const r = await sendAuthEmail(client, "f", msg);
    expect(r).toEqual({ ok: false, error: "fetch failed" });
  });
});

describe("createResendTransport", () => {
  test("unconfigured env: ok:false not_configured, no client built", async () => {
    let built = 0;
    const send = createResendTransport({}, () => {
      built++;
      return fakeResend({ data: { id: "x" }, error: null }).client;
    });
    const r = await send({ to: "a@b.c", subject: "s", html: "h", text: "t" });
    expect(r).toEqual({ ok: false, error: "not_configured" });
    expect(built).toBe(0);
  });
  test("configured env: builds the client once with the key and uses AUTH_EMAIL_FROM", async () => {
    const keys: string[] = [];
    const fake = fakeResend({ data: { id: "em_9" }, error: null });
    const send = createResendTransport({ RESEND_API_KEY: "re_123", AUTH_EMAIL_FROM: "A <a@futuros.xyz>" }, (k) => {
      keys.push(k);
      return fake.client;
    });
    await send({ to: "a@b.c", subject: "s", html: "h", text: "t" });
    await send({ to: "a@b.c", subject: "s", html: "h", text: "t" });
    expect(keys).toEqual(["re_123"]);
    expect(fake.calls[0]!.from).toBe("A <a@futuros.xyz>");
  });
});

const MSG = { to: "ana@example.org", subject: "Tu código", html: "<p>h</p>", text: "t" };

function fakeFetch(res: Response | Error) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (res instanceof Error) throw res;
    return res;
  };
  return { impl, calls };
}

describe("createAgentMailSender", () => {
  const env = { AGENTMAIL_API_KEY: "am_secret" };

  test("posts to the encoded inbox with bearer auth and the message body", async () => {
    const f = fakeFetch(new Response(JSON.stringify({ message_id: "m1", thread_id: "t1" }), { status: 200 }));
    const r = await createAgentMailSender(env, f.impl)(MSG);
    expect(r).toEqual({ ok: true, id: "m1" });
    expect(f.calls).toHaveLength(1);
    const { url, init } = f.calls[0]!;
    expect(url).toBe("https://api.agentmail.to/v0/inboxes/acceso%40futuros.xyz/messages/send");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ Authorization: "Bearer am_secret", "Content-Type": "application/json" });
    expect(JSON.parse(String(init.body))).toEqual({ to: ["ana@example.org"], subject: "Tu código", text: "t", html: "<p>h</p>" });
  });

  test("AUTH_EMAIL_INBOX overrides the default inbox", async () => {
    const f = fakeFetch(new Response("{}", { status: 200 }));
    await createAgentMailSender({ ...env, AUTH_EMAIL_INBOX: "otro@futuros.xyz" }, f.impl)(MSG);
    expect(f.calls[0]!.url).toContain("/inboxes/otro%40futuros.xyz/");
  });

  test("non-2xx is an error result without the body or the address", async () => {
    const f = fakeFetch(new Response("recipient ana@example.org rejected", { status: 403 }));
    const r = await createAgentMailSender(env, f.impl)(MSG);
    expect(r).toEqual({ ok: false, error: "agentmail_http_403" });
  });

  test("network failure is an error result, never a throw", async () => {
    const f = fakeFetch(new Error("fetch failed"));
    expect(await createAgentMailSender(env, f.impl)(MSG)).toEqual({ ok: false, error: "fetch failed" });
  });

  test("a hung request times out into an error result", async () => {
    const hang = (_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    const r = await createAgentMailSender(env, hang, 20)(MSG);
    expect(r).toEqual({ ok: false, error: "agentmail_timeout" });
  });

  test("unconfigured: not_configured and no request", async () => {
    const f = fakeFetch(new Response("{}", { status: 200 }));
    expect(await createAgentMailSender({}, f.impl)(MSG)).toEqual({ ok: false, error: "not_configured" });
    expect(f.calls).toHaveLength(0);
  });
});

describe("createAuthEmailSender (provider selector)", () => {
  function setup(env: Record<string, string>) {
    const f = fakeFetch(new Response(JSON.stringify({ message_id: "am_1" }), { status: 200 }));
    const resend = fakeResend({ data: { id: "re_1" }, error: null });
    const send = createAuthEmailSender(env, { fetchImpl: f.impl, makeResendClient: () => resend.client });
    return { send, f, resend };
  }

  test("AgentMail wins when both keys are set", async () => {
    const { send, f, resend } = setup({ AGENTMAIL_API_KEY: "am", RESEND_API_KEY: "re" });
    expect(await send(MSG)).toEqual({ ok: true, id: "am_1" });
    expect(f.calls).toHaveLength(1);
    expect(resend.calls).toHaveLength(0);
  });

  test("Resend when only its key is set", async () => {
    const { send, f, resend } = setup({ RESEND_API_KEY: "re" });
    expect(await send(MSG)).toEqual({ ok: true, id: "re_1" });
    expect(f.calls).toHaveLength(0);
    expect(resend.calls).toHaveLength(1);
  });

  test("neither key: fail closed with not_configured", async () => {
    const { send, f, resend } = setup({});
    expect(await send(MSG)).toEqual({ ok: false, error: "not_configured" });
    expect(f.calls).toHaveLength(0);
    expect(resend.calls).toHaveLength(0);
  });
});
