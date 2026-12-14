// Best-effort heads-up to the team for a new /investigacion research intake.
// Sent to INVESTIGACION_NOTIFY_EMAIL through the account email transport
// (createAuthEmailSender: AgentMail or Resend) first, Mailgun second. One
// shared 4 s budget across both; never throws.
//
// HEADS-UP ONLY. The mail is sent after the row is stored, and it carries
// exactly: submission id, timestamp, name, country and the titles of the top-3
// ranked themes, plus a pointer to the database. Contact details and every
// other intake answer stay out of third-party mail transports by design: the
// input type below has no field for them, so they cannot leak in by accident.
// The full answers are read from the database (admin CSV export).

import type { AuthEmailSender } from "../auth/email.js";
import { renderBrandedEmail, type EmailBlock } from "../auth/email-layout.js";
import { mailgunConfigured, readMailgunEnv, sendMailgun } from "../alerts/subscribe.js";
import { line } from "./validate.js";

export const NOTIFY_BUDGET_MS = 4_000;
export const FULL_ANSWERS_LINE = "Respuestas completas en la base de datos (export CSV con la clave de administración).";

export type NotifyFetch = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }>;

export interface NotifyDeps {
  sender: AuthEmailSender;
  fetchImpl: NotifyFetch;
  env: Record<string, string | undefined>;
  budgetMs?: number;
}

/** Everything the heads-up may contain. Nothing else. */
export interface NotifyInput {
  to: string;
  submissionId: string;
  submittedAt: string;
  name: string;
  /** ISO code, or "other" with countryOther. */
  country: string;
  countryOther: string | null;
  /** Titles of the ranked themes (1ª, 2ª, 3ª), at most three. */
  topThemes: string[];
}

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function countryText(input: Pick<NotifyInput, "country" | "countryOther">): string {
  return input.country === "other" ? input.countryOther ?? "other" : input.country;
}

export function notifySubject(input: Pick<NotifyInput, "name" | "country" | "countryOther">): string {
  const name = clip(line(input.name), 80);
  const country = clip(line(countryText(input)), 40);
  return `[Instituto] Nueva postulación: ${name} (${country})`;
}

function rows(input: NotifyInput): Array<[string, string]> {
  const themes = input.topThemes.slice(0, 3).map((t, i) => `${i + 1}. ${line(t)}`);
  return [
    ["Envío", input.submissionId],
    ["Recibida", input.submittedAt],
    ["Nombre", line(input.name)],
    ["País", line(countryText(input))],
    ["Temas (ranking)", themes.join(" · ") || "(sin ranking)"],
  ];
}

export function renderNotify(input: NotifyInput): { subject: string; text: string; html: string } {
  const subject = notifySubject(input);
  const table = rows(input);
  const text = [
    "Nueva postulación al Futuros Institute vía futuros.xyz/investigacion.",
    "",
    ...table.map(([k, v]) => `${k}: ${v}`),
    "",
    FULL_ANSWERS_LINE,
  ].join("\n");
  const blocks: EmailBlock[] = table.map(([k, v]) => ({ type: "paragraph", text: `${k}: ${v}` }));
  blocks.push({ type: "muted", text: FULL_ANSWERS_LINE });
  const html = renderBrandedEmail({
    lang: "es",
    preheader: subject,
    kicker: "FUTUROS INSTITUTE",
    heading: "Nueva postulación",
    blocks,
    footer: { brand: "FUTUROS", note: "Aviso interno del equipo. No reenviar." },
  });
  return { subject, text, html };
}

function timeout(ms: number): { signal: AbortSignal; done: Promise<false>; cancel: () => void } {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const done = new Promise<false>((resolve) => {
    timer = setTimeout(() => {
      ctrl.abort();
      resolve(false);
    }, ms);
  });
  return { signal: ctrl.signal, done, cancel: () => clearTimeout(timer) };
}

/** True when one transport accepted the mail within the budget. */
export async function notifyIntake(input: NotifyInput, deps: NotifyDeps): Promise<boolean> {
  const msg = renderNotify(input);
  const budget = timeout(deps.budgetMs ?? NOTIFY_BUDGET_MS);
  try {
    const viaAuth = await Promise.race([
      deps.sender({ to: input.to, subject: msg.subject, text: msg.text, html: msg.html })
        .then((r) => r.ok)
        .catch(() => false),
      budget.done,
    ]);
    if (viaAuth) return true;
    if (budget.signal.aborted) return false;
    const mg = readMailgunEnv(deps.env);
    if (!mailgunConfigured(mg)) return false;
    const res = await Promise.race([
      sendMailgun(mg, { to: input.to, subject: msg.subject, text: msg.text }, async (url, init) => {
        const r = await deps.fetchImpl(url, { ...init, signal: budget.signal });
        return { ok: r.ok, status: r.status };
      })
        .then((r) => r.ok)
        .catch(() => false),
      budget.done,
    ]);
    return res;
  } catch {
    return false;
  } finally {
    budget.cancel();
  }
}
