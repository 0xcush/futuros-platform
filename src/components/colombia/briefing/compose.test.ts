// Tests for the daily-brief composer. Run with `bun test`.
//
// The brief is the artifact a presidential adviser forwards, so the properties
// worth pinning are the ones a reader would be misled by: a figure that does not
// match the balance the President read, an outcome reported before it could be
// known, a gap ranking that changes between two identical runs, or a plain-text
// export that loses the demo notice on its way into WhatsApp.

import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  AffectedZonesFile,
  AidShipmentsFile,
  FondoLedgerFile,
  HouseholdsFile,
  MissingPersonsFile,
  PromisesFile,
  ReconstructionProjectsFile,
  SheltersFile,
  SituationReportsFile,
} from "@/types/colombia";
import {
  composeBrief,
  defaultAsOf,
  daysSince,
  figureDeltas,
  LEDGER_THRESHOLD_COP,
  missingProgress,
  reportAsOf,
  sortedReports,
  toPlainText,
  topGaps,
  type BriefSources,
  type PlainTextLabels,
} from "./compose";

const FIX = join(import.meta.dir, "..", "..", "..", "..", "public", "data", "colombia", "fixtures");
const read = <T>(name: string): T => JSON.parse(readFileSync(join(FIX, name), "utf8")) as T;

const reportsFile = read<SituationReportsFile>("situation-reports.json");

const SOURCES: BriefSources = {
  reports: reportsFile.reports,
  zones: read<AffectedZonesFile>("affected-zones.json").zones,
  shelters: read<SheltersFile>("shelters.json").shelters,
  shipments: read<AidShipmentsFile>("aid-shipments.json").shipments,
  households: read<HouseholdsFile>("households.json").households,
  cases: read<MissingPersonsFile>("missing-persons.json").cases,
  promises: read<PromisesFile>("promises.json").promises,
  ledger: read<FondoLedgerFile>("fondo-ledger.json").entries,
  projects: read<ReconstructionProjectsFile>("reconstruction-projects.json").projects,
};

const AS_OF = defaultAsOf(SOURCES.reports);
const brief = composeBrief(SOURCES, AS_OF)!;

/* ── the cutoff ───────────────────────────────────────────────────────── */

test("the default cutoff is the newest official balance", () => {
  expect(AS_OF).toBe("2026-08-12T22:00:00Z");
  expect(brief.report.report_id).toBe("ungrd-2026-08-12-alocucion");
  expect(brief.report.provenance).toBe("oficial_transcrito");
});

test("reportAsOf time-travels to the snapshot in force at any instant", () => {
  const sorted = sortedReports(SOURCES.reports);
  expect(sorted).toHaveLength(3);
  expect(reportAsOf(SOURCES.reports, "2026-08-11T12:00:00Z")!.report_id).toBe("ungrd-2026-08-10-2200");
  expect(reportAsOf(SOURCES.reports, "2026-08-12T12:00:00Z")!.report_id).toBe("ungrd-2026-08-11-2000");
  expect(reportAsOf(SOURCES.reports, "2030-01-01T00:00:00Z")!.report_id).toBe("ungrd-2026-08-12-alocucion");
  // Before every report: fall back to the earliest rather than returning nothing.
  expect(reportAsOf(SOURCES.reports, "2026-08-01T00:00:00Z")!.report_id).toBe("ungrd-2026-08-10-2200");
});

/* ── the figures the President read ───────────────────────────────────── */

test("the KPI section reproduces the 2026-08-12 balance exactly", () => {
  const byKey = new Map(brief.figures.map((f) => [f.key, f.value]));
  expect(byKey.get("dead")).toBe(265);
  expect(byKey.get("injured")).toBe(3494);
  expect(byKey.get("missing")).toBe(496);
  expect(byKey.get("families_affected")).toBe(25872);
  expect(byKey.get("people_affected")).toBe(53816);
  expect(byKey.get("homes_destroyed")).toBe(11347);
  expect(byKey.get("homes_damaged")).toBe(53526);
  expect(byKey.get("schools_damaged")).toBe(1819);
  expect(byKey.get("health_centers")).toBe(179);
  expect(byKey.get("roads_affected")).toBe(203);
  expect(byKey.get("aqueducts")).toBe(44);
  expect(byKey.get("airports")).toBe(5);
});

