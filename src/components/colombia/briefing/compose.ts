/**
 * El parte diario — composing the presidential brief from the crisis corpus.
 *
 * Pure functions, no React and no fetching, for two reasons: the brief has to be
 * reproducible (the same corpus and the same cutoff always yield the same brief,
 * which is what makes it forwardable), and the composition rules below are the
 * part worth testing. `compose.test.ts` pins every number this file derives.
 *
 * ## The one temporal rule
 *
 * A brief is written "as of" an instant, `asOf`. Everything that carries a real
 * timestamp is filtered to it: the situation snapshot is the latest report at or
 * before `asOf`, and the operational sections read a 24-hour window ending there.
 *
 * What the corpus does NOT timestamp is deliberately left out of that rule and
 * labelled as current state instead: shelter occupancy, the works pipeline and
 * its risk flags are registers with no observation history in the fixtures.
 * Giving them a fake history would be exactly the failure this platform exists
 * to prevent, so the brief says which sections are windowed and which are not.
 */

import type {
  AffectedZone,
  AidShipment,
  DamnificadoHousehold,
  FondoLedgerEntry,
  MissingPersonCase,
  PromiseItem,
  ReconstructionProject,
  RiskFlag,
  Shelter,
  SituationFigures,
  SituationReport,
} from "@/types/colombia";

/** The 24-hour window every timestamped section of the brief reads. */
export const WINDOW_HOURS = 24;

/** A ledger movement below this is routine; above it belongs in the brief. */
export const LEDGER_THRESHOLD_COP = 5_000_000_000;

/** Figures where an increase is bad news. Everything else is infrastructure damage. */
const CASUALTY_KEYS = new Set<keyof SituationFigures>([
  "dead",
  "injured",
  "missing",
  "families_affected",
  "people_affected",
]);

/** The order the President read the balance in, which is the order we print it. */
export const FIGURE_ORDER: (keyof SituationFigures)[] = [
  "missing",
  "dead",
  "injured",
  "families_affected",
  "people_affected",
  "homes_destroyed",
  "homes_damaged",
  "buildings_collapsed",
  "schools_damaged",
  "community_centers",
  "health_centers",
  "roads_affected",
  "road_bridges",
  "ped_bridges",
  "aqueducts",
  "airports",
];

export interface FigureDelta {
  key: keyof SituationFigures;
  value: number;
  /** Change since the previous snapshot; null when there is no previous one. */
  delta: number | null;
  /** True when a rise in this figure is bad news (casualties, not infrastructure). */
  casualty: boolean;
}

export interface GapRow {
  municipality_code: string;
  municipality: string;
  dept_name: string;
  severity: number;
  people_affected: number;
  homes_destroyed: number;
  /** Shelter places registered in the municipality. Null when none is registered. */
  shelter_capacity: number | null;
  shelter_occupancy: number | null;
  /** Shelter places per 100 affected people. Null when no shelter is registered. */
  coverage_pct: number | null;
  /** Tons delivered to the municipality within the window. */
  delivered_tons: number;
  /** Tons delivered per 1,000 affected people. */
  tons_per_1k: number;
  /** Mean of the three ranks below. Lower is worse off. */
  gap_score: number;
  rank_severity: number;
  rank_coverage: number;
  rank_aid: number;
}

export interface MissingProgress {
  /** The official count, real and citable. */
  official_missing: number;
  /** Synthetic caseload: still open at the cutoff. */
  open_cases: number;
  located_alive_window: number;
  confirmed_dead_window: number;
  resolved_total: number;
}

export interface PromiseRow {
  promise_id: string;
  quote: string;
  category: string;
  status: string;
  days_since: number;
  /** True when the announcement itself falls inside the window. */
  announced_in_window: boolean;
  metric?: { label: string; current: number; target: number; unit: string };
}

export interface LedgerMove {
  id: string;
  ts: string;
  direction: "in" | "out";
  amount_cop: number;
  counterparty: string;
  description: string;
  project_id?: string;
}

