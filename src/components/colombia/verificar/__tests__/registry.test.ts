import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DonationChannelsFile } from "../types";

/**
 * Fixture-integrity gate on the registry itself. A wrong digit in a donation
 * verifier is catastrophic, so the exact published identifiers are asserted
 * character for character against the research dossier's figures: if anyone
 * edits the JSON, these literals must be consciously re-verified against the
 * source before the suite goes green again.
 */

const ROOT = new URL("../../../../..", import.meta.url).pathname;
const read = <T,>(p: string): T => JSON.parse(readFileSync(join(ROOT, p), "utf8")) as T;

const file = read<DonationChannelsFile>("public/data/colombia/real/donation-channels.json");
const citationsFile = read<{ citations: Array<{ id: string; url?: string }> }>(
  "public/data/colombia/citations-real.json",
);
const registeredIds = new Set(citationsFile.citations.map((c) => c.id));

describe("envelope honesty", () => {
  test("real data declares synthetic: false and an accurate count", () => {
    expect(file.synthetic).toBe(false);
    expect(file.count).toBe(file.channels.length);
  });

  test("file-level citations exist in citations-real.json", () => {
    expect(file.citations.length).toBeGreaterThan(0);
    for (const id of file.citations) expect(registeredIds.has(id)).toBe(true);
  });
});

describe("every registry entry is complete", () => {
  for (const c of file.channels) {
    test(`${c.id}: non-empty entity name`, () => {
      expect(typeof c.entity).toBe("string");
      expect(c.entity.trim().length).toBeGreaterThan(0);
    });

    test(`${c.id}: at least one source citation, all resolvable`, () => {
      expect(c.citations.length).toBeGreaterThan(0);
      for (const id of c.citations) expect(registeredIds.has(id)).toBe(true);
    });

    if (c.kind === "verificada") {
      test(`${c.id}: verified channel carries a NIT or an account`, () => {
        expect(Boolean(c.nit) || c.accounts.length > 0).toBe(true);
      });
    } else {
      test(`${c.id}: negative entry carries no payable identifier`, () => {
        expect(c.nit).toBeNull();
        expect(c.accounts.length).toBe(0);
        expect(c.bre_b_key).toBeNull();
      });
    }

    test(`${c.id}: aliases are normalized (lowercase, accent-less)`, () => {
      expect(c.aliases.length).toBeGreaterThan(0);
      for (const a of c.aliases) {
        expect(a).toBe(
          a
            .toLowerCase()
            .normalize("NFD")
            .replace(/[̀-ͯ]/g, ""),
        );
      }
    });
  }
});

describe("published identifiers, character for character", () => {
  const byId = new Map(file.channels.map((c) => [c.id, c]));

  test("Fundación Colombia Luz y Sonrisas: NIT 9020850963 · Banco de Bogotá ahorros 125128462", () => {
    const c = byId.get("col-canal-luz-y-sonrisas")!;
    expect(c.nit).toBe("9020850963");
    expect(c.accounts).toEqual([
      { bank: "Banco de Bogotá", account_type: "ahorros", number: "125128462" },
    ]);
  });

  test("Corporación Organización El Minuto de Dios: NIT 860.010.371-0 · Davivienda ahorros 004000240970", () => {
    const c = byId.get("col-canal-minuto-de-dios")!;
    expect(c.nit).toBe("860.010.371-0");
    expect(c.accounts).toEqual([
      { bank: "Davivienda", account_type: "ahorros", number: "004000240970" },
    ]);
  });

  test("ABACO: NIT 900326456-1 · corriente 15264342372 · llave Bre-B 0090989753", () => {
    const c = byId.get("col-canal-abaco")!;
    expect(c.nit).toBe("900326456-1");
    expect(c.accounts.map((a) => a.number)).toEqual(["15264342372"]);
    expect(c.bre_b_key).toBe("0090989753");
  });

  test("Cruz Roja Colombiana: NIT 899999025-3 · Davivienda corriente 0560455069996490", () => {
    const c = byId.get("col-canal-cruz-roja")!;
    expect(c.nit).toBe("899999025-3");
    expect(c.accounts).toEqual([
      { bank: "Davivienda", account_type: "corriente", number: "0560455069996490" },
    ]);
  });

  test("Fundación Bancolombia: cuenta 24542391932", () => {
    const c = byId.get("col-canal-fundacion-bancolombia")!;
    expect(c.accounts.map((a) => a.number)).toEqual(["24542391932"]);
  });

  test("exactly three channels belong to «Colombia, un solo corazón»", () => {
    const trio = file.channels.filter((c) => c.campaign === "Colombia, un solo corazón");
    expect(trio.map((c) => c.id).sort()).toEqual([
      "col-canal-abaco",
      "col-canal-luz-y-sonrisas",
      "col-canal-minuto-de-dios",
    ]);
  });

  test("negative registry covers ICBF, Bomberos de Pereira and state accounts", () => {
    const negIds = file.channels.filter((c) => c.kind === "no_recauda").map((c) => c.id).sort();
    expect(negIds).toEqual(["col-neg-bomberos-pereira", "col-neg-icbf", "col-neg-ungrd-estado"]);
    const icbf = byId.get("col-neg-icbf")!;
    expect(icbf.statement_es).toContain("El ICBF no pide dinero");
    expect(icbf.statement_es).toContain("no se dejen engañar");
  });
});
