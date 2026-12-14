// The /prensa link-preview shell, against the real index.html. Run: bun test server/prensa
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PRENSA_CARD, prensaShell } from "./shell.js";

const SPA = readFileSync(join(import.meta.dir, "../../index.html"), "utf8");

test("neutral card, noindex, no outlet name, no brief text", () => {
  const html = prensaShell(SPA);
  expect(html).toContain(`<title>${PRENSA_CARD.title}</title>`);
  expect(html).toContain(`<meta property="og:title" content="${PRENSA_CARD.title}" />`);
  expect(html).toContain(`<meta name="robots" content="noindex, nofollow" />`);
  expect(html).not.toContain(`<link rel="alternate"`);
  expect(html.toLowerCase()).not.toContain("gamavisi");
  expect(html).not.toContain("ecuación de capacidad");
  // The app itself is untouched: same scripts as the shell it was made from.
  expect(html.match(/<script/g)?.length).toBe(SPA.match(/<script/g)?.length);
});

test("throws when the shell lost a tag it rewrites", () => {
  expect(() => prensaShell(SPA.replace(/<meta property="og:type"[^>]*>/, ""))).toThrow();
  expect(() => prensaShell("<html></html>")).toThrow();
});
