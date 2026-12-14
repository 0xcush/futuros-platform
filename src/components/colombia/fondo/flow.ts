import type {
  CounterpartyType,
  FondoLedgerEntry,
  ProjectSector,
  ReconstructionProject,
} from "@/types/colombia";
import { computeTotals } from "./totals";

/**
 * Sankey layout for the Fondo's money, computed by hand.
 *
 * Two decisions carry the honesty of this diagram:
 *
 * 1. **Band height is pesos, on one scale, inside a panel.** A flow chart that
 *    rescales each column to fill the canvas makes a fund that has disbursed 14%
 *    of what it holds look like a fund that has disbursed all of it.
 *
 * 2. **Two panels, not one.** Because of (1), intake (~2 billones COP) and
 *    spending (~277 mil millones) cannot share a scale without the sector bands
 *    collapsing to a hairline. So the picture is split at the fund: the intake
 *    panel shows where the money came from and how much has not moved yet; the
 *    spending panel re-scales to the disbursed total and shows where that part
 *    went. Each panel prints its own total, so no reader infers a shared scale
 *    that isn't there.
 *
 * Everything below is pure geometry over the fixtures — no d3 import, no layout
 * dependency, and no state. Rendering lives in FlowDiagram.tsx.
 */

export type FlowNodeKind = "type" | "fondo" | "state" | "sector" | "project" | "other";

export interface FlowNodeSpec {
  id: string;
  kind: FlowNodeKind;
  /** Raw label when the node names a data record (a project); else an i18n token. */
  label: string;
  column: number;
  value: number;
  /** Series slot 0-7 for the link color, assigned by the builder. */
  series?: number;
}

export interface FlowLinkSpec {
  source: string;
  target: string;
  value: number;
}

