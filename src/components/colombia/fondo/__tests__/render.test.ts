// Render smoke tests for the Fondo Milagro surface.
//
// A build that compiles proves the types line up, not that the components
// survive a render: a bad hook order, a null deref on an optional fixture field
// or an SVG built from NaN geometry all pass tsc and break the page. These
// render every panel to static markup over the REAL fixtures and assert the
// things a reader would notice first — the peso totals, the sankey paths, the
// hash column.
//
// Plain .ts with createElement (no JSX), following src/components/chat/viz.test.ts:
// the app tsconfig only excludes *.test.ts from the production typecheck.

import { expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FondoLedgerFile, ReconstructionProjectsFile } from "@/types/colombia";

// I18nProvider's namespace loader uses Vite's import.meta.glob, absent under bun.
// Stub it before the components evaluate, so t() returns the key itself.
mock.module("@/i18n/I18nProvider", () => ({
  useLang: () => ({ lang: "es", setLang: () => {}, t: (k: string) => k }),
  useT: () => (k: string) => k,
}));

const ROOT = new URL("../../../../..", import.meta.url).pathname;
const read = <T,>(p: string): T => JSON.parse(readFileSync(join(ROOT, p), "utf8")) as T;
const ledger = read<FondoLedgerFile>("public/data/colombia/fixtures/fondo-ledger.json");
const projects = read<ReconstructionProjectsFile>(
  "public/data/colombia/fixtures/reconstruction-projects.json",
).projects;
const entries = ledger.entries;

const { HeroCounters } = await import("../HeroCounters");
const { FlowDiagram } = await import("../FlowDiagram");
const { VerifyPanel } = await import("../VerifyPanel");
const { LedgerTable, EMPTY_FILTERS } = await import("../LedgerTable");
const { ProjectAllocation } = await import("../ProjectAllocation");
const { ContributePanel } = await import("../ContributePanel");
const { OpenDataPanel } = await import("../OpenDataPanel");
const { computeTotals } = await import("../totals");

const totals = computeTotals(entries, projects);

test("hero counters render the four peso figures and the exposure chips", () => {
  const html = renderToStaticMarkup(
    createElement(HeroCounters, { totals, now: new Date("2026-08-28T00:00:00Z"), chainOk: true }),
  );
  expect(html).toContain("colombia.fondo.kpi.recaudado");
  expect(html).toContain("colombia.fondo.kpi.girado");
  expect(html).toContain("colombia.fondo.chip.exposed");
  // Every peso digit is printed, whatever thousands separator Intl picks for the
  // locale: the headline figure of a transparency ledger must not be a rounding.
  expect(html).toMatch(/1.974.000.000.000/);
  expect(html).toMatch(/276.625.000.000/);
  expect(html).not.toContain("NaN");
});

test("the sankey renders bezier bands and node labels in both panels", () => {
  const html = renderToStaticMarkup(createElement(FlowDiagram, { entries, projects }));
  const paths = html.match(/<path /g) ?? [];
  expect(paths.length).toBeGreaterThan(8);
  expect(html).toContain("colombia.fondo.flow.sin_girar");
  expect(html).toContain("colombia.fondo.sector.aeropuertos");
  expect(html).not.toContain("NaN");
});

test("the verify panel renders its button and the hash recipe before any click", () => {
  const html = renderToStaticMarkup(createElement(VerifyPanel, { entries }));
  expect(html).toContain("colombia.fondo.verify.button");
  expect(html).toContain("sha256");
  // No verdict is claimed until the reader actually runs it.
  expect(html).not.toContain("colombia.fondo.verify.ok");
});

test("the ledger renders its header, filters and the hash column", () => {
  const html = renderToStaticMarkup(
    createElement(LedgerTable, {
      entries,
      projects,
      filters: EMPTY_FILTERS,
      onFilters: () => {},
    }),
  );
  expect(html).toContain("colombia.fondo.ledger.col_hash");
  expect(html).toContain("colombia.fondo.ledger.f_direction");
  expect(html).toContain("colombia.fondo.ledger.showing");
  expect(html).not.toContain("colombia.fondo.ledger.empty_kicker");
});

test("the ledger shows an honest empty state instead of a blank table", () => {
  const html = renderToStaticMarkup(
    createElement(LedgerTable, {
      entries,
      projects,
      filters: { ...EMPTY_FILTERS, q: "no-existe-esta-contraparte" },
      onFilters: () => {},
    }),
  );
  expect(html).toContain("colombia.fondo.ledger.empty_kicker");
});

test("the allocation table lists funded works and links into the works surface", () => {
  const html = renderToStaticMarkup(createElement(ProjectAllocation, { entries, projects }));
  expect(html).toContain("/colombia/reconstruccion/");
  expect(html).toContain("colombia.fondo.projects.col_disbursed");
  expect(html).not.toContain("NaN");
});

test("the contribute panel leads with the demo banner and no payment field", () => {
  const html = renderToStaticMarkup(createElement(ContributePanel, {}));
  expect(html).toContain("colombia.demo.label");
  expect(html).toContain("colombia.fondo.contribute.submit");
  expect(html.toLowerCase()).not.toContain("tarjeta");
  expect(html).not.toContain("type=\"password\"");
});

test("the open-data panel offers CSV, JSON and the proposed API shape", () => {
  const html = renderToStaticMarkup(
    createElement(OpenDataPanel, { file: ledger, entries, filteredEntries: entries.slice(0, 3) }),
  );
  expect(html).toContain("colombia.fondo.open.csv_all");
  expect(html).toContain("colombia.fondo.open.json_all");
  expect(html).toContain("/api/v1/fondo/head");
});
