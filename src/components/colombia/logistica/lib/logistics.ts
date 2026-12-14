import type {
  AffectedZone,
  AidShipment,
  CollectionPoint,
  ColombiaAffectedDeptCode,
  Shelter,
  ZoneSeverity,
} from "@/types/colombia";
import { COLOMBIA_AFFECTED_DEPT_NAMES } from "@/types/colombia";

/**
 * The arithmetic behind «Colombia Un Solo Corazón» — every number the logistics
 * control tower puts on screen is computed here, in plain TypeScript, so the
 * page renders and the test suite asserts the *same* function. A control tower
 * whose totals disagree with its own board is worse than no control tower, so
 * the reconciliation is a test, not a hope.
 *
 * Nothing in this file reads React, fetches, or formats for display: it takes
 * fixture rows in and gives aggregates out. Display formatting (locale-aware)
 * stays in the components.
 */

export const SHIPMENT_CATEGORIES = [
  "alimentos",
  "agua",
  "medicinas",
  "kits",
  "carpas",
  "combustible",
  "equipos",
] as const satisfies readonly AidShipment["category"][];

export const SHIPMENT_MODES = ["aereo", "terrestre", "fluvial"] as const satisfies readonly AidShipment["mode"][];

/** Pipeline order: acopio → tránsito → entregado. The kanban columns read this. */
export const SHIPMENT_STATUSES = ["acopio", "transito", "entregado"] as const satisfies readonly AidShipment["status"][];

export type ShipmentCategory = (typeof SHIPMENT_CATEGORIES)[number];
export type ShipmentMode = (typeof SHIPMENT_MODES)[number];
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

/** DIVIPOLA code of the Cali hub's department. Every corridor passes through it. */
export const HUB_POINT_ID = "PTO-CLO-01";

/* ─── Flow totals ────────────────────────────────────────────────────────── */

export interface FlowTotals {
  count: number;
  /** Sum of `tons`. Shipments measured in units contribute 0 here by design. */
  tons: number;
  /** Sum of `units` (bottles, kits, jerrycans) — never folded into tonnage. */
  units: number;
}

export interface FlowSummary {
  total: FlowTotals;
  byStatus: Record<ShipmentStatus, FlowTotals>;
  byCategory: Record<ShipmentCategory, FlowTotals>;
  byMode: Record<ShipmentMode, FlowTotals>;
}

function emptyTotals(): FlowTotals {
  return { count: 0, tons: 0, units: 0 };
}

function add(into: FlowTotals, s: AidShipment): void {
  into.count += 1;
  into.tons += s.tons ?? 0;
  into.units += s.units ?? 0;
}

function keyedTotals<K extends string>(keys: readonly K[]): Record<K, FlowTotals> {
  return Object.fromEntries(keys.map((k) => [k, emptyTotals()])) as Record<K, FlowTotals>;
}

/**
 * One pass over the shipments producing every breakdown the board shows.
 *
 * The invariant the test pins: each breakdown's parts sum back to `total`.
 * Tonnage and units stay separate all the way through — 12.500 water bottles
 * are not 12,5 tons of food, and a control tower that adds them is lying about
 * what arrived.
 */
export function summarizeFlow(shipments: AidShipment[]): FlowSummary {
  const summary: FlowSummary = {
    total: emptyTotals(),
    byStatus: keyedTotals(SHIPMENT_STATUSES),
    byCategory: keyedTotals(SHIPMENT_CATEGORIES),
    byMode: keyedTotals(SHIPMENT_MODES),
  };
  for (const s of shipments) {
    add(summary.total, s);
    add(summary.byStatus[s.status], s);
    add(summary.byCategory[s.category], s);
    add(summary.byMode[s.mode], s);
  }
  return summary;
}

/** Floating-point tonnage sums drift in the 13th decimal; display rounds to 1. */
export function roundTons(tons: number): number {
  return Math.round(tons * 10) / 10;
}

/* ─── Filtering ──────────────────────────────────────────────────────────── */

export interface ShipmentFilters {
  category: ShipmentCategory | null;
  mode: ShipmentMode | null;
  deptCode: ColombiaAffectedDeptCode | null;
}

