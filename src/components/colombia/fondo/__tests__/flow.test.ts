import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FondoLedgerFile, ReconstructionProjectsFile } from "@/types/colombia";
import { buildFondoFlow, layoutSankey } from "../flow";
import { computeTotals } from "../totals";
import { csvCell, ledgerToCsv, ledgerToJson, LEDGER_CSV_COLUMNS } from "../export";

const ROOT = new URL("../../../../..", import.meta.url).pathname;
const read = <T,>(p: string): T => JSON.parse(readFileSync(join(ROOT, p), "utf8")) as T;

const ledger = read<FondoLedgerFile>("public/data/colombia/fixtures/fondo-ledger.json");
const projects = read<ReconstructionProjectsFile>(
  "public/data/colombia/fixtures/reconstruction-projects.json",
).projects;

describe("layoutSankey", () => {
  test("band height is proportional to value on one shared scale", () => {
    const panel = layoutSankey(
      [
        { id: "a", kind: "type", label: "a", column: 0, value: 75 },
        { id: "b", kind: "type", label: "b", column: 0, value: 25 },
        { id: "c", kind: "fondo", label: "c", column: 1, value: 100 },
      ],
      [
        { source: "a", target: "c", value: 75 },
        { source: "b", target: "c", value: 25 },
      ],
      { width: 200, height: 200, nodeWidth: 10, nodePadding: 0 },
    );
    const h = (id: string) => {
      const n = panel.nodes.find((x) => x.id === id)!;
      return n.y1 - n.y0;
    };
    expect(h("a") / h("b")).toBeCloseTo(3, 5);
    expect(h("c")).toBeCloseTo(h("a") + h("b"), 5);
  });

  test("columns are laid out left to right within the given width", () => {
    const panel = layoutSankey(
      [
        { id: "a", kind: "type", label: "a", column: 0, value: 10 },
        { id: "b", kind: "fondo", label: "b", column: 1, value: 10 },
        { id: "c", kind: "sector", label: "c", column: 2, value: 10 },
      ],
      [
        { source: "a", target: "b", value: 10 },
        { source: "b", target: "c", value: 10 },
      ],
      { width: 300, nodeWidth: 10 },
    );
    expect(panel.nodes.find((n) => n.id === "a")!.x0).toBe(0);
    expect(panel.nodes.find((n) => n.id === "c")!.x1).toBe(300);
    expect(panel.links.every((l) => l.path.startsWith("M"))).toBe(true);
  });

  test("a link to a node that does not exist is dropped, not rendered as NaN", () => {
    const panel = layoutSankey(
      [{ id: "a", kind: "type", label: "a", column: 0, value: 10 }],
      [{ source: "a", target: "ghost", value: 10 }],
    );
    expect(panel.links).toHaveLength(0);
  });

  test("an all-zero graph produces geometry instead of throwing", () => {
    const panel = layoutSankey(
      [{ id: "a", kind: "type", label: "a", column: 0, value: 0 }],
      [],
    );
    expect(panel.nodes[0].y1).toBeGreaterThan(panel.nodes[0].y0);
  });
});

describe("buildFondoFlow over the fixture", () => {
  const flow = buildFondoFlow(ledger.entries, projects, { topProjects: 6 });
  const totals = computeTotals(ledger.entries, projects);

  test("the intake panel conserves the money: sources = fund = girado + sin girar", () => {
    const col = (panel: typeof flow.intake, c: number) =>
      panel.nodes.filter((n) => n.column === c).reduce((a, n) => a + n.value, 0);
    expect(col(flow.intake, 0)).toBe(totals.recaudado_cop);
    expect(col(flow.intake, 1)).toBe(totals.recaudado_cop);
    expect(col(flow.intake, 2)).toBe(totals.recaudado_cop);
  });

  test("the sin-girar node is the unspent balance, and it dominates a 16-day-old fund", () => {
    const sinGirar = flow.intake.nodes.find((n) => n.id === "state:sin_girar")!;
    expect(sinGirar.value).toBe(totals.recaudado_cop - totals.girado_cop);
    expect(sinGirar.value / totals.recaudado_cop).toBeGreaterThan(0.5);
  });

  test("the spend panel is scaled to what was disbursed, and every column sums to it", () => {
    const col = (c: number) =>
      flow.spend.nodes.filter((n) => n.column === c).reduce((a, n) => a + n.value, 0);
    expect(col(0)).toBe(totals.girado_cop);
    expect(col(1)).toBe(totals.girado_cop);
    expect(col(2)).toBe(totals.girado_cop);
  });

  test("projects past the cap fold into `otros` rather than disappearing", () => {
    const small = buildFondoFlow(ledger.entries, projects, { topProjects: 2 });
    const named = small.spend.nodes.filter((n) => n.kind === "project");
    const otros = small.spend.nodes.find((n) => n.id === "project:otros");
    expect(named).toHaveLength(2);
    expect(otros).toBeDefined();
    expect(named.reduce((a, n) => a + n.value, 0) + otros!.value).toBe(totals.girado_cop);
  });

  test("no link references a node the layout did not place", () => {
    for (const panel of [flow.intake, flow.spend]) {
      const ids = new Set(panel.nodes.map((n) => n.id));
      for (const l of panel.links) {
        expect(ids.has(l.source)).toBe(true);
        expect(ids.has(l.target)).toBe(true);
      }
    }
  });
});

describe("open-data export", () => {
  test("CSV has one header plus one row per entry", () => {
    const csv = ledgerToCsv(ledger.entries);
    const lines = csv.split("\n");
    expect(lines[0]).toBe(LEDGER_CSV_COLUMNS.join(","));
    expect(lines).toHaveLength(ledger.entries.length + 1);
  });

  test("CSV carries the hash columns, so the chain is re-verifiable offline", () => {
    expect(LEDGER_CSV_COLUMNS).toContain("hash");
    expect(LEDGER_CSV_COLUMNS).toContain("prev_hash");
    const first = ledgerToCsv(ledger.entries).split("\n")[1];
    expect(first).toContain(ledger.entries[0].hash);
  });

  test("cells containing commas, quotes or newlines are quoted", () => {
    expect(csvCell('Aporte, con coma')).toBe('"Aporte, con coma"');
    expect(csvCell('Dijo "sí"')).toBe('"Dijo ""sí"""');
    expect(csvCell("linea1\nlinea2")).toBe('"linea1\nlinea2"');
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(0)).toBe("0");
  });

  test("JSON export keeps the envelope and re-counts the exported rows", () => {
    const subset = ledger.entries.slice(0, 5);
    const parsed = JSON.parse(ledgerToJson(ledger, subset)) as {
      synthetic: boolean;
      count: number;
      entries: unknown[];
      source_note: string;
    };
    expect(parsed.synthetic).toBe(true);
    expect(parsed.count).toBe(5);
    expect(parsed.entries).toHaveLength(5);
    expect(parsed.source_note.length).toBeGreaterThan(0);
  });
});
