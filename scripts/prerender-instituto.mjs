#!/usr/bin/env node
/**
 * prerender-instituto — the link-preview shell for /investigacion.
 *
 * Slack, WhatsApp, LinkedIn and X read the pre-JS HTML, and every app route is
 * served the same SPA shell (dist/spa.html), so a shared /investigacion link
 * unfurled as the generic atlas card with no image. This copies the shell to
 * dist/shells/investigacion.html with the Institute's own title, description and
 * share image. middleware.ts rewrites exactly /investigacion(/) to that file
 * (it has to: public/investigacion/index.json would otherwise win), so readers
 * get the same app and crawlers get the right card.
 *
 * The copy is the public invitation line only: no names, no figures, nothing the
 * password gate protects. Runs in `postbuild`, after spa.html exists; fails the
 * build if the shell's meta tags it rewrites are missing.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SITE = "https://futuros.xyz";
export const SHELL_PATH = "shells/investigacion.html";
export const CARD = {
  title: "Futuros Institute · Una invitación",
  description:
    "Desarrollar la agenda de la IA soberana en América Latina. Un programa de investigación por invitación, 2026-2027.",
  url: `${SITE}/investigacion`,
  image: `${SITE}/og/instituto.png`,
  imageAlt: "Futuros Institute: Desarrollar la agenda de la IA soberana en América Latina",
};

const attr = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function setMeta(html, kind, name, value) {
  const re = new RegExp(`(<meta\\s+${kind}="${reEscape(name)}"\\s+content=")[^"]*("\\s*/?>)`, "i");
  if (!re.test(html)) throw new Error(`prerender-instituto: <meta ${kind}="${name}"> not found in spa.html`);
  return html.replace(re, (_m, open, close) => open + attr(value) + close);
}

/** The /investigacion shell: spa.html with the Institute card. Pure; throws if a tag is missing. */
export function instituteShell(spa) {
  let html = spa;
  if (!/<title>[^<]*<\/title>/i.test(html)) throw new Error("prerender-instituto: <title> not found in spa.html");
  html = html.replace(/<title>[^<]*<\/title>/i, () => `<title>${attr(CARD.title)}</title>`);
  html = setMeta(html, "name", "description", CARD.description);
  html = setMeta(html, "property", "og:title", CARD.title);
  html = setMeta(html, "property", "og:description", CARD.description);
  const extra = [
    `<meta name="robots" content="noindex, nofollow" />`,
    `<meta property="og:url" content="${attr(CARD.url)}" />`,
    `<meta property="og:site_name" content="Futuros" />`,
    `<meta property="og:image" content="${attr(CARD.image)}" />`,
    `<meta property="og:image:type" content="image/png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${attr(CARD.imageAlt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${attr(CARD.title)}" />`,
    `<meta name="twitter:description" content="${attr(CARD.description)}" />`,
    `<meta name="twitter:image" content="${attr(CARD.image)}" />`,
    `<meta name="twitter:image:alt" content="${attr(CARD.imageAlt)}" />`,
  ].join("\n    ");
  const anchor = /(<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>)/i;
  if (!anchor.test(html)) throw new Error('prerender-instituto: <meta property="og:type"> not found in spa.html');
  return html.replace(anchor, (m) => `${m}\n    ${extra}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = resolve(dirname(fileURLToPath(import.meta.url)), "../dist");
  const out = resolve(dist, SHELL_PATH);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, instituteShell(readFileSync(resolve(dist, "spa.html"), "utf8")));
  console.log(`prerender-instituto: wrote ${out}`);
}