export interface FlagRow {
  project_id: string;
  project_name: string;
  municipality?: string;
  flag: RiskFlag;
}

export interface DailyBrief {
  /** The instant the brief is written as of. */
  as_of: string;
  /** The snapshot the KPI section reads. */
  report: SituationReport;
  previous?: SituationReport;
  figures: FigureDelta[];
  missing: MissingProgress;
  gaps: GapRow[];
  promises: PromiseRow[];
  ledger: LedgerMove[];
  ledger_in_cop: number;
  ledger_out_cop: number;
  flags: FlagRow[];
  households_registered_window: number;
  households_total: number;
  shipments_delivered_window: number;
  tons_delivered_window: number;
  shelter_capacity: number;
  shelter_occupancy: number;
}

export interface BriefSources {
  reports: SituationReport[];
  zones: AffectedZone[];
  shelters: Shelter[];
  shipments: AidShipment[];
  households: DamnificadoHousehold[];
  cases: MissingPersonCase[];
  promises: PromiseItem[];
  ledger: FondoLedgerEntry[];
  projects: ReconstructionProject[];
}

/* ── time helpers ─────────────────────────────────────────────────────── */

const ms = (iso: string | undefined): number => (iso ? Date.parse(iso) : NaN);

/** Reports sorted newest first. */
export function sortedReports(reports: SituationReport[]): SituationReport[] {
  return [...reports].sort((a, b) => ms(b.published_at) - ms(a.published_at));
}

/** The latest report at or before `asOf`; the earliest one if `asOf` predates all. */
export function reportAsOf(reports: SituationReport[], asOf: string): SituationReport | undefined {
  const sorted = sortedReports(reports);
  const cutoff = ms(asOf);
  return sorted.find((r) => ms(r.published_at) <= cutoff) ?? sorted[sorted.length - 1];
}

/** Default cutoff: the newest official balance, which is what dates the brief. */
export function defaultAsOf(reports: SituationReport[]): string {
  return sortedReports(reports)[0]?.published_at ?? new Date().toISOString();
}

function inWindow(iso: string | undefined, asOf: string, hours = WINDOW_HOURS): boolean {
  const t = ms(iso);
  if (!Number.isFinite(t)) return false;
  const end = ms(asOf);
  return t <= end && t > end - hours * 3_600_000;
}

const atOrBefore = (iso: string | undefined, asOf: string): boolean => ms(iso) <= ms(asOf);

/** Whole days between an announcement date and the cutoff, never negative. */
export function daysSince(announced: string, asOf: string): number {
  const d = Math.floor((ms(asOf) - ms(`${announced}T00:00:00Z`)) / 86_400_000);
  return Number.isFinite(d) ? Math.max(0, d) : 0;
}

/* ── sections ─────────────────────────────────────────────────────────── */

export function figureDeltas(report: SituationReport, previous?: SituationReport): FigureDelta[] {
  return FIGURE_ORDER.map((key) => ({
    key,
    value: report.figures[key],
    delta: previous ? report.figures[key] - previous.figures[key] : null,
    casualty: CASUALTY_KEYS.has(key),
  }));
}

export function missingProgress(
  cases: MissingPersonCase[],
  officialMissing: number,
  asOf: string,
): MissingProgress {
  const known = cases.filter((c) => atOrBefore(c.reported_at, asOf));
  // A case resolved after the cutoff is still open as of the cutoff: the brief
  // must never report an outcome the reader could not have known yet.
  const resolvedByCutoff = known.filter((c) => c.resolved_at && atOrBefore(c.resolved_at, asOf));
  const resolvedInWindow = known.filter((c) => inWindow(c.resolved_at, asOf));
  return {
    official_missing: officialMissing,
    open_cases: known.length - resolvedByCutoff.length,
    located_alive_window: resolvedInWindow.filter((c) => c.status === "localizado_vivo").length,
    confirmed_dead_window: resolvedInWindow.filter((c) => c.status === "confirmado_fallecido").length,
    resolved_total: resolvedByCutoff.length,
  };
}

