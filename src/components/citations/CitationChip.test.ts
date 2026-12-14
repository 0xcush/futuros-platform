// Renderer tests: MarkdownWithCitations attaches the cite to the stat,
// never emits a [SOURCE] chip, and keeps tooltip fields on CiteRef.

import { expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("@/i18n/I18nProvider", () => ({
  useLang: () => ({ lang: "es", setLang: () => {}, t: (k: string) => k }),
  useT: () => (k: string) => k,
}));

const { MarkdownWithCitations, CitationChip } = await import("./CitationChip");
const { resolveCiteView } = await import("./CiteRef");

const WB = "wb-sp-dyn-le00-in-mex-2024";

test("MarkdownWithCitations underlines the figure and hides the chip", () => {
  const html = renderToStaticMarkup(
    createElement(MarkdownWithCitations, {
      source: "la tasa es 2.171 por millón [[cite:cepal-homicide-mex-2024]] hoy",
    }),
  );
  expect(html).toContain("cite-ref--inline");
  expect(html).toContain("2.171 por millón");
  expect(html).not.toContain("[CEPAL]");
  expect(html).not.toContain("cite-ref--sup");
  expect(html).not.toContain("[[cite:");
});

test("CitationChip with a body is the underlined span, not a chip", () => {
  const html = renderToStaticMarkup(
    createElement(CitationChip, { id: WB }, "75,3 años"),
  );
  expect(html).toContain("cite-ref--inline");
  expect(html).toContain("75,3 años");
  expect(html).not.toContain("[WB]");
});

test("tooltip content requires a catalog resolve (no syntheticCitation)", () => {
  const t = (k: string) => k;
  const dangling = resolveCiteView(WB, undefined, undefined, null, t);
  expect(dangling.dangling).toBe(true);
  expect(dangling.yr).toBeUndefined();

  const catalog = {
    resolve: (id: string) =>
      id === WB
        ? {
            id: WB,
            source: "World Bank",
            title: "Life expectancy at birth",
            year: 2024,
            url: "https://data.worldbank.org/",
            retrieved_at: "2026-01-01",
          }
        : undefined,
  };
  const view = resolveCiteView(WB, undefined, undefined, catalog, t);
  expect(view.yr).toBe(2024);
  expect(view.publisher).toBeTruthy();
  expect(view.title).toBeTruthy();
});