export const NO_FILTERS: ShipmentFilters = { category: null, mode: null, deptCode: null };

/**
 * Municipality → the zone row that describes it. Built from affected-zones so
 * a shipment's destination resolves to a department, a severity and a
 * population without the logistics fixture repeating any of it.
 */
export function municipalityIndex(zones: AffectedZone[]): Map<string, AffectedZone> {
  const index = new Map<string, AffectedZone>();
  for (const z of zones) {
    if (z.municipality_code && z.municipality) index.set(z.municipality, z);
  }
  return index;
}

export function shipmentDept(
  shipment: AidShipment,
  index: Map<string, AffectedZone>,
): ColombiaAffectedDeptCode | undefined {
  return index.get(shipment.destination_municipality)?.dept_code;
}

export function filterShipments(
  shipments: AidShipment[],
  filters: ShipmentFilters,
  index: Map<string, AffectedZone>,
): AidShipment[] {
  return shipments.filter((s) => {
    if (filters.category && s.category !== filters.category) return false;
    if (filters.mode && s.mode !== filters.mode) return false;
    if (filters.deptCode && shipmentDept(s, index) !== filters.deptCode) return false;
    return true;
  });
}

/* ─── Partner ledger ─────────────────────────────────────────────────────── */

/**
 * What each named partner actually contributed, per the First Lady's account of
 * the operation (2026-08-12 address). The companies and their roles are REAL;
 * the per-shipment tonnages attributed to them in the fixture are demo data.
 */
export type PartnerKind =
  | "aerolinea"
  | "alimentos"
  | "banco_alimentos"
  | "farmacia"
  | "combustible"
  | "humanitario"
  | "restauracion"
  | "otro";

export const PARTNER_KINDS: Record<string, PartnerKind> = {
  Avianca: "aerolinea",
  "LATAM Airlines": "aerolinea",
  "Tiendas Ara": "alimentos",
  "Supermercados D1": "alimentos",
  "Nestlé y Purina": "alimentos",
  "Banco de Alimentos de Colombia": "banco_alimentos",
  "Fundación Minuto de Dios": "banco_alimentos",
  Farmatodo: "farmacia",
  "Cruz Verde": "farmacia",
  Terpel: "combustible",
  Petromil: "combustible",
  "Cruz Roja Colombiana": "humanitario",
  "McDonald's Colombia": "restauracion",
};

export function partnerKind(partner: string): PartnerKind {
  return PARTNER_KINDS[partner] ?? "otro";
}

export interface PartnerRow {
  partner: string;
  kind: PartnerKind;
  shipments: number;
  tons: number;
  units: number;
  categories: ShipmentCategory[];
  modes: ShipmentMode[];
  /** Distinct destination municipalities reached. */
  destinations: number;
  delivered: number;
}

/** The recognition wall, ordered by tonnage moved and then by name for stability. */
export function partnerLedger(shipments: AidShipment[]): PartnerRow[] {
  const rows = new Map<string, PartnerRow & { _cats: Set<string>; _modes: Set<string>; _dests: Set<string> }>();
  for (const s of shipments) {
    const name = s.partner?.trim();
    if (!name) continue;
    let row = rows.get(name);
    if (!row) {
      row = {
        partner: name,
        kind: partnerKind(name),
        shipments: 0,
        tons: 0,
        units: 0,
        categories: [],
        modes: [],
        destinations: 0,
        delivered: 0,
        _cats: new Set(),
        _modes: new Set(),
        _dests: new Set(),
      };
      rows.set(name, row);
    }
    row.shipments += 1;
    row.tons += s.tons ?? 0;
    row.units += s.units ?? 0;
    if (s.status === "entregado") row.delivered += 1;
    row._cats.add(s.category);
    row._modes.add(s.mode);
    row._dests.add(s.destination_municipality);
  }
  return [...rows.values()]
    .map((r) => ({
      partner: r.partner,
      kind: r.kind,
      shipments: r.shipments,
      tons: r.tons,
      units: r.units,
      categories: SHIPMENT_CATEGORIES.filter((c) => r._cats.has(c)),
      modes: SHIPMENT_MODES.filter((m) => r._modes.has(m)),
      destinations: r._dests.size,
      delivered: r.delivered,
    }))
    .sort((a, b) => b.tons - a.tons || b.shipments - a.shipments || a.partner.localeCompare(b.partner));
}