/**
 * The three worst-served municipalities.
 *
 * Rank-averaged rather than weighted, on purpose: a weighted index over severity,
 * shelter places and tons would need unit conversions the corpus does not support
 * (a destroyed home is not a shelter bed), and every weight would be invented.
 * Three ordinal ranks need no conversion and no constants, so the whole formula
 * fits on the page: worst severity, worst shelter coverage, least aid delivered,
 * averaged. Ties break by municipality code so the output is deterministic.
 */
export function topGaps(
  zones: AffectedZone[],
  shelters: Shelter[],
  shipments: AidShipment[],
  asOf: string,
  limit = 3,
): GapRow[] {
  const municipalities = zones.filter((z) => z.municipality_code && z.municipality);
  if (!municipalities.length) return [];

  const shelterBy = new Map<string, { capacity: number; occupancy: number }>();
  for (const s of shelters) {
    const cur = shelterBy.get(s.municipality) ?? { capacity: 0, occupancy: 0 };
    shelterBy.set(s.municipality, {
      capacity: cur.capacity + s.capacity,
      occupancy: cur.occupancy + s.occupancy,
    });
  }

  const tonsBy = new Map<string, number>();
  for (const sh of shipments) {
    if (sh.status !== "entregado" || !atOrBefore(sh.ts, asOf)) continue;
    tonsBy.set(sh.destination_municipality, (tonsBy.get(sh.destination_municipality) ?? 0) + (sh.tons ?? 0));
  }

  const rows = municipalities.map((z) => {
    const people = z.stats?.people_affected ?? 0;
    const shelter = shelterBy.get(z.municipality!);
    const tons = tonsBy.get(z.municipality!) ?? 0;
    return {
      municipality_code: z.municipality_code!,
      municipality: z.municipality!,
      dept_name: z.dept_name,
      severity: z.severity,
      people_affected: people,
      homes_destroyed: z.stats?.homes_destroyed ?? 0,
      shelter_capacity: shelter ? shelter.capacity : null,
      shelter_occupancy: shelter ? shelter.occupancy : null,
      coverage_pct: shelter && people > 0 ? round1((shelter.capacity / people) * 100) : null,
      delivered_tons: round1(tons),
      tons_per_1k: people > 0 ? round1(tons / (people / 1000)) : 0,
    };
  });

  // Rank 1 = worst off on that dimension. `worst` maps a row to a number that
  // sorts ASCENDING into worst-first order, so every dimension uses one code
  // path and ties always break on the municipality code (deterministic output).
  type Row = (typeof rows)[number];
  const rankMap = (worst: (r: Row) => number): Map<string, number> =>
    new Map(
      [...rows]
        .sort((a, b) => worst(a) - worst(b) || a.municipality_code.localeCompare(b.municipality_code))
        .map((r, i) => [r.municipality_code, i + 1]),
    );

  const sevRank = rankMap((r) => -r.severity);
  // No registered shelter sorts ahead of 0% coverage: the absence IS the finding.
  const covRank = rankMap((r) => (r.coverage_pct == null ? -1 : r.coverage_pct));
  const aidRank = rankMap((r) => r.tons_per_1k);

  return rows
    .map((r) => {
      const rank_severity = sevRank.get(r.municipality_code)!;
      const rank_coverage = covRank.get(r.municipality_code)!;
      const rank_aid = aidRank.get(r.municipality_code)!;
      return {
        ...r,
        rank_severity,
        rank_coverage,
        rank_aid,
        gap_score: round1((rank_severity + rank_coverage + rank_aid) / 3),
      };
    })
    .sort((a, b) => a.gap_score - b.gap_score || a.municipality_code.localeCompare(b.municipality_code))
    .slice(0, limit);
}