export interface PositionedNode extends FlowNodeSpec {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export interface PositionedLink extends FlowLinkSpec {
  /** Cubic-bezier centerline; the band is drawn as a stroke of `width`. */
  path: string;
  width: number;
  series: number;
}

export interface FlowPanel {
  nodes: PositionedNode[];
  links: PositionedLink[];
  width: number;
  height: number;
  /** Panel total in COP — printed next to the panel so the scale is explicit. */
  total_cop: number;
}

export interface LayoutOptions {
  width: number;
  height: number;
  nodeWidth: number;
  nodePadding: number;
}

const DEFAULTS: LayoutOptions = { width: 720, height: 300, nodeWidth: 10, nodePadding: 12 };

/** Fixed left-to-right order of the contribution classes. Not cosmetic: it is the legend order. */
const TYPE_ORDER: CounterpartyType[] = [
  "nacion",
  "multilateral",
  "internacional",
  "privado",
  "persona",
];

/** Fixed sector order so a color never moves between renders. */
const SECTOR_ORDER: ProjectSector[] = [
  "salud",
  "educacion",
  "vivienda",
  "vias",
  "puentes",
  "acueductos",
  "aeropuertos",
  "comunitario",
];

/**
 * Position nodes and links. Standard sankey scaling: one pixels-per-peso factor,
 * taken from the column that needs the most room once its padding is removed.
 */
export function layoutSankey(
  nodeSpecs: FlowNodeSpec[],
  linkSpecs: FlowLinkSpec[],
  options: Partial<LayoutOptions> = {},
): FlowPanel {
  const { width, height, nodeWidth, nodePadding } = { ...DEFAULTS, ...options };
  const columns = [...new Set(nodeSpecs.map((n) => n.column))].sort((a, b) => a - b);
  const lastColumn = columns[columns.length - 1] ?? 0;

  let ky = Infinity;
  for (const c of columns) {
    const inColumn = nodeSpecs.filter((n) => n.column === c);
    const sum = inColumn.reduce((a, n) => a + n.value, 0);
    if (sum <= 0) continue;
    const usable = height - nodePadding * Math.max(0, inColumn.length - 1);
    ky = Math.min(ky, usable / sum);
  }
  if (!Number.isFinite(ky) || ky <= 0) ky = 0;

  const columnGap = lastColumn > 0 ? (width - nodeWidth) / lastColumn : 0;
  const placed: PositionedNode[] = [];

  for (const c of columns) {
    const inColumn = nodeSpecs.filter((n) => n.column === c);
    const heights = inColumn.map((n) => Math.max(1, n.value * ky));
    const stack = heights.reduce((a, h) => a + h, 0) + nodePadding * (inColumn.length - 1);
    let y = Math.max(0, (height - stack) / 2);
    inColumn.forEach((n, i) => {
      const x0 = c * columnGap;
      placed.push({ ...n, x0, x1: x0 + nodeWidth, y0: y, y1: y + heights[i] });
      y += heights[i] + nodePadding;
    });
  }

  const byId = new Map(placed.map((n) => [n.id, n]));
  const outCursor = new Map<string, number>();
  const inCursor = new Map<string, number>();
  const links: PositionedLink[] = [];

  for (const l of linkSpecs) {
    const s = byId.get(l.source);
    const t = byId.get(l.target);
    if (!s || !t) continue;
    const w = Math.max(1, l.value * ky);
    const so = outCursor.get(s.id) ?? 0;
    const to = inCursor.get(t.id) ?? 0;
    const y0 = s.y0 + so + w / 2;
    const y1 = t.y0 + to + w / 2;
    outCursor.set(s.id, so + w);
    inCursor.set(t.id, to + w);
    const dx = (t.x0 - s.x1) / 2;
    links.push({
      ...l,
      width: w,
      series: s.series ?? 0,
      path: `M${s.x1.toFixed(1)},${y0.toFixed(1)}C${(s.x1 + dx).toFixed(1)},${y0.toFixed(1)} ${(t.x0 - dx).toFixed(1)},${y1.toFixed(1)} ${t.x0.toFixed(1)},${y1.toFixed(1)}`,
    });
  }

  const total = columns.length
    ? Math.max(
        ...columns.map((c) =>
          nodeSpecs.filter((n) => n.column === c).reduce((a, n) => a + n.value, 0),
        ),
      )
    : 0;

  return { nodes: placed, links, width, height, total_cop: total };
}

export interface FondoFlow {
  /** Contribution classes → fund → { girado, sin girar }. Scale: total received. */
  intake: FlowPanel;
  /** Disbursed → sectors → top projects. Scale: total disbursed. */
  spend: FlowPanel;
}

/**
 * Build both panels from the ledger and the project registry.
 *
 * `topProjects` caps the right-hand column; everything past the cap folds into a
 * single "otros proyectos" node rather than being dropped, so the column still
 * sums to the sector total.
 */
export function buildFondoFlow(
  entries: FondoLedgerEntry[],
  projects: ReconstructionProject[],
  options: Partial<LayoutOptions> & { topProjects?: number } = {},
): FondoFlow {
  const topProjects = options.topProjects ?? 6;
  const totals = computeTotals(entries, projects);
  const projectById = new Map(projects.map((p) => [p.project_id, p]));

  /* ── intake panel ── */
  const intakeNodes: FlowNodeSpec[] = [];
  const intakeLinks: FlowLinkSpec[] = [];
  TYPE_ORDER.forEach((type, i) => {
    const value = totals.in_by_type[type];
    if (value <= 0) return;
    intakeNodes.push({ id: `type:${type}`, kind: "type", label: type, column: 0, value, series: i });
    intakeLinks.push({ source: `type:${type}`, target: "fondo", value });
  });
  intakeNodes.push({
    id: "fondo",
    kind: "fondo",
    label: "fondo",
    column: 1,
    value: totals.recaudado_cop,
  });
  const sinGirar = Math.max(0, totals.recaudado_cop - totals.girado_cop);
  if (totals.girado_cop > 0) {
    intakeNodes.push({
      id: "state:girado",
      kind: "state",
      label: "girado",
      column: 2,
      value: totals.girado_cop,
    });
    intakeLinks.push({ source: "fondo", target: "state:girado", value: totals.girado_cop });
  }
  if (sinGirar > 0) {
    intakeNodes.push({
      id: "state:sin_girar",
      kind: "state",
      label: "sin_girar",
      column: 2,
      value: sinGirar,
    });
    intakeLinks.push({ source: "fondo", target: "state:sin_girar", value: sinGirar });
  }

  /* ── spend panel ── */
  const spendNodes: FlowNodeSpec[] = [
    { id: "girado", kind: "state", label: "girado", column: 0, value: totals.girado_cop },
  ];
  const spendLinks: FlowLinkSpec[] = [];

  /** sector → project → cop, so each sector can rank its own projects. */
  const bySector = new Map<ProjectSector, Map<string, number>>();
  for (const e of entries) {
    if (e.direction !== "out") continue;
    const project = e.project_id ? projectById.get(e.project_id) : undefined;
    if (!project) continue;
    const perProject = bySector.get(project.sector) ?? new Map<string, number>();
    perProject.set(e.project_id!, (perProject.get(e.project_id!) ?? 0) + e.amount_cop);
    bySector.set(project.sector, perProject);
  }

  const rankedProjects: Array<{ id: string; name: string; value: number; sector: ProjectSector }> = [];
  SECTOR_ORDER.forEach((sector) => {
    const perProject = bySector.get(sector);
    if (!perProject) return;
    const value = [...perProject.values()].reduce((a, v) => a + v, 0);
    if (value <= 0) return;
    const series = SECTOR_ORDER.indexOf(sector) % 8;
    spendNodes.push({ id: `sector:${sector}`, kind: "sector", label: sector, column: 1, value, series });
    spendLinks.push({ source: "girado", target: `sector:${sector}`, value });
    for (const [projectId, v] of perProject) {
      rankedProjects.push({
        id: projectId,
        name: projectById.get(projectId)?.name ?? projectId,
        value: v,
        sector,
      });
    }
  });

  rankedProjects.sort((a, b) => b.value - a.value);
  const shown = rankedProjects.slice(0, topProjects);
  const rest = rankedProjects.slice(topProjects);
  for (const p of shown) {
    spendNodes.push({
      id: `project:${p.id}`,
      kind: "project",
      label: p.name,
      column: 2,
      value: p.value,
      series: SECTOR_ORDER.indexOf(p.sector) % 8,
    });
    spendLinks.push({ source: `sector:${p.sector}`, target: `project:${p.id}`, value: p.value });
  }
  const restValue = rest.reduce((a, p) => a + p.value, 0);
  if (restValue > 0) {
    spendNodes.push({ id: "project:otros", kind: "other", label: "otros", column: 2, value: restValue });
    // One link per sector keeps the sector's outgoing band equal to its own size.
    const restBySector = new Map<ProjectSector, number>();
    for (const p of rest) restBySector.set(p.sector, (restBySector.get(p.sector) ?? 0) + p.value);
    for (const [sector, value] of restBySector) {
      spendLinks.push({ source: `sector:${sector}`, target: "project:otros", value });
    }
  }

  const geometry = { ...DEFAULTS, ...options };
  return {
    intake: layoutSankey(intakeNodes, intakeLinks, geometry),
    spend: layoutSankey(spendNodes, spendLinks, geometry),
  };
}

export { SECTOR_ORDER, TYPE_ORDER };
