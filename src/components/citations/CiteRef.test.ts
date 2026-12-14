// Contract tests for the citation chokepoint.
//
// Everything the platform promises about provenance lands on one element, so
// these pin the shape of that element rather than any surface that uses it:
//
//   • a FIGURE renders as an inline underlined anchor (a line under the stat)
//   • there is no visible [SOURCE] chip in either shape
//   • the `cite-ref` token survives — src/tour/actions.ts excludes citation
//     markers from the tour's Tab cycle through exactly that token
//   • out-of-corpus citations carry the gold/dashed modifier
//   • the traced figure reaches the accessible name
//   • tooltip fields (title / publisher / year) stay the same as before the
//     chip was retired — resolveCiteView is the card's source of truth

import { expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("@/i18n/I18nProvider", () => ({
  LANGS: ["es", "en", "pt"],
  I18nProvider: ({ children }: { children: unknown }) => children,
  useLang: () => ({ lang: "es", setLang: () => {}, t: (k: string) => k }),
  useT: () => (k: string) => k,
}));

const { CiteRef, resolveCiteView } = await import("./CiteRef");
const { Traced } = await import("../Traced");

const WB = "wb-sp-dyn-le00-in-mex-2024";

test("a traced figure renders as an inline underlined anchor, not a superscript", () => {
  const html = renderToStaticMarkup(
    createElement(Traced, { cite: WB, value: 75.3, unit: "años" }),
  );
  expect(html).toContain("cite-ref--inline");
  expect(html).not.toContain("cite-ref--sup");
  expect(html).toMatch(/<a[^>]*cite-ref--inline[^>]*>.*traced-value.*75[,.]3/s);
});

test("a citation without a body does not fall back to a [SOURCE] chip", () => {
  const html = renderToStaticMarkup(createElement(CiteRef, { id: WB }));
  expect(html).toBe("");
  expect(html).not.toContain("[");
  expect(html).not.toContain("WB");
  expect(html).not.toContain("cite-ref--sup");
});

test("a cited phrase is underlined and never prints a [SOURCE] chip", () => {
  const html = renderToStaticMarkup(
    createElement(CiteRef, { id: WB, figure: { value: "2.171 por millón" } }, "2.171 por millón"),
  );
  expect(html).toContain("cite-ref--inline");
  expect(html).toContain("2.171 por millón");
  expect(html).not.toContain("[WB]");
  expect(html).not.toContain("cite-ref--sup");
  expect(html).not.toContain("cite-ref__b");
});

test("both shapes keep the `cite-ref` token the tour's Tab exclusion keys on", () => {
  const inline = renderToStaticMarkup(
    createElement(Traced, { cite: WB, value: 1, display: "1" }),
  );
  const cls = inline.match(/class="(cite-ref[^"]*)"/)?.[1] ?? "";
  expect(cls.split(/\s+/)).toContain("cite-ref");
});

test("an out-of-corpus citation is marked external", () => {
  const inline = renderToStaticMarkup(
    createElement(Traced, { cite: "web-example-com-2026", value: 42, display: "42" }),
  );
  expect(inline).toContain("cite-ref--external");
});

test("a missing catalog citation is dangling (no syntheticCitation fallback)", () => {
  const html = renderToStaticMarkup(
    createElement(Traced, { cite: "zzz-not-a-source", value: 3, display: "3" }),
  );
  expect(html).toContain("cite-ref--dangling");
  expect(html).toContain("cite-ref--unresolved");
  expect(html).not.toContain("cite-ref--drawer");
});

test("the traced figure reaches the accessible name, so the number is never lost", () => {
  const html = renderToStaticMarkup(
    createElement(Traced, { cite: WB, value: 75.3, unit: "años", label: "Esperanza de vida" }),
  );
  const aria = html.match(/aria-label="([^"]*)"/)?.[1] ?? "";
  expect(aria).toMatch(/75[,.]3/);
  expect(aria).toContain("años");
});

test("the unit is handed over once, never duplicated into the figure", () => {
  const html = renderToStaticMarkup(
    createElement(Traced, { cite: WB, value: 75.3, unit: "años" }),
  );
  const aria = html.match(/aria-label="([^"]*)"/)?.[1] ?? "";
  expect(aria.match(/años/g)?.length).toBe(1);
});

test("tooltip fields resolve from the catalog — null registry means dangling", () => {
  const t = (k: string) => k;
  const dangling = resolveCiteView(WB, undefined, undefined, null, t);
  expect(dangling.dangling).toBe(true);
  expect(dangling.cite).toBeNull();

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
  expect(view.title).toBeTruthy();
  expect(view.publisher).toBeTruthy();
  expect(view.yr).toBe(2024);
  expect(view.label).toBeTruthy();
  expect(view.external).toBe(false);
  expect(view.dangling).toBe(false);
  expect(view.publisher.length).toBeGreaterThan(2);
});

test("a dangling view floors to portal grade and stays unlinked", () => {
  const t = (k: string) => k;
  const dangling = resolveCiteView("zzz-not-a-source", undefined, undefined, null, t);
  expect(dangling.dangling).toBe(true);
  expect(dangling.linkGrade).toBe("portal");
  expect(dangling.drawerOnly).toBe(false);
});

test("portal grade opens the drawer; a record URL does not", () => {
  const t = (k: string) => k;
  const catalog = {
    resolve: (id: string) => {
      if (id === "mex-lte-2015") {
        return { id, source: "LTE", title: "Ley de Transicion Energetica", url: "", retrieved_at: "" };
      }
      if (id === WB) {
        return {
          id: WB,
          source: "World Bank",
          title: "Life expectancy at birth",
          year: 2024,
          url: "https://data.worldbank.org/indicator/SP.DYN.LE00.IN?locations=MX",
          retrieved_at: "2026-01-01",
        };
      }
      return undefined;
    },
  };
  const portal = resolveCiteView("mex-lte-2015", undefined, undefined, catalog, t);
  expect(portal.linkGrade).toBe("portal");
  expect(portal.drawerOnly).toBe(true);
  const record = resolveCiteView(WB, undefined, undefined, catalog, t);
  expect(record.linkGrade).toBe("record");
  expect(record.drawerOnly).toBe(false);
});

test("an external citation still tags the tooltip as unverified", () => {
  const t = (k: string) => k;
  const view = resolveCiteView("web-example-com-2026", undefined, undefined, null, t);
  expect(view.external).toBe(true);
});
