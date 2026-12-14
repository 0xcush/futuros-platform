// Shared branded HTML shell for account emails (login OTP, data export,
// org invitation). Table layout, all styles inline, square corners, site
// wordmark as live text. Clients that ignore the Google Fonts <link> fall
// back to the Inter / JetBrains Mono stacks.

import type { AuthLocale } from "./locale.js";

export const EMAIL_ACCENT = "#11457e";
export const EMAIL_INK = "#12151a";
export const EMAIL_MUTED = "#6d7380";
export const EMAIL_HAIRLINE = "#e3e6ea";
export const EMAIL_PAPER = "#ffffff";

const FONT_SANS = "'Inter',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
const FONT_MONO = "'JetBrains Mono','IBM Plex Mono',ui-monospace,Menlo,Consolas,monospace";
const FONTS_HREF =
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=JetBrains+Mono:wght@400;500&display=swap";

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type EmailBlock =
  | { type: "paragraph"; text: string }
  | { type: "muted"; text: string }
  | { type: "code"; text: string }
  | { type: "button"; href: string; label: string }
  | { type: "links"; items: Array<{ href: string; label: string }> };

export interface BrandedEmailFooter {
  /** Mono 10px uppercase line under the rule. */
  brand: string;
  /** Normal 12px muted line under the brand. */
  note: string;
}

export interface BrandedEmailInput {
  lang: AuthLocale;
  preheader: string;
  kicker: string;
  heading: string;
  blocks: EmailBlock[];
  footer: BrandedEmailFooter;
}

function renderButton(href: string, label: string): string {
  const safeHref = escapeHtml(href);
  const safeLabel = escapeHtml(label);
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 24px 0;border-collapse:collapse;">
<tr>
<td style="background:${EMAIL_ACCENT};border:1px solid ${EMAIL_ACCENT};mso-padding-alt:14px 24px;">
<a href="${safeHref}" style="display:inline-block;padding:14px 24px;background:${EMAIL_ACCENT};color:#ffffff;text-decoration:none;font-family:${FONT_MONO};font-size:12px;font-weight:500;letter-spacing:0.18em;text-transform:uppercase;line-height:16px;min-height:44px;box-sizing:border-box;">${safeLabel}</a>
</td>
</tr>
</table>`;
}

function renderBlock(block: EmailBlock): string {
  switch (block.type) {
    case "paragraph":
      return `<p style="margin:0 0 16px 0;font-family:${FONT_SANS};font-size:15px;line-height:1.55;color:${EMAIL_INK};">${escapeHtml(block.text)}</p>`;
    case "muted":
      return `<p style="margin:0 0 16px 0;font-family:${FONT_SANS};font-size:13px;line-height:1.55;color:${EMAIL_MUTED};">${escapeHtml(block.text)}</p>`;
    case "code":
      return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="margin:0 0 24px 0;border-collapse:collapse;">
<tr>
<td style="border:1px solid ${EMAIL_HAIRLINE};padding:20px 16px;text-align:center;font-family:${FONT_MONO};font-size:32px;letter-spacing:0.3em;font-weight:500;color:${EMAIL_ACCENT};line-height:1.2;">${escapeHtml(block.text)}</td>
</tr>
</table>`;
    case "button":
      return renderButton(block.href, block.label);
    case "links": {
      const items = block.items
        .map(
          (item) =>
            `<li style="margin:0 0 8px 0;font-family:${FONT_SANS};font-size:15px;line-height:1.55;color:${EMAIL_INK};"><a href="${escapeHtml(item.href)}" style="color:${EMAIL_ACCENT};text-decoration:underline;">${escapeHtml(item.label)}</a></li>`,
        )
        .join("");
      return `<ul style="margin:0 0 24px 0;padding:0 0 0 20px;">${items}</ul>`;
    }
  }
}

/** One branded HTML document for account emails. */
export function renderBrandedEmail(input: BrandedEmailInput): string {
  const lang = escapeHtml(input.lang);
  const preheader = escapeHtml(input.preheader);
  const kicker = escapeHtml(input.kicker);
  const heading = escapeHtml(input.heading);
  const brand = escapeHtml(input.footer.brand);
  const note = escapeHtml(input.footer.note);
  const body = input.blocks.map(renderBlock).join("\n");

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${heading}</title>
<link rel="stylesheet" href="${FONTS_HREF}">
<style>
:root { color-scheme: light; }
@media only screen and (max-width: 480px) {
  .email-pad { padding: 20px !important; }
}
</style>
</head>
<body style="margin:0;padding:0;background:${EMAIL_PAPER};color:${EMAIL_INK};">
<span style="display:none !important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;max-height:0;max-width:0;">${preheader}</span>
<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="border-collapse:collapse;background:${EMAIL_PAPER};">
<tr>
<td align="center" style="padding:0;">
<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="border-collapse:collapse;max-width:560px;width:100%;background:${EMAIL_PAPER};border:1px solid ${EMAIL_HAIRLINE};">
<tr>
<td class="email-pad" style="padding:32px;">
<p style="margin:0 0 16px 0;font-family:${FONT_MONO};font-size:13px;font-weight:500;letter-spacing:0.22em;text-transform:uppercase;color:${EMAIL_ACCENT};line-height:1.2;">FUTUROS</p>
<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="border-collapse:collapse;margin:0 0 24px 0;">
<tr><td style="border-top:1px solid ${EMAIL_HAIRLINE};font-size:0;line-height:0;height:1px;">&nbsp;</td></tr>
</table>
<p style="margin:0 0 8px 0;font-family:${FONT_MONO};font-size:11px;font-weight:500;letter-spacing:0.18em;text-transform:uppercase;color:${EMAIL_MUTED};line-height:1.3;">${kicker}</p>
<h1 style="margin:0 0 20px 0;font-family:${FONT_SANS};font-size:22px;font-weight:600;line-height:1.3;color:${EMAIL_INK};">${heading}</h1>
${body}
<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="border-collapse:collapse;margin:8px 0 16px 0;">
<tr><td style="border-top:1px solid ${EMAIL_HAIRLINE};font-size:0;line-height:0;height:1px;">&nbsp;</td></tr>
</table>
<p style="margin:0 0 8px 0;font-family:${FONT_MONO};font-size:10px;font-weight:500;letter-spacing:0.18em;text-transform:uppercase;color:${EMAIL_MUTED};line-height:1.4;">${brand}</p>
<p style="margin:0;font-family:${FONT_SANS};font-size:12px;line-height:1.5;color:${EMAIL_MUTED};">${note}</p>
</td>
</tr>
</table>
</td>
</tr>
</table>
</body>
</html>`;
}