export function promiseRows(promises: PromiseItem[], asOf: string): PromiseRow[] {
  return promises
    .filter((p) => atOrBefore(`${p.announced_at}T00:00:00Z`, asOf))
    .map((p) => {
      const { quote_es: quote, metric } = p;
      return {
        promise_id: p.promise_id,
        quote,
        category: p.category,
        status: p.status,
        days_since: daysSince(p.announced_at, asOf),
        announced_in_window: inWindow(`${p.announced_at}T12:00:00Z`, asOf),
        metric: metric
          ? { label: metric.label_es, current: metric.current, target: metric.target, unit: metric.unit }
          : undefined,
      };
    })
    .sort((a, b) => a.days_since - b.days_since || a.promise_id.localeCompare(b.promise_id));
}

export function ledgerMoves(
  entries: FondoLedgerEntry[],
  asOf: string,
  threshold = LEDGER_THRESHOLD_COP,
): LedgerMove[] {
  return entries
    .filter((e) => inWindow(e.ts, asOf) && e.amount_cop >= threshold)
    .sort((a, b) => b.amount_cop - a.amount_cop)
    .map((e) => ({
      id: e.id,
      ts: e.ts,
      direction: e.direction,
      amount_cop: e.amount_cop,
      counterparty: e.counterparty,
      description: e.description,
      project_id: e.project_id,
    }));
}

/**
 * Every open risk flag in the works portfolio.
 *
 * Not windowed: a flag is a property of the record and the fixtures carry no
 * date for when it was raised, so the brief prints it as current state and says
 * so, rather than inventing a "new today" it cannot know.
 */
export function openFlags(projects: ReconstructionProject[]): FlagRow[] {
  const severityRank = { critical: 0, warn: 1, info: 2 } as const;
  const rows: FlagRow[] = [];
  for (const p of projects) {
    for (const flag of p.flags ?? []) {
      rows.push({ project_id: p.project_id, project_name: p.name, municipality: p.municipality, flag });
    }
  }
  return rows.sort(
    (a, b) =>
      severityRank[a.flag.severity] - severityRank[b.flag.severity] ||
      a.project_id.localeCompare(b.project_id),
  );
}

/* ── the whole brief ──────────────────────────────────────────────────── */

export function composeBrief(sources: BriefSources, asOf: string): DailyBrief | null {
  const report = reportAsOf(sources.reports, asOf);
  if (!report) return null;
  const sorted = sortedReports(sources.reports);
  const idx = sorted.findIndex((r) => r.report_id === report.report_id);
  const previous = idx >= 0 ? sorted[idx + 1] : undefined;

  const moves = ledgerMoves(sources.ledger, asOf);
  const deliveredWindow = sources.shipments.filter((s) => s.status === "entregado" && inWindow(s.ts, asOf));

  return {
    as_of: asOf,
    report,
    previous,
    figures: figureDeltas(report, previous),
    missing: missingProgress(sources.cases, report.figures.missing, asOf),
    gaps: topGaps(sources.zones, sources.shelters, sources.shipments, asOf),
    promises: promiseRows(sources.promises, asOf),
    ledger: moves,
    ledger_in_cop: moves.filter((m) => m.direction === "in").reduce((a, m) => a + m.amount_cop, 0),
    ledger_out_cop: moves.filter((m) => m.direction === "out").reduce((a, m) => a + m.amount_cop, 0),
    flags: openFlags(sources.projects),
    households_registered_window: sources.households.filter((h) => inWindow(h.registered_at, asOf)).length,
    households_total: sources.households.filter((h) => atOrBefore(h.registered_at, asOf)).length,
    shipments_delivered_window: deliveredWindow.length,
    tons_delivered_window: round1(deliveredWindow.reduce((a, s) => a + (s.tons ?? 0), 0)),
    shelter_capacity: sources.shelters.reduce((a, s) => a + s.capacity, 0),
    shelter_occupancy: sources.shelters.reduce((a, s) => a + s.occupancy, 0),
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/* ── the WhatsApp artifact ────────────────────────────────────────────── */

/**
 * Labels the plain-text export needs. They come from the page's i18n namespace
 * so the exported brief is trilingual like everything else, rather than a
 * Spanish string frozen into a .ts file.
 */
export interface PlainTextLabels {
  title: string;
  as_of: string;
  source: string;
  demo_notice: string;
  situation: string;
  figures: Record<string, string>;
  missing: string;
  missing_line: string;
  gaps: string;
  gaps_line: string;
  promises: string;
  promises_line: string;
  fondo: string;
  fondo_empty: string;
  flags: string;
  flags_empty: string;
  operation: string;
  operation_line: string;
  footer: string;
}

/** `{tokens}` in a label, filled from a flat record. */
function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => (values[k] !== undefined ? String(values[k]) : `{${k}}`));
}