/* ─── Corridor graph ─────────────────────────────────────────────────────── */

export interface CorridorNode {
  id: string;
  label: string;
  /** City for a point, department for a destination. */
  sublabel: string;
  kind: "origen" | "hub" | "destino";
  /** Outside Colombia — the Miami and New Jersey diaspora points. */
  diaspora: boolean;
  tons: number;
  units: number;
  shipments: number;
}

export interface CorridorLink {
  source: string;
  target: string;
  tons: number;
  shipments: number;
}

export interface CorridorGraph {
  origins: CorridorNode[];
  hub: CorridorNode;
  destinations: CorridorNode[];
  links: CorridorLink[];
  maxLinkTons: number;
}

/**
 * The Cali-hub network as a two-hop graph: collection point → Cali → municipality.
 *
 * Every collection point becomes a node even when it has moved nothing yet —
 * an empty point is an operational fact (staffed, open, unused), and dropping
 * it would quietly overstate how well the network is being used. Shipments that
 * originate at the hub itself skip the first hop.
 */
export function corridorGraph(
  shipments: AidShipment[],
  points: CollectionPoint[],
  zones: AffectedZone[],
  hubPointId: string = HUB_POINT_ID,
): CorridorGraph {
  const index = municipalityIndex(zones);
  const hubPoint = points.find((p) => p.point_id === hubPointId);
  const byName = new Map(points.map((p) => [p.name, p]));

  const node = (p: CollectionPoint, kind: CorridorNode["kind"]): CorridorNode => ({
    id: p.point_id,
    label: p.name,
    sublabel: p.city,
    kind,
    diaspora: p.country !== "Colombia",
    tons: 0,
    units: 0,
    shipments: 0,
  });

  const hub: CorridorNode = hubPoint
    ? node(hubPoint, "hub")
    : { id: hubPointId, label: "Cali", sublabel: "Cali", kind: "hub", diaspora: false, tons: 0, units: 0, shipments: 0 };

  const origins = points.filter((p) => p.point_id !== hubPointId).map((p) => node(p, "origen"));
  const originById = new Map(origins.map((o) => [o.id, o]));

  const destinations = new Map<string, CorridorNode>();
  const links = new Map<string, CorridorLink>();

  const link = (source: string, target: string, s: AidShipment) => {
    const key = `${source}→${target}`;
    let l = links.get(key);
    if (!l) {
      l = { source, target, tons: 0, shipments: 0 };
      links.set(key, l);
    }
    l.tons += s.tons ?? 0;
    l.shipments += 1;
  };

  for (const s of shipments) {
    const origin = byName.get(s.origin_point);
    const destId = `MUN-${s.destination_municipality}`;
    let dest = destinations.get(destId);
    if (!dest) {
      const zone = index.get(s.destination_municipality);
      dest = {
        id: destId,
        label: s.destination_municipality,
        sublabel: zone ? zone.dept_name : "",
        kind: "destino",
        diaspora: false,
        tons: 0,
        units: 0,
        shipments: 0,
      };
      destinations.set(destId, dest);
    }
    dest.tons += s.tons ?? 0;
    dest.units += s.units ?? 0;
    dest.shipments += 1;

    hub.tons += s.tons ?? 0;
    hub.units += s.units ?? 0;
    hub.shipments += 1;

    if (origin && origin.point_id !== hubPointId) {
      const o = originById.get(origin.point_id);
      if (o) {
        o.tons += s.tons ?? 0;
        o.units += s.units ?? 0;
        o.shipments += 1;
        link(o.id, hub.id, s);
      }
    }
    link(hub.id, dest.id, s);
  }

  const linkList = [...links.values()];
  return {
    origins: origins.sort((a, b) => b.tons - a.tons || a.label.localeCompare(b.label)),
    hub,
    destinations: [...destinations.values()].sort((a, b) => b.tons - a.tons || a.label.localeCompare(b.label)),
    links: linkList,
    maxLinkTons: linkList.reduce((m, l) => Math.max(m, l.tons), 0),
  };
}

