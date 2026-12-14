// Render tests for the Colombia command center. Plain .ts (createElement, no
// JSX) and `renderToStaticMarkup`, following src/components/chat/viz.test.ts.
//
// What these protect is not layout but the honesty rules, which are invisible to
// a typechecker and easy to break in a refactor: the official snapshot's tiles
// carry a citation id, the reconstructed snapshot's tiles carry none, and a
// municipality with no delivery data renders «sin datos» rather than a zero.
// Run with `bun test`.

import { test, expect, mock } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  AffectedZonesFile,
  AidShipmentsFile,
  PromisesFile,
  SheltersFile,
  SituationReportsFile,
} from "@/types/colombia";

// I18nProvider's namespace loader uses Vite's import.meta.glob, absent under
// bun. t() echoes its key, which also makes the assertions below read as
// assertions about WHICH string was chosen, not about a translation.
mock.module("@/i18n/I18nProvider", () => ({
  useLang: () => ({ lang: "es", setLang: () => {}, t: (k: string) => k }),
  useT: () => (k: string) => k,
}));
// The citation primitives are exercised by their own tests; here they are stubs
// that make the citation id assertable in the markup.
mock.module("@/components/Traced", () => ({
  Traced: ({ display, value, cite }: { display?: unknown; value?: unknown; cite: string }) =>
    createElement("span", { "data-cite": cite }, String(display ?? value ?? "")),
}));
mock.module("@/components/citations/CiteRef", () => ({
  CiteRef: ({ id, children }: { id: string; children?: unknown }) =>
    createElement("span", { "data-cite": id, className: "cite-ref cite-ref--inline" }, children ?? null),
}));

const { KpiWall } = await import("./KpiWall");
const { DeptMap } = await import("./DeptMap");
const { MunicipalityPanel } = await import("./MunicipalityPanel");
const { ReportTimeline } = await import("./ReportTimeline");
const { PromiseTracker } = await import("./PromiseTracker");
const { ResponsePanel } = await import("./ResponsePanel");
const { sortReports } = await import("./kpi-model");

const FIXTURES = join(import.meta.dir, "../../../../public/data/colombia/fixtures");
const load = <T>(name: string): T => JSON.parse(readFileSync(join(FIXTURES, name), "utf8")) as T;

const reports = sortReports(load<SituationReportsFile>("situation-reports.json").reports);
const zones = load<AffectedZonesFile>("affected-zones.json").zones;
const shipments = load<AidShipmentsFile>("aid-shipments.json").shipments;
const shelters = load<SheltersFile>("shelters.json").shelters;
const promises = load<PromisesFile>("promises.json").promises;

const official = reports[reports.length - 1];
const demo = reports[0];

/* ─── KPI wall ───────────────────────────────────────────────────────────── */

test("the wall prints the Aug-12 figures with their citation", () => {
  const html = renderToStaticMarkup(
    createElement(KpiWall, { report: official, previous: reports[1] }),
  );
  // es groups from five digits up, so 3494 stays bare and 25872 becomes 25.872
  expect(html).toContain(">265<");
  expect(html).toContain(">496<");
  expect(html).toContain(">3494<");
  expect(html).toContain(">25.872<");
  expect(html).toContain(">11.347<");
  expect(html).toContain(">53.526<");
  expect(html).toContain('data-cite="col-ungrd-balance-2026-08-12"');
  // sixteen tiles, sixteen chips, no more
  expect(html.match(/data-cite="col-ungrd-balance-2026-08-12"/g)).toHaveLength(16);
});

test("a reconstructed snapshot wears no citation chip at all", () => {
  const html = renderToStaticMarkup(createElement(KpiWall, { report: demo, previous: undefined }));
  expect(html).not.toContain("data-cite");
  expect(html).toContain("colombia-a.wall.provenance_demo");
  expect(html).toContain("colombia-a.wall.no_previous");
  expect(html).toContain(">87<");
});

test("deltas render with a direction glyph only when there is a previous report", () => {
  const withPrev = renderToStaticMarkup(
    createElement(KpiWall, { report: official, previous: reports[1] }),
  );
  expect(withPrev).toContain("▲");
  expect(withPrev).toContain("colombia-a.wall.rate_label");

  const noPrev = renderToStaticMarkup(
    createElement(KpiWall, { report: official, previous: undefined }),
  );
  expect(noPrev).not.toContain("▲");
  expect(noPrev).not.toContain("colombia-a.wall.rate_label");
});

