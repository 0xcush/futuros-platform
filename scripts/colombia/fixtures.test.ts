/**
 * Foundation invariants for the Colombia fixtures.
 *
 * Eight streams build against these files in parallel and none of them will
 * notice if a figure drifts — the numbers are the pitch, so they get a test.
 * What is asserted here is exactly what a government reviewer would check:
 * the 16 official figures match the address verbatim, the geographic split
 * adds back up to them, no person-level file claims to be real, and the fund
 * ledger's chain actually verifies.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { canonical, entryHash } from "./build-fixture-chain.ts";

const DIR = join(import.meta.dir, "../../public/data/colombia/fixtures");
const load = (f: string) => JSON.parse(readFileSync(join(DIR, f), "utf8"));

/** The balance the President read on 2026-08-12. Do not "fix" these numbers. */
const OFFICIAL = {
  dead: 265, injured: 3494, missing: 496, families_affected: 25872,
  people_affected: 53816, homes_destroyed: 11347, homes_damaged: 53526,
  buildings_collapsed: 140, schools_damaged: 1819, community_centers: 631,
  health_centers: 179, ped_bridges: 1, road_bridges: 20, roads_affected: 203,
  aqueducts: 44, airports: 5,
};

describe("situation-reports", () => {
  const file = load("situation-reports.json");

  test("the Aug-12 report matches the address verbatim", () => {
    const r = file.reports.find((x: any) => x.provenance === "oficial_transcrito");
    expect(r).toBeDefined();
    expect(r.figures).toEqual(OFFICIAL);
    expect(r.citation_id).toBeTruthy();
  });

  test("reconstructed snapshots are labelled and never cited as official", () => {
    for (const r of file.reports) {
      expect(["oficial_transcrito", "reconstruido_demo"]).toContain(r.provenance);
      if (r.provenance === "reconstruido_demo") expect(r.citation_id).toBeUndefined();
    }
  });

  test("every counter is monotonic across the three snapshots except none", () => {
    const sorted = [...file.reports].sort((a: any, b: any) =>
      a.published_at < b.published_at ? -1 : 1);
    for (let i = 1; i < sorted.length; i++) {
      for (const k of Object.keys(OFFICIAL)) {
        expect(sorted[i].figures[k]).toBeGreaterThanOrEqual(sorted[i - 1].figures[k]);
      }
    }
  });
});

describe("affected-zones", () => {
  const zones = load("affected-zones.json").zones;
  const depts = zones.filter((z: any) => !z.municipality_code);
  const munis = zones.filter((z: any) => z.municipality_code);

  test("department figures sum exactly to the national balance", () => {
    // The nine secondary departments (severity 1–2) carry no stats — their
    // damage is not part of the Aug-12 demo split — so the sum stays exact.
    for (const [k, want] of Object.entries(OFFICIAL)) {
      const got = depts.reduce((a: number, z: any) => a + (z.stats?.[k] ?? 0), 0);
      expect([k, got]).toEqual([k, want]);
    }
  });

  test("municipality figures sum exactly to their department", () => {
    for (const d of depts) {
      if (!d.stats) continue; // secondary department: nothing to reconcile against
      const mine = munis.filter((m: any) => m.dept_code === d.dept_code);
      for (const k of Object.keys(OFFICIAL)) {
        const got = mine.reduce((a: number, m: any) => a + (m.stats?.[k] ?? 0), 0);
        expect([d.dept_code, k, got]).toEqual([d.dept_code, k, d.stats[k] ?? 0]);
      }
    }
  });

  test("municipality codes are 5-digit DIVIPOLA prefixed by their department", () => {
    for (const m of munis) {
      expect(m.municipality_code).toMatch(/^\d{5}$/);
      expect(m.municipality_code.slice(0, 2)).toBe(m.dept_code);
    }
  });
});

