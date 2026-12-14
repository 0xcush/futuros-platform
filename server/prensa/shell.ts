// The link-preview shell for /prensa/$slug. Every app route is served the same
// SPA shell, whose card is the generic atlas one; a forwarded brief link should
// instead unfurl as a neutral "Futuros · Documento confidencial" with no outlet
// name, and carry a robots noindex before any JS runs. The vite build writes
// dist/shells/prensa.html from the built shell (vite.config.ts) and vercel.json
// rewrites /prensa/:slug to it. Nothing here names a slug or quotes a brief.

export const PRENSA_SHELL_PATH = "shells/prensa.html";
export const PRENSA_CARD = {
  title: "Futuros · Documento confidencial",
  description: "Documento confidencial de Futuros. El acceso requiere contraseña.",
} as const;

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function setMeta(html: string, kind: "name" | "property", name: string, value: string): string {
  const re = new RegExp(`(<meta\\s+${kind}="${reEscape(name)}"\\s+content=")[^"]*("\\s*/?>)`, "i");
  if (!re.test(html)) throw new Error(`prensa shell: <meta ${kind}="${name}"> not found in the SPA shell`);
  return html.replace(re, (_m, open: string, close: string) => open + attr(value) + close);
}

/** The /prensa shell: the SPA shell with the neutral card and noindex. Pure; throws if a tag is missing. */
export function prensaShell(spa: string): string {
  let html = spa;
  if (!/<title>[^<]*<\/title>/i.test(html)) throw new Error("prensa shell: <title> not found in the SPA shell");
  html = html.replace(/<title>[^<]*<\/title>/i, () => `<title>${attr(PRENSA_CARD.title)}</title>`);
  html = setMeta(html, "name", "description", PRENSA_CARD.description);
  html = setMeta(html, "property", "og:title", PRENSA_CARD.title);
  html = setMeta(html, "property", "og:description", PRENSA_CARD.description);
  // The atlas shell's hreflang alternates describe the landing, not this page.
  html = html.replace(/\s*<link rel="alternate" hreflang="[^"]*" href="[^"]*" \/>/g, "");
  const extra = [
    `<meta name="robots" content="noindex, nofollow" />`,
    `<meta property="og:site_name" content="Futuros" />`,
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:title" content="${attr(PRENSA_CARD.title)}" />`,
    `<meta name="twitter:description" content="${attr(PRENSA_CARD.description)}" />`,
  ].join("\n    ");
  const anchor = /(<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>)/i;
  if (!anchor.test(html)) throw new Error('prensa shell: <meta property="og:type"> not found in the SPA shell');
  return html.replace(anchor, (m) => `${m}\n    ${extra}`);
}
