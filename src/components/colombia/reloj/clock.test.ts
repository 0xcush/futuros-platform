import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CLOCK_MILESTONES,
  daysRemaining,
  effectiveStatus,
  isInstrumented,
  milestoneStats,
  sortByDueDate,
  statusColorVar,
} from "./clock";
import type { PromiseStatus, TechPromise, TechPromisesFile } from "./types";

/**
 * The clock's whole claim is a computed number next to a cited date, so the
 * arithmetic is pinned against a fixed reference date (the 2026-08-13 research
 * cut-off) — same inputs, same countdown, on any machine in any timezone.
 */

const REF = new Date(2026, 7, 13, 15, 42, 0); // 2026-08-13, mid-afternoon local

const promise = (over: Partial<TechPromise>): TechPromise => ({
  id: "x",
  title_es: "X",
  quote_es: null,
  owner: "sin responsable asignado",
  announced_at: "2026-08-07",
  due_date: null,
  status: "sin_instrumento",
  status_note_es: "n",
  citations: ["c"],
  ...over,
});

describe("daysRemaining", () => {
  test("día 30 (6 sep) is 24 days out from the 13 Aug cut-off", () => {
    expect(daysRemaining("2026-09-06", REF)).toBe(24);
  });

  test("día 60 and día 100 from the same reference", () => {
    expect(daysRemaining("2026-10-06", REF)).toBe(54);
    expect(daysRemaining("2026-11-15", REF)).toBe(94);
  });

  test("due today is 0 regardless of the hour", () => {
    expect(daysRemaining("2026-08-13", new Date(2026, 7, 13, 0, 1))).toBe(0);
    expect(daysRemaining("2026-08-13", new Date(2026, 7, 13, 23, 59))).toBe(0);
  });

  test("past dates go negative", () => {
    expect(daysRemaining("2026-08-10", REF)).toBe(-3);
  });

  test("the Art. 215 clock (11 sep) sits between día 30 and día 60", () => {
    expect(daysRemaining("2026-09-11", REF)).toBe(29);
  });
});

describe("effectiveStatus", () => {
  test("keeps the baked status while the date is still ahead", () => {
    const p = promise({ due_date: "2026-09-06", status: "sin_instrumento" });
    expect(effectiveStatus(p, REF)).toBe("sin_instrumento");
  });

  test("escalates an undelivered promise past its date to vencido", () => {
    const p = promise({ due_date: "2026-09-06", status: "sin_instrumento" });
    expect(effectiveStatus(p, new Date(2026, 8, 7))).toBe("vencido");
  });

  test("never escalates cumplido, and never escalates a date-less promise", () => {
    const done = promise({ due_date: "2026-09-06", status: "cumplido" });
    expect(effectiveStatus(done, new Date(2027, 0, 1))).toBe("cumplido");
    const undated = promise({ due_date: null, status: "sin_fecha" });
    expect(effectiveStatus(undated, new Date(2027, 0, 1))).toBe("sin_fecha");
  });
});

describe("status → data-status color", () => {
  test("maps each status to its token, never to the brand accent", () => {
    const want: Record<PromiseStatus, string> = {
      cumplido: "var(--good)",
      en_curso: "var(--ink-2)",
      sin_instrumento: "var(--warn)",
      sin_fecha: "var(--warn)",
      vencido: "var(--bad)",
    };
    for (const [status, token] of Object.entries(want)) {
      expect(statusColorVar(status as PromiseStatus)).toBe(token);
      expect(statusColorVar(status as PromiseStatus)).not.toContain("--accent");
    }
  });

  test("instrumented means delivered or actually running, nothing else", () => {
    expect(isInstrumented("cumplido")).toBe(true);
    expect(isInstrumented("en_curso")).toBe(true);
    expect(isInstrumented("sin_instrumento")).toBe(false);
    expect(isInstrumented("sin_fecha")).toBe(false);
    expect(isInstrumented("vencido")).toBe(false);
  });
});

describe("ordering and milestone counts against the shipped file", () => {
  const ROOT = join(import.meta.dir, "../../../..");
  const file = JSON.parse(
    readFileSync(join(ROOT, "public/data/colombia/real/promesas-tecnologicas.json"), "utf8"),
  ) as TechPromisesFile;

  test("sortByDueDate is ascending with undated entries last", () => {
    const sorted = sortByDueDate(file.promises);
    const dated = sorted.filter((p) => p.due_date !== null);
    const undated = sorted.filter((p) => p.due_date === null);
    expect(sorted.slice(0, dated.length).every((p) => p.due_date !== null)).toBe(true);
    for (let i = 1; i < dated.length; i++) {
      expect(dated[i - 1].due_date! <= dated[i].due_date!).toBe(true);
    }
    expect(undated.length).toBeGreaterThan(0);
  });

  test("día 30 carries 4 commitments, only Ana IA instrumented", () => {
    expect(milestoneStats(file.promises, CLOCK_MILESTONES[0].date)).toEqual({
      due: 4,
      instrumented: 1,
    });
  });

  test("día 60 carries 1, día 100 carries 2, none instrumented", () => {
    expect(milestoneStats(file.promises, CLOCK_MILESTONES[1].date)).toEqual({
      due: 1,
      instrumented: 0,
    });
    expect(milestoneStats(file.promises, CLOCK_MILESTONES[2].date)).toEqual({
      due: 2,
      instrumented: 0,
    });
  });
});
