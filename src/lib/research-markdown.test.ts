import { expect, test } from "bun:test";
import { extractMarkdownHeadings, slugifyHeading, stripFrontmatter, stripLeadingH1 } from "./research-markdown";

const SAMPLE = `---
title: "Ejemplo"
---

# Título visible

Primer párrafo.

## Evidencia útil

### Subsección
`;

test("stripFrontmatter drops YAML and leaves the body", () => {
  expect(stripFrontmatter(SAMPLE).startsWith("# Título")).toBe(true);
});

test("headings keep order and unique ids", () => {
  const hs = extractMarkdownHeadings(SAMPLE);
  expect(hs.map((h) => h.level)).toEqual([1, 2, 3]);
  expect(hs[1].id).toBe(slugifyHeading("Evidencia útil"));
});

test("stripLeadingH1 leaves the rest of the document", () => {
  const body = stripLeadingH1(stripFrontmatter(SAMPLE));
  expect(body.startsWith("Primer párrafo")).toBe(true);
  expect(body.includes("## Evidencia")).toBe(true);
});
