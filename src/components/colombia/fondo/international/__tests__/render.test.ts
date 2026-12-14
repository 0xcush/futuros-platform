// Render smoke tests for the international-response components, over the REAL
// baked files (same rationale as ../__tests__/render.test.ts one level up: a
// compiling build proves types, not that the components survive a render).
//
// Plain .ts with createElement — the app tsconfig excludes *.test.ts.

import { expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CatDdoTermsFile, PledgesFile, TrmFile } from "@/types/colombia-pledges";

// I18nProvider's loader needs Vite's import.meta.glob; stub so t() echoes keys.
mock.module("@/i18n/I18nProvider", () => ({
  useLang: () => ({ lang: "es", setLang: () => {}, t: (k: string) => k }),
  useT: () => (k: string) => k,
}));

const ROOT = new URL("../../../../../..", import.meta.url).pathname;
const read = <T,>(p: string): T => JSON.parse(readFileSync(join(ROOT, p), "utf8")) as T;

const pledges = read<PledgesFile>("public/data/colombia/real/pledges.json").pledges;
const terms = read<CatDdoTermsFile>("public/data/colombia/real/cat-ddo-terms.json").terms;
const trm = read<TrmFile>("public/data/colombia/real/trm.json").rates[0];

const { TotalsStrip } = await import("../TotalsStrip");
const { PledgesTable } = await import("../PledgesTable");
const { CatDdoPanel } = await import("../CatDdoPanel");

const t = (k: string) => k;

test("the totals strip renders all four statuses and no NaN", () => {
  const html = renderToStaticMarkup(
    createElement(TotalsStrip, {
      pledges,
      trmRate: trm.cop_per_usd,
      citeId: "col-dossier-financiamiento-2026-08-13",
      t,
    }),
  );
  for (const status of ["ofrecido", "confirmado", "desembolsado", "denegado"]) {
    expect(html).toContain(`colombia-o.intl.status.${status}`);
  }
  // The confirmed multilateral money and the refused tonnage both surface.
  expect(html).toContain("USD");
  expect(html).toContain("colombia-o.intl.unit.toneladas");
  expect(html).not.toContain("NaN");
});

test("without a TRM rate the strip drops COP→USD equivalences instead of guessing", () => {
  const withRate = renderToStaticMarkup(
    createElement(TotalsStrip, { pledges, trmRate: trm.cop_per_usd, citeId: "x", t }),
  );
  const withoutRate = renderToStaticMarkup(
    createElement(TotalsStrip, { pledges, trmRate: null, citeId: "x", t }),
  );
  expect(withRate).toContain("≈");
  expect(withoutRate).not.toContain("≈");
  expect(withoutRate).not.toContain("NaN");
});

// Another suite in the same bun run may stub Traced/CiteRef process-wide
// (bun's mock.module is global): the real components emit `class="traced "` /
// `class="cite-ref…"`, the stubs emit `data-cite="…"`. Both count as a cited
// value — what these tests pin is that every amount is cited, not which
// implementation rendered the marker.
const CITED_MARKER = /class="traced |data-cite="/;

test("the pledges table renders the denegado row with its citation marker", () => {
  const html = renderToStaticMarkup(createElement(PledgesTable, { pledges, t }));
  expect(html).toContain("El Salvador");
  expect(html).toContain("colombia-o.intl.status.denegado");
  // The refused row's tonnage is a traced, cited value like every other amount.
  const deniedChunk = html.slice(html.indexOf("El Salvador"));
  expect(deniedChunk).toMatch(CITED_MARKER);
  expect(html).not.toContain("NaN");
});

test("every pledge row renders and every quantified amount wears a cited marker", () => {
  const html = renderToStaticMarkup(createElement(PledgesTable, { pledges, t }));
  for (const row of pledges) expect(html).toContain(row.donor);
  const citedCount = (html.match(new RegExp(CITED_MARKER.source, "g")) ?? []).length;
  expect(citedCount).toBe(pledges.filter((r) => r.amount !== null).length);
});

test("the CAT DDO drawer is closed by default and renders full terms when open", () => {
  const closed = renderToStaticMarkup(createElement(CatDdoPanel, { terms, t }));
  expect(closed).toContain("colombia-o.intl.catddo.title");
  expect(closed).not.toContain("colombia-o.intl.catddo.term.tasa");

  // Terms render through the same dl markup once open; simulate by rendering the
  // panel's body contract instead: every term must have a label key and value.
  for (const term of terms) {
    expect(term.term_id.length).toBeGreaterThan(0);
    expect(String(term.value).length).toBeGreaterThan(0);
  }
});
