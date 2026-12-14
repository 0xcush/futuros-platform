import { test, expect } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
// @ts-expect-error plain .mjs build script, no types
import { CARD, instituteShell } from "./prerender-instituto.mjs";

const spa = readFileSync(resolve(import.meta.dir, "../index.html"), "utf8");

test("the /investigacion shell carries the Institute card, not the atlas one", () => {
  const html = instituteShell(spa);
  expect(html).toContain(`<title>${CARD.title.replace("&", "&amp;")}</title>`);
  expect(html).toContain('<meta property="og:image" content="https://futuros.xyz/og/instituto.png" />');
  expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
  expect(html).toContain('<meta property="og:url" content="https://futuros.xyz/investigacion" />');
  expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
  expect(html).not.toContain("atlas regional de América Latina");
  // Only the public headline: nothing the gate protects.
  for (const s of ["Vitaliani", "Sailant", "Arregui", "Alburez", "71,4", "71.4"]) expect(html).not.toContain(s);
  // The app itself is untouched: same scripts as the shell it came from.
  expect(html.match(/<script/g)?.length).toBe(spa.match(/<script/g)?.length);
});

test("a shell missing the tags it rewrites fails loudly", () => {
  expect(() => instituteShell("<html><head></head></html>")).toThrow(/prerender-instituto/);
});

test("the share image is committed at 1200x630 and under 300 KB", () => {
  const png = resolve(import.meta.dir, "../public/og/instituto.png");
  expect(existsSync(png)).toBe(true);
  const buf = readFileSync(png);
  expect(buf.readUInt32BE(16)).toBe(1200);
  expect(buf.readUInt32BE(20)).toBe(630);
  expect(statSync(png).size).toBeLessThan(300 * 1024);
});
