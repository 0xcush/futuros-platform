import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  AffectedZonesFile,
  AidShipmentsFile,
  CollectionPointsFile,
  SheltersFile,
} from "@/types/colombia";
import {
  NO_FILTERS,
  SHIPMENT_CATEGORIES,
  SHIPMENT_MODES,
  SHIPMENT_STATUSES,
  corridorGraph,
  filterShipments,
  municipalityIndex,
  needsGap,
  partnerLedger,
  summarizeFlow,
} from "../lib/logistics";

const FIXTURES = join(import.meta.dir, "../../../../../public/data/colombia/fixtures");
const read = <T>(name: string): T => JSON.parse(readFileSync(join(FIXTURES, name), "utf8")) as T;

const shipments = read<AidShipmentsFile>("aid-shipments.json").shipments;
const points = read<CollectionPointsFile>("collection-points.json").points;
const zones = read<AffectedZonesFile>("affected-zones.json").zones;
const shelters = read<SheltersFile>("shelters.json").shelters;

const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);

describe("summarizeFlow", () => {
  const summary = summarizeFlow(shipments);

  test("every breakdown sums back to the total", () => {
    expect(summary.total.count).toBe(shipments.length);
    for (const breakdown of [summary.byStatus, summary.byCategory, summary.byMode]) {
      const parts = Object.values(breakdown);
      expect(parts.reduce((a, p) => a + p.count, 0)).toBe(summary.total.count);
      close(
        parts.reduce((a, p) => a + p.tons, 0),
        summary.total.tons,
      );
      close(
        parts.reduce((a, p) => a + p.units, 0),
        summary.total.units,
      );
    }
  });

  test("the kanban columns reconcile with the flow board", () => {
    // What the board claims per column must equal what the column actually holds:
    // the reconciliation the whole page rests on.
    for (const status of SHIPMENT_STATUSES) {
      const column = shipments.filter((s) => s.status === status);
      expect(summary.byStatus[status].count).toBe(column.length);
      close(
        summary.byStatus[status].tons,
        column.reduce((a, s) => a + (s.tons ?? 0), 0),
      );
    }
  });

  test("units are never folded into tonnage", () => {
    // Water and fuel move in units only; adding them to tonnage would overstate
    // delivered weight by an order of magnitude.
    close(summary.byCategory.agua.tons, 0);
    expect(summary.byCategory.agua.units).toBeGreaterThan(0);
    close(summary.byCategory.combustible.tons, 0);
    expect(summary.byCategory.combustible.units).toBeGreaterThan(0);
  });
});

describe("filterShipments", () => {
  const index = municipalityIndex(zones);

  test("no filters is the identity", () => {
    expect(filterShipments(shipments, NO_FILTERS, index).length).toBe(shipments.length);
  });

  test("a filtered board still reconciles", () => {
    for (const category of SHIPMENT_CATEGORIES) {
      const subset = filterShipments(shipments, { ...NO_FILTERS, category }, index);
      const summary = summarizeFlow(subset);
      expect(summary.total.count).toBe(subset.length);
      expect(subset.every((s) => s.category === category)).toBe(true);
      close(
        SHIPMENT_STATUSES.reduce((a, s) => a + summary.byStatus[s].tons, 0),
        summary.total.tons,
      );
    }
  });

  test("department filtering resolves through the destination municipality", () => {
    const risaralda = filterShipments(shipments, { ...NO_FILTERS, deptCode: "66" }, index);
    expect(risaralda.length).toBeGreaterThan(0);
    expect(risaralda.every((s) => index.get(s.destination_municipality)?.dept_code === "66")).toBe(true);
  });

  test("every destination in the shipment log is a known affected municipality", () => {
    for (const s of shipments) expect(index.has(s.destination_municipality)).toBe(true);
  });
});