test("missing persons leads the wall and every figure carries a delta", () => {
  expect(brief.figures[0].key).toBe("missing");
  expect(brief.figures).toHaveLength(16);
  for (const f of brief.figures) expect(f.delta).not.toBeNull();
  const missing = brief.figures.find((f) => f.key === "missing")!;
  expect(missing.delta).toBe(496 - 401);
  expect(missing.casualty).toBe(true);
  expect(brief.figures.find((f) => f.key === "airports")!.casualty).toBe(false);
});

test("the oldest snapshot has no previous report, so deltas are null not zero", () => {
  const first = sortedReports(SOURCES.reports)[2];
  const deltas = figureDeltas(first);
  for (const d of deltas) expect(d.delta).toBeNull();
});

/* ── nothing is reported before it could be known ─────────────────────── */

test("a case resolved after the cutoff is still counted as open", () => {
  const late = SOURCES.cases.filter((c) => c.resolved_at && Date.parse(c.resolved_at) > Date.parse(AS_OF));
  expect(late.length).toBeGreaterThan(0);
  const atCutoff = missingProgress(SOURCES.cases, 496, AS_OF);
  const atCorpusHead = missingProgress(SOURCES.cases, 496, "2026-08-14T00:00:00Z");
  expect(atCorpusHead.resolved_total).toBeGreaterThan(atCutoff.resolved_total);
  expect(atCutoff.open_cases).toBeGreaterThan(atCorpusHead.open_cases);
});

test("the official missing count stays real while the caseload stays synthetic", () => {
  expect(brief.missing.official_missing).toBe(496);
  expect(brief.missing.open_cases).toBeLessThan(496);
  expect(brief.missing.located_alive_window + brief.missing.confirmed_dead_window).toBeGreaterThan(0);
});

/* ── the gap ranking ──────────────────────────────────────────────────── */

test("the gap board returns three municipalities and is deterministic", () => {
  const a = topGaps(SOURCES.zones, SOURCES.shelters, SOURCES.shipments, AS_OF);
  const b = topGaps([...SOURCES.zones].reverse(), SOURCES.shelters, SOURCES.shipments, AS_OF);
  expect(a).toHaveLength(3);
  expect(a.map((r) => r.municipality_code)).toEqual(b.map((r) => r.municipality_code));
});

test("gap rows only ever cover municipalities, never departments", () => {
  const all = topGaps(SOURCES.zones, SOURCES.shelters, SOURCES.shipments, AS_OF, 100);
  const codes = new Set(SOURCES.zones.filter((z) => z.municipality_code).map((z) => z.municipality_code));
  expect(all.length).toBe(codes.size);
  for (const r of all) expect(codes.has(r.municipality_code)).toBe(true);
});

test("a municipality with no registered shelter reports null coverage, never a zero", () => {
  const all = topGaps(SOURCES.zones, SOURCES.shelters, SOURCES.shipments, AS_OF, 100);
  const sheltered = new Set(SOURCES.shelters.map((s) => s.municipality));
  for (const r of all) {
    if (sheltered.has(r.municipality)) expect(r.shelter_capacity).not.toBeNull();
    else expect(r.coverage_pct).toBeNull();
  }
});

test("the gap score is the mean of its three ranks, so the page can show the formula", () => {
  for (const r of topGaps(SOURCES.zones, SOURCES.shelters, SOURCES.shipments, AS_OF, 10)) {
    const mean = (r.rank_severity + r.rank_coverage + r.rank_aid) / 3;
    expect(Math.abs(r.gap_score - mean)).toBeLessThan(0.06);
  }
});

/* ── promises, ledger, flags ──────────────────────────────────────────── */

