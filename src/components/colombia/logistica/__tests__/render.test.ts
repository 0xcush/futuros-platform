import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  AffectedZonesFile,
  AidShipmentsFile,
  CollectionPointsFile,
  SheltersFile,
} from "@/types/colombia";
import { FlowBoard } from "../FlowBoard";
import { PipelineKanban } from "../PipelineKanban";
import { CorridorView } from "../CorridorView";
import { NeedsMatchBoard } from "../NeedsMatchBoard";
import { PartnerLedger } from "../PartnerLedger";
import { summarizeFlow } from "../lib/logistics";

/**
 * Smoke renders of the logistics panels against the real fixtures.
 *
 * `bun run build` proves the modules compile; it does not prove they render.
 * These assertions catch the failure the build cannot see — a d3 layout that
 * emits no path, a table that drops rows, a corridor that silently hides the
 * collection points with no movement.
 *
 * Written with createElement rather than JSX because tsconfig's `exclude` only
 * covers `**\/*.test.ts`; a `.tsx` test would be typechecked without bun's test
 * types and break `bun run typecheck` for everyone.
 *
 * CollectionPointsPanel is deliberately absent: it links to a sibling surface's
 * route through <Link/>, which needs a live router context that this level of
 * test has no business standing up. No provider is mounted here either, so
 * `t()` returns raw keys and citation markers render unresolved — this asserts
 * structure and numbers, not copy.
 */

const FIXTURES = join(import.meta.dir, "../../../../../public/data/colombia/fixtures");
const read = <T>(name: string): T => JSON.parse(readFileSync(join(FIXTURES, name), "utf8")) as T;

const shipments = read<AidShipmentsFile>("aid-shipments.json").shipments;
const points = read<CollectionPointsFile>("collection-points.json").points;
const zones = read<AffectedZonesFile>("affected-zones.json").zones;
const shelters = read<SheltersFile>("shelters.json").shelters;

describe("logistics panels render", () => {
  test("flow board shows the announced figures and the logged totals", () => {
    const html = renderToStaticMarkup(
      createElement(FlowBoard, { summary: summarizeFlow(shipments) }),
    );
    // Spanish groups from five digits up, so 1500 carries no separator and
    // 120000 does. Both come out of Intl with the reader's language.
    expect(html).toContain("1500 t");
    expect(html).toContain("120.000 L");
    expect(html).toContain("150 t");
    // The demo pipeline total, distinct from the announced tonnage above it.
    expect(html).toContain("1468,2 t");
  });

  test("kanban renders every shipment card exactly once", () => {
    const html = renderToStaticMarkup(createElement(PipelineKanban, { shipments, zones }));
    for (const s of shipments) expect(html.split(s.shipment_id).length - 1).toBe(1);
  });

  test("corridor draws a node for every collection point and a path for every link", () => {
    const html = renderToStaticMarkup(createElement(CorridorView, { shipments, points, zones }));
    for (const p of points) expect(html).toContain(p.city);
    // 18 origins + hub + 29 destinations, and one <path> per corridor link.
    expect((html.match(/<rect/g) ?? []).length).toBe(48);
    expect((html.match(/<path/g) ?? []).length).toBe(41);
  });

  test("gap board leads with the most under-served municipality and prints its formula", () => {
    const html = renderToStaticMarkup(
      createElement(NeedsMatchBoard, { zones, shelters, shipments }),
    );
    expect(html).toContain("necesidad_t");
    const first = html.indexOf("Anserma");
    const second = html.indexOf("Mistrató");
    expect(first).toBeGreaterThan(-1);
    expect(first).toBeLessThan(second);
  });

  test("municipalities without a population figure appear as explicit no-data rows, after the ranking", () => {
    const html = renderToStaticMarkup(
      createElement(NeedsMatchBoard, { zones, shelters, shipments }),
    );
    // Enrichment rows carry no people_affected: they must be present
    // but unranked/unscored ("sin datos"), never scored as fully served.
    const ranked = html.indexOf("Anserma");
    for (const name of ["El Cairo", "Sipí", "San José del Palmar"]) {
      const at = html.indexOf(name);
      expect([name, at]).not.toEqual([name, -1]);
      expect([name, at > ranked]).toEqual([name, true]);
    }
    expect(html).toContain("colombia.logistica.gap.no_data");
  });

  test("partner ledger lists every named partner", () => {
    const html = renderToStaticMarkup(createElement(PartnerLedger, { shipments }));
    for (const partner of new Set(shipments.map((s) => s.partner))) {
      // React escapes apostrophes (McDonald's) in the static markup.
      expect(html).toContain((partner as string).replace(/'/g, "&#x27;"));
    }
  });

  test("a partner that moved only units shows no tonnage rather than a zero", () => {
    const html = renderToStaticMarkup(createElement(PartnerLedger, { shipments }));
    const row = html.slice(html.indexOf("Cruz Verde"));
    expect(row).not.toContain(">0<");
  });
});