/**
 * The brief as plain text, ready to paste into WhatsApp.
 *
 * This is not a fallback for the HTML: a Colombian government brief travels
 * through WhatsApp and gets forwarded from there, so the text version is the
 * artifact that actually circulates. It carries the demo notice in its second
 * line, because a forwarded message loses every banner the page had.
 */
export function toPlainText(brief: DailyBrief, labels: PlainTextLabels, num: (n: number) => string): string {
  const L: string[] = [];
  const signed = (d: number | null): string => (d == null ? "" : d > 0 ? ` (+${num(d)})` : d < 0 ? ` (${num(d)})` : " (=)");

  L.push(labels.title.toUpperCase());
  L.push(fill(labels.as_of, { fecha: brief.as_of.slice(0, 10), hora: brief.as_of.slice(11, 16) }));
  L.push(fill(labels.source, { fuente: brief.report.source }));
  L.push("");
  L.push(labels.demo_notice);
  L.push("");

  L.push(`* ${labels.situation.toUpperCase()}`);
  for (const f of brief.figures) {
    L.push(`  - ${labels.figures[f.key] ?? f.key}: ${num(f.value)}${signed(f.delta)}`);
  }
  L.push("");

  L.push(`* ${labels.missing.toUpperCase()}`);
  L.push(
    `  ${fill(labels.missing_line, {
      oficial: num(brief.missing.official_missing),
      abiertos: num(brief.missing.open_cases),
      vivos: num(brief.missing.located_alive_window),
      fallecidos: num(brief.missing.confirmed_dead_window),
    })}`,
  );
  L.push("");

  L.push(`* ${labels.gaps.toUpperCase()}`);
  for (const g of brief.gaps) {
    L.push(
      `  - ${fill(labels.gaps_line, {
        municipio: g.municipality,
        departamento: g.dept_name,
        severidad: g.severity,
        cobertura: g.coverage_pct == null ? "0" : num(g.coverage_pct),
        toneladas: num(g.tons_per_1k),
      })}`,
    );
  }
  L.push("");

  L.push(`* ${labels.promises.toUpperCase()}`);
  for (const p of brief.promises) {
    L.push(`  - ${fill(labels.promises_line, { estado: p.status, dias: p.days_since, texto: p.quote })}`);
  }
  L.push("");

  L.push(`* ${labels.fondo.toUpperCase()}`);
  if (!brief.ledger.length) L.push(`  ${labels.fondo_empty}`);
  for (const m of brief.ledger) {
    L.push(`  - ${m.direction === "in" ? "+" : "-"} ${num(m.amount_cop)} COP · ${m.counterparty}`);
  }
  L.push("");

  L.push(`* ${labels.flags.toUpperCase()}`);
  if (!brief.flags.length) L.push(`  ${labels.flags_empty}`);
  for (const f of brief.flags) {
    L.push(`  - [${f.flag.severity}] ${f.flag.label_es} · ${f.project_name}`);
  }
  L.push("");

  L.push(`* ${labels.operation.toUpperCase()}`);
  L.push(
    `  ${fill(labels.operation_line, {
      hogares: num(brief.households_registered_window),
      envios: num(brief.shipments_delivered_window),
      toneladas: num(brief.tons_delivered_window),
      ocupacion: num(brief.shelter_occupancy),
      capacidad: num(brief.shelter_capacity),
    })}`,
  );
  L.push("");
  L.push(labels.footer);

  return L.join("\n");
}
