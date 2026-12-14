// Pure ES/EN/PT renderer for the organization invitation email. No I/O, so the
// three locales are unit-tested without Resend. Organization and inviter names
// are user-controlled: escaped in the HTML body, verbatim in subject and text.
// Sent by server/orgs/handlers.ts through A's sendAuthEmail transport.

import { FOOTER_BRAND } from "./email-copy.js";
import { escapeHtml, type EmailBlock, renderBrandedEmail } from "./email-layout.js";
import type { AuthLocale } from "./locale.js";

export { escapeHtml };

export interface InvitationEmailInput {
  orgName: string;
  inviterName: string;
  url: string;
  role: string;
  expiresDays: number;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const ROLE_LABEL: Record<AuthLocale, Record<"owner" | "admin" | "member", string>> = {
  es: { owner: "propietario", admin: "administrador", member: "miembro" },
  en: { owner: "owner", admin: "admin", member: "member" },
  pt: { owner: "proprietário", admin: "administrador", member: "membro" },
};

function roleLabel(lang: AuthLocale, role: string): string {
  const r = role === "owner" || role === "admin" ? role : "member";
  return ROLE_LABEL[lang][r];
}

const COPY: Record<
  AuthLocale,
  {
    subject: (org: string) => string;
    kicker: string;
    heading: (inviter: string, org: string) => string;
    body: (role: string) => string;
    cta: string;
    expires: (days: number) => string;
    ignore: string;
  }
> = {
  es: {
    subject: (org) => `Te invitaron a ${org} en Futuros`,
    kicker: "Organización",
    heading: (inviter, org) => `${inviter} te invita a ${org}`,
    body: (role) => `Entrarás como ${role}.`,
    cta: "Aceptar invitación",
    expires: (days) => `La invitación vence en ${days} días.`,
    ignore: "¿No la esperabas? Ignórala. Nadie entra sin aceptar.",
  },
  en: {
    subject: (org) => `You have been invited to ${org} on Futuros`,
    kicker: "Organization",
    heading: (inviter, org) => `${inviter} invited you to ${org}`,
    body: (role) => `You will join as ${role}.`,
    cta: "Accept invitation",
    expires: (days) => `The invitation expires in ${days} days.`,
    ignore: "Weren't expecting it? Ignore it. Nobody joins without accepting.",
  },
  pt: {
    subject: (org) => `Você foi convidado para ${org} no Futuros`,
    kicker: "Organização",
    heading: (inviter, org) => `${inviter} convidou você para ${org}`,
    body: (role) => `Você entrará como ${role}.`,
    cta: "Aceitar convite",
    expires: (days) => `O convite expira em ${days} dias.`,
    ignore: "Não esperava? Ignore. Ninguém entra sem aceitar.",
  },
};

export function renderInvitationEmail(lang: AuthLocale, input: InvitationEmailInput): RenderedEmail {
  const c = COPY[lang];
  const role = roleLabel(lang, input.role);
  const heading = c.heading(input.inviterName, input.orgName);
  const bodyText = c.body(role);
  const expires = c.expires(input.expiresDays);
  const blocks: EmailBlock[] = [
    { type: "paragraph", text: bodyText },
    { type: "button", href: input.url, label: c.cta },
    { type: "muted", text: expires },
  ];
  const html = renderBrandedEmail({
    lang,
    preheader: heading,
    kicker: c.kicker,
    heading,
    blocks,
    footer: { brand: FOOTER_BRAND[lang], note: c.ignore },
  });
  const text = [
    heading,
    "",
    bodyText,
    "",
    `${c.cta}: ${input.url}`,
    "",
    expires,
    "",
    FOOTER_BRAND[lang],
    c.ignore,
  ].join("\n");
  return { subject: c.subject(input.orgName), html, text };
}