describe("fondo-ledger", () => {
  const file = load("fondo-ledger.json");

  test("the hash chain verifies end to end", () => {
    let prev = "0".repeat(64);
    file.entries.forEach((e: any, i: number) => {
      expect([i, e.prev_hash]).toEqual([i, prev]);
      expect([i, e.hash]).toEqual([i, entryHash(e, prev)]);
      prev = e.hash;
    });
  });

  test("a single mutated byte breaks the chain at that entry", () => {
    const tampered = JSON.parse(JSON.stringify(file.entries[3]));
    tampered.amount_cop += 1;
    expect(entryHash(tampered, file.entries[3].prev_hash)).not.toBe(file.entries[3].hash);
  });

  test("canonical() is key-order independent", () => {
    expect(canonical({ b: 1, a: [2, { d: 3, c: 4 }] })).toBe(canonical({ a: [2, { c: 4, d: 3 }], b: 1 }));
  });

  test("outbound movements reference a real project", () => {
    const ids = new Set(load("reconstruction-projects.json").projects.map((p: any) => p.project_id));
    for (const e of file.entries) {
      if (e.direction === "out") expect(ids.has(e.project_id)).toBe(true);
    }
  });

  test("the fund never disburses more than it received", () => {
    const sum = (dir: string) => file.entries
      .filter((e: any) => e.direction === dir)
      .reduce((a: number, e: any) => a + e.amount_cop, 0);
    expect(sum("out")).toBeLessThan(sum("in"));
  });
});

describe("demo-data policy", () => {
  const PERSON_LEVEL = ["households.json", "missing-persons.json"];

  test("person-level files are flagged synthetic at the file and the row", () => {
    for (const f of PERSON_LEVEL) {
      const file = load(f);
      expect([f, file.synthetic]).toEqual([f, true]);
      const rows = file.households ?? file.cases;
      for (const r of rows) expect([f, r.synthetic]).toEqual([f, true]);
    }
  });

  test("no person-level record carries a name-shaped field", () => {
    const banned = ["name", "nombre", "full_name", "apellido", "documento", "cedula", "phone", "email", "address", "direccion"];
    for (const f of PERSON_LEVEL) {
      const file = load(f);
      for (const r of file.households ?? file.cases) {
        for (const k of Object.keys(r)) expect([f, k]).not.toEqual([f, banned.find((b) => b === k)]);
      }
    }
  });

  test("every fixture declares synthetic, a count that matches, and a source note", () => {
    const files = [
      "situation-reports.json", "affected-zones.json", "fondo-ledger.json",
      "reconstruction-projects.json", "relief-programs.json", "households.json",
      "missing-persons.json", "shelters.json", "aid-shipments.json",
      "collection-points.json", "promises.json", "citations-colombia.json",
    ];
    for (const f of files) {
      const file = load(f);
      expect([f, typeof file.synthetic]).toEqual([f, "boolean"]);
      expect([f, file.source_note?.length > 40]).toEqual([f, true]);
      const arrayKey = Object.keys(file).find((k) => Array.isArray(file[k]) && k !== "citations")
        ?? "citations";
      expect([f, file[arrayKey].length]).toEqual([f, file.count]);
    }
  });
});

describe("promises", () => {
  const promises = load("promises.json").promises;

  test("every quote is Spanish and marked as a reconstruction", () => {
    for (const p of promises) {
      expect(p.quote_source).toBe("reconstruida_de_traduccion");
      expect(p.quote_es.length).toBeGreaterThan(20);
      expect(p.citation_id).toBeTruthy();
    }
  });

  test("nothing has advanced past 'anunciado' yet", () => {
    for (const p of promises) expect(p.status).toBe("anunciado");
  });

  test("the unsourced transparency line is not quoted anywhere", () => {
    // "cada peso girado quedará expuesto" circulates with the Fondo Milagro but
    // does not appear in this address. It must not enter the corpus as verbatim.
    for (const p of promises) expect(p.quote_es).not.toContain("quedará expuesto");
  });
});