/* ─── Needs matching ─────────────────────────────────────────────────────── */

/**
 * Demo planning parameters for the need estimate.
 *
 * These are DEMO coefficients, not a humanitarian standard: a real deployment
 * plugs in the UNGRD/Sphere ration tables per municipality and per week. They
 * are stated on the page next to the formula precisely so nobody mistakes them
 * for doctrine — the point of the board is that the rule is visible and
 * arguable, not that these two numbers are right.
 */
export const GAP_PARAMS = {
  /** Kilograms of aid per affected person for the first response window. */
  kg_per_affected_person: 6,
  /** Extra kilograms per person actually living in a shelter. */
  kg_per_sheltered_person: 4,
} as const;

export interface GapRow {
  municipality: string;
  dept_code: ColombiaAffectedDeptCode;
  dept_name: string;
  severity: ZoneSeverity;
  people_affected: number;
  sheltered: number;
  need_tons: number;
  delivered_tons: number;
  in_transit_tons: number;
  gap_tons: number;
  /** delivered / need, 0-1+. `null` when there is no population figure to divide by. */
  coverage: number | null;
  /** False when the municipality has no shipment record at all — «sin envíos». */
  has_shipments: boolean;
}

/**
 * Where the aid is short, ranked by how short it is.
 *
 *   necesidad_t = (personas_afectadas × 6 kg + personas_albergadas × 4 kg) / 1000
 *   entregado_t = Σ toneladas de envíos con estado "entregado"
 *   brecha_t    = max(0, necesidad_t − entregado_t)
 *   cobertura   = entregado_t / necesidad_t
 *
 * Only delivered tonnage counts against the need — in-transit tonnage is
 * reported beside it but does not close a gap until it lands, which is the
 * whole difference between a logistics dashboard and a press release.
 * Municipalities with no population figure are kept with `coverage: null`
 * rather than being scored zero.
 */
export function needsGap(
  zones: AffectedZone[],
  shelters: Shelter[],
  shipments: AidShipment[],
): GapRow[] {
  const sheltered = new Map<string, number>();
  for (const s of shelters) {
    sheltered.set(s.municipality, (sheltered.get(s.municipality) ?? 0) + s.occupancy);
  }

  const delivered = new Map<string, number>();
  const inTransit = new Map<string, number>();
  const seen = new Set<string>();
  for (const s of shipments) {
    const m = s.destination_municipality;
    seen.add(m);
    if (s.status === "entregado") delivered.set(m, (delivered.get(m) ?? 0) + (s.tons ?? 0));
    else if (s.status === "transito") inTransit.set(m, (inTransit.get(m) ?? 0) + (s.tons ?? 0));
  }

  const rows: GapRow[] = [];
  for (const z of zones) {
    if (!z.municipality_code || !z.municipality) continue;
    // No affected-population figure means no need model — skip rather than
    // score a real, hard-hit municipality (El Cairo, Sipí…) as zero-need.
    if (z.stats?.people_affected == null) continue;
    const people = z.stats?.people_affected ?? 0;
    const shelteredHere = sheltered.get(z.municipality) ?? 0;
    const need =
      (people * GAP_PARAMS.kg_per_affected_person + shelteredHere * GAP_PARAMS.kg_per_sheltered_person) / 1000;
    const deliveredTons = delivered.get(z.municipality) ?? 0;
    rows.push({
      municipality: z.municipality,
      dept_code: z.dept_code,
      dept_name: z.dept_name || COLOMBIA_AFFECTED_DEPT_NAMES[z.dept_code],
      severity: z.severity,
      people_affected: people,
      sheltered: shelteredHere,
      need_tons: need,
      delivered_tons: deliveredTons,
      in_transit_tons: inTransit.get(z.municipality) ?? 0,
      gap_tons: Math.max(0, need - deliveredTons),
      coverage: need > 0 ? deliveredTons / need : null,
      has_shipments: seen.has(z.municipality),
    });
  }
  return rows.sort(
    (a, b) => b.gap_tons - a.gap_tons || b.severity - a.severity || a.municipality.localeCompare(b.municipality),
  );
}
