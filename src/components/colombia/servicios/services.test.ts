/**
 * Invariants of the restoration board.
 *
 * Three claims the page makes that a test must hold: the status enum is
 * closed (`sin_datos` is a value, not a fallthrough), the per-sector
 * aggregation adds back up, and every non-sin_datos entry carries at least
 * one citation that actually exists in citations-real.json. The baked file is
 * tested directly — the ingest script is curated transcription, so drift in
 * the artifact is exactly what would slip through review.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SERVICE_SCOPES,
  SERVICE_SECTORS,
  SERVICE_STATUSES,
  honestyMeter,
  statusVar,
  summarizeAll,
  summarizeSector,
  type ServiceStatusEntry,
  type ServicesStatusFile,
} from "./services";

const REAL = join(import.meta.dir, "../../../../public/data/colombia/real");
const file = JSON.parse(readFileSync(join(REAL, "services-status.json"), "utf8")) as ServicesStatusFile;
const citations = JSON.parse(readFileSync(join(REAL, "..", "citations-real.json"), "utf8")) as {
  citations: Array<{ id: string }>;
};
const knownCitations = new Set(citations.citations.map((c) => c.id));

describe("services-status.json — enum integrity", () => {
  test("file has rows and a real-data envelope", () => {
    expect(file.synthetic).toBe(false);
    expect(file.count).toBe(file.services.length);
    expect(file.services.length).toBeGreaterThan(0);
  });

  test("every row's sector, scope and status come from the closed enums", () => {
    for (const e of file.services) {
      expect(SERVICE_SECTORS).toContain(e.sector);
      expect(SERVICE_SCOPES).toContain(e.scope);
      expect(SERVICE_STATUSES).toContain(e.status);
    }
  });

  test("asset ids are unique", () => {
    const ids = file.services.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("pct is bounded and always declares its axis", () => {
    for (const e of file.services) {
      if (e.pct != null) {
        expect(e.pct).toBeGreaterThanOrEqual(0);
        expect(e.pct).toBeLessThanOrEqual(100);
        expect(["restaurado", "afectado_pico"]).toContain(e.pct_kind);
      }
    }
  });
});

describe("services-status.json — provenance", () => {
  test("every non-sin_datos entry has at least one citation, and it resolves", () => {
    for (const e of file.services) {
      if (e.status === "sin_datos") continue;
      expect(e.citations.length).toBeGreaterThanOrEqual(1);
      for (const id of e.citations) expect(knownCitations.has(id)).toBe(true);
    }
  });

  test("sin_datos rows make no numeric claim and cite nothing", () => {
    for (const e of file.services) {
      if (e.status !== "sin_datos") continue;
      expect(e.pct ?? null).toBeNull();
      expect(e.stat_value ?? null).toBeNull();
      expect(e.citations.length).toBe(0);
    }
  });

  test("every dated entry has a parseable as_of; sin_datos has none", () => {
    for (const e of file.services) {
      if (e.status === "sin_datos") expect(e.as_of).toBeNull();
      else expect(Number.isNaN(Date.parse(e.as_of as string))).toBe(false);
    }
  });
});

describe("aggregation math", () => {
  const fixture: ServiceStatusEntry[] = [
    row("a1", "energia", "restaurado", "2026-08-10"),
    row("a2", "energia", "parcial", "2026-08-12"),
    row("a3", "energia", "critico", "2026-08-11"),
    row("a4", "energia", "sin_datos", null),
    row("b1", "telecom", "sin_datos", null),
    row("b2", "telecom", "sin_datos", null),
  ];

  test("per-sector counts sum to the sector total", () => {
    const s = summarizeSector(fixture, "energia");
    expect(s.total).toBe(4);
    expect(s.counts.restaurado + s.counts.parcial + s.counts.critico + s.counts.sin_datos).toBe(4);
    expect(s.withData).toBe(3);
    expect(s.dataSharePct).toBe(75);
    expect(s.latestAsOf).toBe("2026-08-12");
  });

  test("an all-sin_datos sector reports zero data share, not an error", () => {
    const s = summarizeSector(fixture, "telecom");
    expect(s.withData).toBe(0);
    expect(s.dataSharePct).toBe(0);
    expect(s.latestAsOf).toBeNull();
  });

  test("an empty sector reports zeros", () => {
    const s = summarizeSector(fixture, "vias");
    expect(s.total).toBe(0);
    expect(s.dataSharePct).toBe(0);
  });

  test("honesty meter adds up and flags dataless sectors", () => {
    const m = honestyMeter(fixture);
    expect(m.total).toBe(6);
    expect(m.withData).toBe(3);
    expect(m.sinDatos).toBe(3);
    expect(m.pct).toBe(50);
    expect(m.sectorsWithoutData).toEqual(["telecom"]);
  });

  test("summaries over the baked file reconcile with the meter", () => {
    const summaries = summarizeAll(file.services);
    const m = honestyMeter(file.services);
    expect(summaries.reduce((n, s) => n + s.total, 0)).toBe(file.services.length);
    expect(summaries.reduce((n, s) => n + s.withData, 0)).toBe(m.withData);
    expect(summaries.reduce((n, s) => n + s.counts.sin_datos, 0)).toBe(m.sinDatos);
  });
});

describe("status → token", () => {
  test("data statuses map to data-status tokens; sin_datos claims no color", () => {
    expect(statusVar("restaurado")).toBe("--good");
    expect(statusVar("parcial")).toBe("--warn");
    expect(statusVar("critico")).toBe("--bad");
    expect(statusVar("sin_datos")).toBeNull();
  });
});

function row(
  id: string,
  sector: ServiceStatusEntry["sector"],
  status: ServiceStatusEntry["status"],
  asOf: string | null,
): ServiceStatusEntry {
  return {
    id,
    sector,
    name: id,
    scope: "servicio",
    status,
    note_es: "fixture",
    as_of: asOf,
    citations: status === "sin_datos" ? [] : ["col-adle-alocucion-2026-08-12"],
  };
}