test("every announced commitment is tracked with its days-since count", () => {
  expect(brief.promises.length).toBeGreaterThanOrEqual(14);
  for (const p of brief.promises) {
    expect(p.quote.length).toBeGreaterThan(10);
    expect(p.days_since).toBeGreaterThanOrEqual(0);
    expect(p.status).toBe("anunciado");
  }
});

test("daysSince never goes negative when the cutoff precedes the announcement", () => {
  expect(daysSince("2026-08-12", "2026-08-15T00:00:00Z")).toBe(3);
  expect(daysSince("2026-08-12", "2026-08-01T00:00:00Z")).toBe(0);
});

test("the fondo section only carries movements above the threshold inside the window", () => {
  for (const m of brief.ledger) {
    expect(m.amount_cop).toBeGreaterThanOrEqual(LEDGER_THRESHOLD_COP);
    const t = Date.parse(m.ts);
    expect(t).toBeLessThanOrEqual(Date.parse(AS_OF));
    expect(t).toBeGreaterThan(Date.parse(AS_OF) - 24 * 3600_000);
  }
  expect(brief.ledger_in_cop + brief.ledger_out_cop).toBe(
    brief.ledger.reduce((a, m) => a + m.amount_cop, 0),
  );
});

test("risk flags are current state, sorted by severity, and match the fixture", () => {
  const inFixture = SOURCES.projects.flatMap((p) => p.flags ?? []).length;
  expect(brief.flags).toHaveLength(inFixture);
  const order = ["critical", "warn", "info"];
  const seen = brief.flags.map((f) => order.indexOf(f.flag.severity));
  expect([...seen].sort((a, b) => a - b)).toEqual(seen);
});

/* ── the WhatsApp artifact ────────────────────────────────────────────── */

const LABELS: PlainTextLabels = {
  title: "Parte diario",
  as_of: "Corte: {fecha} {hora} UTC",
  source: "Fuente del balance: {fuente}",
  demo_notice: "AVISO: registros individuales sinteticos.",
  situation: "Situacion",
  figures: { missing: "Desaparecidos", dead: "Muertos" },
  missing: "Desaparecidos",
  missing_line: "Oficial {oficial}; expedientes abiertos {abiertos}; localizados vivos {vivos}; fallecidos {fallecidos}.",
  gaps: "Brechas",
  gaps_line: "{municipio} ({departamento}) sev {severidad}, cobertura {cobertura}%, {toneladas} t/mil",
  promises: "Compromisos",
  promises_line: "[{estado}] d+{dias}: {texto}",
  fondo: "Fondo",
  fondo_empty: "Sin movimientos.",
  flags: "Banderas",
  flags_empty: "Sin banderas.",
  operation: "Operacion",
  operation_line: "Hogares {hogares}; envios {envios} ({toneladas} t); albergues {ocupacion}/{capacidad}.",
  footer: "Generado por Futuros.",
};

const num = (n: number) => String(n);

test("the plain-text export carries the demo notice and the headline figures", () => {
  const txt = toPlainText(brief, LABELS, num);
  expect(txt).toContain("AVISO: registros individuales sinteticos.");
  expect(txt).toContain("Corte: 2026-08-12 22:00 UTC");
  expect(txt).toContain("Desaparecidos: 496 (+95)");
  expect(txt).toContain("Muertos: 265 (+67)");
  expect(txt.split("\n")[0]).toBe("PARTE DIARIO");
});

test("the plain-text export lists every gap and every tracked commitment", () => {
  const txt = toPlainText(brief, LABELS, num);
  for (const g of brief.gaps) expect(txt).toContain(g.municipality);
  for (const p of brief.promises) expect(txt).toContain(p.quote);
});

test("an unresolved token would be visible rather than silently dropped", () => {
  const txt = toPlainText(brief, { ...LABELS, source: "Fuente: {inexistente}" }, num);
  expect(txt).toContain("{inexistente}");
});

test("empty sections say so instead of printing nothing", () => {
  const quiet = composeBrief({ ...SOURCES, ledger: [], projects: [] }, AS_OF)!;
  const txt = toPlainText(quiet, LABELS, num);
  expect(txt).toContain("Sin movimientos.");
  expect(txt).toContain("Sin banderas.");
});