/* ─── Map and drill-down ─────────────────────────────────────────────────── */

test("the map draws the 14 departments, their municipalities and the epicenter", () => {
  const html = renderToStaticMarkup(
    createElement(DeptMap, { zones, selected: null, onSelect: () => {} }),
  );
  expect(html).toContain('role="img"');
  expect(html).toContain('aria-label="Risaralda · colombia.severity.5"');
  expect(html).toContain("Chocó");
  // the periphery renders too, choropleth-tinted by its low severity
  expect(html).toContain('aria-label="Antioquia · colombia.severity.2"');
  expect(html).toContain('aria-label="Putumayo · colombia.severity.1"');
  // the epicentre figure carries its SGC citation
  expect(html).toContain('data-cite="col-sgc-epicentro-2026-08-10"');
  // one circle per municipality with coordinates, plus the epicenter ring
  const circles = html.match(/<circle/g) ?? [];
  expect(circles.length).toBe(zones.filter((z) => z.municipality_code && z.lat != null).length + 1);
});

test("selecting a department opens its municipalities, worst first", () => {
  const html = renderToStaticMarkup(
    createElement(MunicipalityPanel, { zones, deptCode: "66", onSelect: () => {} }),
  );
  expect(html).toContain("Pereira");
  expect(html).toContain("Dosquebradas");
  expect(html).toContain("66001");
  expect(html).not.toContain("Quibdó");
  // Ordered by severity, then by proximity to the epicenter — which is why the
  // small municipalities nearest the rupture lead, ahead of the departmental
  // capital. Response planning reads in that order, not in population order.
  expect(html.indexOf("Pueblo Rico")).toBeLessThan(html.indexOf("Pereira"));
  expect(html.indexOf("Pereira")).toBeLessThan(html.indexOf("Dosquebradas"));
});

test("with no department selected the panel offers the worst-hit one", () => {
  const html = renderToStaticMarkup(
    createElement(MunicipalityPanel, { zones, deptCode: null, onSelect: () => {} }),
  );
  expect(html).toContain("colombia-a.munis.empty_title");
  expect(html).toContain("Risaralda");
});

/* ─── Timeline ───────────────────────────────────────────────────────────── */

test("the timeline offers every snapshot and marks the pending decree", () => {
  const html = renderToStaticMarkup(
    createElement(ReportTimeline, {
      reports,
      selectedId: official.report_id,
      onSelect: () => {},
    }),
  );
  expect(html.match(/aria-pressed=/g)).toHaveLength(reports.length);
  expect(html).toContain('aria-pressed="true"');
  expect(html).toContain("colombia-a.timeline.event_quake");
  expect(html).toContain("colombia-a.timeline.event_decree");
  expect(html).toContain("colombia-a.timeline.pending");
});

/* ─── Promises ───────────────────────────────────────────────────────────── */

test("the tracker renders every promise verbatim with its citation", () => {
  const html = renderToStaticMarkup(createElement(PromiseTracker, { promises }));
  expect(html.match(/<blockquote/g)).toHaveLength(promises.length);
  expect(html).toContain("Fondo Milagro");
  expect(html).toContain('data-cite="col-adle-alocucion-2026-08-12"');
  expect(html).toContain("colombia-a.promises.status_anunciado");
});

/* ─── Response strip ─────────────────────────────────────────────────────── */

test("a municipality with no aid or shelter data says so instead of showing a zero", () => {
  const html = renderToStaticMarkup(
    createElement(ResponsePanel, { zones, shipments, shelters, deptCode: null }),
  );
  expect(html).toContain("colombia-a.response.no_data");
  expect(html).toContain("Cali");
  // the demo marker for the synthetic half of each row is present on every row
  expect(html.match(/colombia\.demo\.label/g)?.length).toBe(
    zones.filter((z) => z.municipality_code).length,
  );
  // and a real delivery still prints tons, not a placeholder
  expect(html).toContain("colombia-a.response.tons");
});
