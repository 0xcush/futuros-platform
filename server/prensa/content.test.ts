// The brief JSON: registered slugs, shape, and the rule that brief text never
// reaches the public bundle. Run: bun test server/prensa
import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PRENSA_SLUG_RE } from "../../src/lib/prensa-content.js";
import { PRENSA_SLUGS, loadBrief } from "./content.js";

const DIR = join(import.meta.dir, "content");

test("every content file is registered, and every slug is well formed", () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")).sort();
  expect([...PRENSA_SLUGS].sort()).toEqual(files);
  for (const slug of PRENSA_SLUGS) {
    expect(PRENSA_SLUG_RE.test(slug)).toBe(true);
    expect(loadBrief(slug)!.slug).toBe(slug);
  }
  expect(loadBrief("nadie")).toBeNull();
  expect(loadBrief("__proto__")).toBeNull();
  expect(loadBrief("constructor")).toBeNull();
  expect(loadBrief(null)).toBeNull();
});

test("every brief has the sections the page renders", () => {
  for (const slug of PRENSA_SLUGS) {
    const b = loadBrief(slug)!;
    expect(b.version).toBe(1);
    expect(b.title.length).toBeGreaterThan(0);
    expect(b.summary.body.length).toBeGreaterThan(0);
    expect(Array.isArray(b.sections)).toBe(true);
    expect(b.contact.email).toMatch(/^[^\s@]+@[^\s@]+$/);
  }
});

test("the brief text never sits under src/ (every chunk built from it is public)", () => {
  const sentinel = loadBrief("ejemplo")!.summary.body;
  const root = join(import.meta.dir, "../..");
  const hits: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(tsx?|json|html|css|md)$/.test(e.name) && readFileSync(p, "utf8").includes(sentinel)) hits.push(p);
    }
  };
  walk(join(root, "src"));
  expect(hits).toEqual([]);
});