describe("corridorGraph", () => {
  const graph = corridorGraph(shipments, points, zones);

  test("renders every collection point, including the ones that have moved nothing", () => {
    expect(graph.origins.length + 1).toBe(points.length);
    const ids = new Set([...graph.origins.map((o) => o.id), graph.hub.id]);
    for (const p of points) expect(ids.has(p.point_id)).toBe(true);
    expect(graph.origins.some((o) => o.shipments === 0)).toBe(true);
  });

  test("the hub carries the whole operation", () => {
    const total = summarizeFlow(shipments).total;
    close(graph.hub.tons, total.tons);
    expect(graph.hub.shipments).toBe(total.count);
    close(
      graph.destinations.reduce((a, d) => a + d.tons, 0),
      total.tons,
    );
  });

  test("inbound link weight equals the tonnage of the shipments that left each point", () => {
    for (const origin of graph.origins) {
      const own = shipments.filter((s) => s.origin_point === origin.label);
      const link = graph.links.find((l) => l.source === origin.id && l.target === graph.hub.id);
      if (own.length === 0) {
        expect(link).toBeUndefined();
        continue;
      }
      close(link?.tons ?? -1, own.reduce((a, s) => a + (s.tons ?? 0), 0));
    }
  });

  test("diaspora points are marked", () => {
    const diaspora = graph.origins.filter((o) => o.diaspora);
    expect(diaspora.length).toBe(points.filter((p) => p.country !== "Colombia").length);
  });
});

describe("needsGap", () => {
  const rows = needsGap(zones, shelters, shipments);

  test("covers every affected municipality with a population figure, and only municipalities", () => {
    // Municipalities without a people_affected stat (the enrichment
    // rows: El Cairo, Sipí, San José del Palmar…) have no need denominator and
    // are deliberately excluded rather than scored as zero-need.
    expect(rows.length).toBe(
      zones.filter((z) => z.municipality_code && z.stats?.people_affected != null).length,
    );
  });

  test("ranks the most under-served municipality first", () => {
    // Deterministic over the fixture: Anserma (Caldas) has the largest unmet
    // tonnage — shipments logged, none of them delivered yet.
    expect(rows[0].municipality).toBe("Anserma");
    expect(rows[0].delivered_tons).toBe(0);
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i - 1].gap_tons).toBeGreaterThanOrEqual(rows[i].gap_tons);
    }
  });

  test("only delivered tonnage closes a gap", () => {
    const mistrato = rows.find((r) => r.municipality === "Mistrató");
    expect(mistrato).toBeDefined();
    close(
      mistrato!.delivered_tons,
      shipments
        .filter((s) => s.destination_municipality === "Mistrató" && s.status === "entregado")
        .reduce((a, s) => a + (s.tons ?? 0), 0),
    );
    close(mistrato!.gap_tons, Math.max(0, mistrato!.need_tons - mistrato!.delivered_tons));
  });

  test("municipalities with no shipment at all are flagged, not scored zero-need", () => {
    const untouched = rows.filter((r) => !r.has_shipments);
    expect(untouched.length).toBeGreaterThan(0);
    for (const r of untouched) {
      expect(r.delivered_tons).toBe(0);
      expect(r.gap_tons).toBeGreaterThan(0);
    }
  });
});

describe("partnerLedger", () => {
  const rows = partnerLedger(shipments);

  test("accounts for every shipment exactly once", () => {
    const total = summarizeFlow(shipments).total;
    expect(rows.reduce((a, r) => a + r.shipments, 0)).toBe(total.count);
    close(
      rows.reduce((a, r) => a + r.tons, 0),
      total.tons,
    );
  });

  test("is ordered by tonnage and classifies the named partners", () => {
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1].tons).toBeGreaterThanOrEqual(rows[i].tons);
    expect(rows.find((r) => r.partner === "Avianca")?.kind).toBe("aerolinea");
    expect(rows.find((r) => r.partner === "Farmatodo")?.kind).toBe("farmacia");
    expect(rows.every((r) => r.modes.every((m) => SHIPMENT_MODES.includes(m)))).toBe(true);
  });
});
