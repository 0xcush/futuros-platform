#!/usr/bin/env node
/**
 * prerender-landing — per-language, crawler-visible landing shells.
 *
 * THE DEFECT THIS FIXES. Slack, WhatsApp, LinkedIn, X and Googlebot read the
 * pre-JS HTML. The SPA's I18nProvider rewrites document.title, meta[description]
 * and og:* once React mounts, so a *reader* sees their own language — but a crawler
 * never runs JS, so every unfurl of every URL was Spanish, whatever ?lang= said.
 * The hreflang alternates advertised en/pt variants that served byte-identical
 * Spanish HTML: a promise the site did not keep.
 *
 * WHAT IT DOES. After `postbuild` has moved the marketing landing into place
 * (mv dist/index.html dist/spa.html && mv dist/landing.html dist/index.html), it
 * copies dist/index.html to dist/en/index.html and dist/pt/index.html with:
 *   - <html lang> and data-lang preset to that language,
 *   - <title>, meta[description] and every og:* / twitter:* text swapped,
 *   - og:locale = en_US / pt_BR, og:locale:alternate = the other two,
 *   - canonical + og:url pointing at the per-language URL.
 * The hreflang set is identical on all three pages (each page lists every
 * alternate, itself included) so it is authored once, in public/landing.html, and
 * only VERIFIED here — if the two drift, this script fails the build.
 *
 * The landing body is already trilingual (spans gated by CSS on html[data-lang]),
 * so presetting data-lang is all the body needs. Nothing is translated here:
 * the localized title/description come from src/i18n/{en,pt}/common.json
 * ("app.title", "app.description"), the same dictionaries the SPA reads.
 *
 * Usage:
 *   node scripts/prerender-landing.mjs            # writes into ./dist
 *   node scripts/prerender-landing.mjs <distDir>  # for testing against a copy
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST = path.resolve(process.argv[2] || path.join(ROOT, "dist"));
const LANDING = path.join(DIST, "index.html");
const I18N = path.join(ROOT, "src", "i18n");

const SITE = "https://futuros.xyz";

/** Per-language output. `lang` is also the data-lang value the landing CSS gates on. */
const TARGETS = [
  { lang: "en", dir: "en", ogLocale: "en_US" },
  { lang: "pt", dir: "pt", ogLocale: "pt_BR" },
];
const SOURCE = { lang: "es", dir: "", ogLocale: "es_LA" };

/** hreflang set — must match public/landing.html byte for byte (verified below). */
const ALTERNATES = [
  ["es", `${SITE}/`],
  ["en", `${SITE}/en`],
  ["pt", `${SITE}/pt`],
  ["x-default", `${SITE}/`],
];

const fail = (msg) => {
  console.error(`prerender-landing: ${msg}`);
  process.exit(1);
};

/* ------------------------------------------------------------------ i18n ---- */

function readDict(lang) {
  const file = path.join(I18N, lang, "common.json");
  if (!fs.existsSync(file)) fail(`missing ${path.relative(ROOT, file)}`);
  const json = JSON.parse(fs.readFileSync(file, "utf8"));
  const flat = {};
  const walk = (node, prefix) => {
    for (const [k, v] of Object.entries(node)) {
      if (v && typeof v === "object" && !Array.isArray(v)) walk(v, `${prefix}${k}.`);
      else flat[`${prefix}${k}`] = v;
    }
  };
  walk(json, "");
  for (const key of ["app.title", "app.description"]) {
    if (typeof flat[key] !== "string" || !flat[key].trim()) {
      fail(`src/i18n/${lang}/common.json is missing "${key}" — the shells take their <title> and description from it`);
    }
  }
  return { title: flat["app.title"], description: flat["app.description"] };
}

/* ------------------------------------------------------------------ html ---- */

const attr = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const text = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Rewrite the value of one <meta {kind}="{name}" content="..."> tag. Returns null if absent. */
function setMeta(html, kind, name, value) {
  const re = new RegExp(`(<meta\\s+${kind}="${reEscape(name)}"\\s+content=")[^"]*("\\s*/?>)`, "i");
  if (!re.test(html)) return null;
  // Function replacement, not a template: a "$&" in translated prose must stay literal.
  return html.replace(re, (_m, open, close) => open + attr(value) + close);
}

/** Rewrite the href of one <link rel="{rel}"> tag. Returns null if absent. */
function setLinkHref(html, rel, href) {
  const re = new RegExp(`(<link\\s+rel="${reEscape(rel)}"\\s+href=")[^"]*("\\s*/?>)`, "i");
  if (!re.test(html)) return null;
  return html.replace(re, (_m, open, close) => open + attr(href) + close);
}

