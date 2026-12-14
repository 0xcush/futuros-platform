import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { TechPromisesFile } from "./types";

/**
 * Fixture-integrity gate for the promise clock's data file. The page's claim
 * is "every figure is cited and every status is a fact", so the file must hold
 * that shape mechanically: real-data envelope, resolvable citations, a quote
 * or a status note on every row, parseable dates.
 */

const ROOT = join(import.meta.dir, "../../../..");
const file = JSON.parse(
  readFileSync(join(ROOT, "public/data/colombia/real/promesas-tecnologicas.json"), "utf8"),
) as TechPromisesFile;
const registry = JSON.parse(
  readFileSync(join(ROOT, "public/data/colombia/citations-real.json"), "utf8"),
) as { citations: Array<{ id: string; url?: string }> };

const STATUSES = ["cumplido", "en_curso", "sin_instrumento", "sin_fecha", "vencido"];
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

describe("promesas-tecnologicas.json envelope", () => {
  test("declares itself real and counts its own rows", () => {
    expect(file.synthetic).toBe(false);
    expect(file.count).toBe(file.promises.length);
    expect(Number.isNaN(Date.parse(file.generated_at))).toBe(false);
    expect(file.ingest.status).toBe("manual_cited");
  });

  test("covers the twelve commitments of the brief", () => {
    expect(file.promises.length).toBe(12);
    const ids = file.promises.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("every envelope citation id resolves in citations-real.json", () => {
    const known = new Set(registry.citations.map((c) => c.id));
    for (const id of file.citations) expect(known.has(id)).toBe(true);
  });
});

describe("every entry", () => {
  const known = new Set(registry.citations.map((c) => c.id));

  for (const p of file.promises) {
    describe(p.id, () => {
      test("has a valid status", () => {
        expect(STATUSES).toContain(p.status);
      });

      test("has at least one citation, each resolvable with a URL", () => {
        expect(p.citations.length).toBeGreaterThan(0);
        for (const id of p.citations) {
          expect(known.has(id)).toBe(true);
          const record = registry.citations.find((c) => c.id === id)!;
          expect(typeof record.url).toBe("string");
          expect(record.url!.length).toBeGreaterThan(0);
        }
      });

      test("carries a verbatim quote or a status note", () => {
        const hasQuote = typeof p.quote_es === "string" && p.quote_es.length > 0;
        const hasNote = typeof p.status_note_es === "string" && p.status_note_es.length > 0;
        expect(hasQuote || hasNote).toBe(true);
      });

      test("owner is stated, even when the statement is that nobody owns it", () => {
        expect(p.owner.length).toBeGreaterThan(0);
      });

      test("dates parse: announced_at always, due_date when present", () => {
        expect(ISO_DAY.test(p.announced_at)).toBe(true);
        expect(Number.isNaN(Date.parse(p.announced_at))).toBe(false);
        if (p.due_date !== null) {
          expect(ISO_DAY.test(p.due_date)).toBe(true);
          expect(Number.isNaN(Date.parse(p.due_date))).toBe(false);
        } else {
          // A date-less entry must say so in its status, not hide it.
          expect(["sin_fecha", "sin_instrumento"]).toContain(p.status);
        }
      });
    });
  }
});

describe("status semantics", () => {
  test("sin_fecha entries have no due date", () => {
    for (const p of file.promises.filter((x) => x.status === "sin_fecha")) {
      expect(p.due_date).toBeNull();
    }
  });

  test("nothing is baked as vencido before its date has passed at the cut-off", () => {
    const cutoff = file.ingest.retrieved_at.slice(0, 10);
    for (const p of file.promises.filter((x) => x.status === "vencido")) {
      expect(p.due_date).not.toBeNull();
      expect(p.due_date! < cutoff).toBe(true);
    }
  });
});
