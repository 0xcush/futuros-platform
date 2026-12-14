// The "your export is ready" email (ES/EN/PT). Sent through the same email
// sender as the login code (server/auth/email.ts); no second transport.

import { FOOTER_BRAND } from "../auth/email-copy.js";
import { type EmailBlock, renderBrandedEmail } from "../auth/email-layout.js";
import type { AuthLocale } from "../auth/locale.js";
import type { Locale } from "./types.js";

const COPY: Record<
  Locale,
  {
    subject: string;
    kicker: string;
    heading: string;
    intro: string;
    parts: string;
    cta: string;
    expires: string;
    ignore: string;
  }
> = {
  es: {
    subject: "Tu exportación de Futuros está lista",
    kicker: "Cuenta",
    heading: "Tu exportación está lista",
    intro: "Aquí tienes una copia de tus datos. Para descargarla, inicia sesión en Futuros.",
    parts: "Tu historial es grande, así que va en varias partes. Descárgalas con la sesión iniciada:",
    cta: "Descargar",
    expires: "El enlace vence el {date}. Después, pide otra desde tu cuenta.",
    ignore: "¿No la pediste? Ignora este correo. El enlace solo funciona con tu sesión.",
  },
  en: {
    subject: "Your Futuros export is ready",
    kicker: "Account",
    heading: "Your export is ready",
    intro: "Here is a copy of your data. Sign in to Futuros to download it.",
    parts: "Your history is large, so it comes in several parts. Download them while signed in:",
    cta: "Download",
    expires: "The link expires on {date}. After that, request a new one from your account.",
    ignore: "Didn't ask for this? Ignore this email. The link only works with your session.",
  },
  pt: {
    subject: "Sua exportação do Futuros está pronta",
    kicker: "Conta",
    heading: "Sua exportação está pronta",
    intro: "Aqui está uma cópia dos seus dados. Entre no Futuros para baixá-la.",
    parts: "Seu histórico é grande, então vem em várias partes. Baixe-as com a sessão iniciada:",
    cta: "Baixar",
    expires: "O link expira em {date}. Depois, peça outra pela sua conta.",
    ignore: "Não pediu isto? Ignore este e-mail. O link só funciona com a sua sessão.",
  },
};

export function exportReadyEmail(locale: Locale, opts: { links: string[]; expiresAt: string }): { subject: string; html: string; text: string } {
  const lang: AuthLocale = locale === "en" || locale === "pt" ? locale : "es";
  const c = COPY[lang];
  const date = opts.expiresAt.slice(0, 16).replace("T", " ") + " UTC";
  const multi = opts.links.length > 1;
  const lead = multi ? c.parts : c.intro;
  const expires = c.expires.replace("{date}", date);
  const blocks: EmailBlock[] = [{ type: "paragraph", text: lead }];
  if (multi) {
    blocks.push({
      type: "links",
      items: opts.links.map((href, i) => ({ href, label: `${c.cta} ${i + 1}` })),
    });
  } else if (opts.links[0]) {
    blocks.push({ type: "button", href: opts.links[0], label: c.cta });
  }
  blocks.push({ type: "muted", text: expires });
  const html = renderBrandedEmail({
    lang,
    preheader: c.heading,
    kicker: c.kicker,
    heading: c.heading,
    blocks,
    footer: { brand: FOOTER_BRAND[lang], note: c.ignore },
  });
  const text = [lead, ...opts.links, "", expires, "", FOOTER_BRAND[lang], c.ignore].join("\n");
  return { subject: c.subject, html, text };
}