function build(landing, target, dict) {
  let html = landing;
  const missing = [];
  const need = (next, what) => {
    if (next === null) {
      missing.push(what);
      return html;
    }
    return next;
  };

  /* <html lang="es" data-lang="es" ...> → the target language. The astro cid
     attribute on the same element is what the trilingual CSS keys off, so only
     the two attribute VALUES change. */
  const htmlTag = html.match(/<html\b[^>]*>/i);
  if (!htmlTag) fail("no <html> tag in the landing");
  if (!/\blang="es"/.test(htmlTag[0]) || !/\bdata-lang="es"/.test(htmlTag[0])) {
    fail(`<html> tag is not the Spanish source shell (expected lang="es" data-lang="es"): ${htmlTag[0]}`);
  }
  html = html.replace(
    htmlTag[0],
    htmlTag[0].replace(/\blang="es"/, `lang="${target.lang}"`).replace(/\bdata-lang="es"/, `data-lang="${target.lang}"`),
  );

  /* <title> */
  if (!/<title>[^<]*<\/title>/i.test(html)) fail("no <title> in the landing");
  html = html.replace(/<title>[^<]*<\/title>/i, () => `<title>${text(dict.title)}</title>`);

  /* Description + Open Graph + Twitter text. Only tags that exist are rewritten;
     the four load-bearing ones are required (a silent no-op here would ship a
     Spanish unfurl under an English URL, which is the bug we are fixing). */
  html = need(setMeta(html, "name", "description", dict.description), 'meta[name="description"]');
  html = need(setMeta(html, "property", "og:title", dict.title), "og:title");
  html = need(setMeta(html, "property", "og:description", dict.description), "og:description");
  html = need(setMeta(html, "property", "og:locale", target.ogLocale), "og:locale");
  if (missing.length) {
    fail(`the landing is missing ${missing.join(", ")} — cannot localize the unfurl. Fix public/landing.html.`);
  }
  /* Language-bearing tags the landing does not carry TODAY (twitter:* falls back
     to og:* in every major crawler). Listed so they are localized the moment
     someone adds them, instead of silently shipping Spanish under /en. */
  for (const [kind, name, value] of [
    ["name", "twitter:title", dict.title],
    ["name", "twitter:description", dict.description],
    ["name", "twitter:image:alt", dict.title],
    ["property", "og:image:alt", dict.title],
  ]) {
    const next = setMeta(html, kind, name, value);
    if (next !== null) html = next;
  }

  /* og:locale:alternate — the OTHER two locales, in a stable order: collapse the
     existing run of tags into one replacement, drop the rest. */
  const alt = [SOURCE, ...TARGETS]
    .filter((l) => l.ogLocale !== target.ogLocale)
    .map((l) => `<meta property="og:locale:alternate" content="${l.ogLocale}">`)
    .join("");
  const altRe = /<meta\s+property="og:locale:alternate"\s+content="[^"]*"\s*\/?>/gi;
  if (!(html.match(altRe) || []).length) fail("no og:locale:alternate tags in the landing");
  let first = true;
  html = html.replace(altRe, () => (first ? ((first = false), alt) : ""));

  /* Canonical + og:url for THIS language. */
  const url = `${SITE}/${target.dir}`;
  html = need(setLinkHref(html, "canonical", url), 'link[rel="canonical"]');
  html = need(setMeta(html, "property", "og:url", url), "og:url");
  if (missing.length) {
    fail(
      `the landing is missing ${missing.join(", ")} — add it to public/landing.html so each shell can point at its own URL.`,
    );
  }

  /* hreflang is authored once in public/landing.html and only verified here. */
  const absent = ALTERNATES.filter(
    ([hl, href]) => !html.includes(`<link rel="alternate" hreflang="${hl}" href="${href}">`),
  ).map(([hl]) => hl);
  if (absent.length) {
    fail(
      `public/landing.html is missing hreflang alternates [${absent.join(", ")}] in the exact form ` +
        `<link rel="alternate" hreflang="xx" href="${SITE}/xx"> — the per-language shells and the ` +
        `advertised alternates must stay in sync.`,
    );
  }

  return html;
}

/* ------------------------------------------------------------------ main ---- */

if (!fs.existsSync(LANDING)) {
  fail(
    `${path.relative(ROOT, LANDING)} not found. This runs AFTER the postbuild mv chain ` +
      `(dist/index.html → dist/spa.html, dist/landing.html → dist/index.html).`,
  );
}
const landing = fs.readFileSync(LANDING, "utf8");
if (landing.includes('<div id="root"></div>')) {
  fail("dist/index.html is still the SPA shell — prerender-landing must run after the postbuild mv chain");
}

for (const target of TARGETS) {
  const out = path.join(DIST, target.dir, "index.html");
  // Build (and validate) BEFORE touching the filesystem: a failed run must not
  // leave a half-made dist/en/ behind.
  const shell = build(landing, target, readDict(target.lang));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, shell);
  console.log(`prerender-landing: wrote ${path.relative(ROOT, out)} (${target.lang} / ${target.ogLocale})`);
}
