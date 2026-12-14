// ES/EN/PT copy for the one login email (code + magic link). Spanish is the
// source; email-copy.test.ts enforces key parity and placeholder parity the
// same way scripts/check-i18n.mjs does for src/i18n. Placeholders: {otp},
// {minutes}. No em dashes (de-AI copy sweep).
import type { AuthLocale } from "./locale.js";

export interface EmailCopy {
  subject: string;
  preheader: string;
  kicker: string;
  heading: string;
  code_intro: string;
  link_intro: string;
  link_cta: string;
  expiry: string;
  ignore: string;
  footer_brand: string;
  footer: string;
}

/** Shared brand line for login, export, and invitation footers. */
export const FOOTER_BRAND: Record<AuthLocale, string> = {
  es: "Futuros · Atlas regional de América Latina",
  en: "Futuros · Regional atlas of Latin America",
  pt: "Futuros · Atlas regional da América Latina",
};

export const EMAIL_COPY: Record<AuthLocale, EmailCopy> = {
  es: {
    subject: "{otp} es tu código de Futuros",
    preheader: "Código de un solo uso. Caduca en {minutes} minutos.",
    kicker: "Acceso",
    heading: "Entrar a Futuros",
    code_intro: "Tu código",
    link_intro: "O entra con un clic:",
    link_cta: "Entrar a Futuros",
    expiry: "Caduca en {minutes} minutos y sirve una sola vez.",
    ignore: "¿No fuiste tú? Ignora este correo. Sin el código, nadie entra a tu cuenta.",
    footer_brand: FOOTER_BRAND.es,
    footer: "Recibes este correo porque alguien pidió entrar a futuros.xyz con esta dirección.",
  },
  en: {
    subject: "{otp} is your Futuros code",
    preheader: "One-time code. Expires in {minutes} minutes.",
    kicker: "Sign in",
    heading: "Sign in to Futuros",
    code_intro: "Your code",
    link_intro: "Or sign in with one click:",
    link_cta: "Sign in to Futuros",
    expiry: "Expires in {minutes} minutes and works once.",
    ignore: "Wasn't you? Ignore this email. Without the code, nobody gets into your account.",
    footer_brand: FOOTER_BRAND.en,
    footer: "You got this email because someone asked to sign in to futuros.xyz with this address.",
  },
  pt: {
    subject: "{otp} é o seu código do Futuros",
    preheader: "Código de uso único. Expira em {minutes} minutos.",
    kicker: "Acesso",
    heading: "Entrar no Futuros",
    code_intro: "Seu código",
    link_intro: "Ou entre com um clique:",
    link_cta: "Entrar no Futuros",
    expiry: "Expira em {minutes} minutos e vale uma única vez.",
    ignore: "Não foi você? Ignore este e-mail. Sem o código, ninguém entra na sua conta.",
    footer_brand: FOOTER_BRAND.pt,
    footer: "Você recebeu este e-mail porque alguém pediu para entrar em futuros.xyz com este endereço.",
  },
};
