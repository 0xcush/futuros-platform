import { describe, expect, test } from "bun:test";

/** Mirror the verified-only ICR rollup used in bake-regulation.ts. */
function icrFromVerified(
  pillars: Array<{ n: number; binding_in_force: boolean; recent: boolean }>,
) {
  const W = { amplitud: 0.45, vigencia: 0.30, actualidad: 0.25 };
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const covered = pillars.filter((r) => r.n > 0).length;
  const inforce = pillars.filter((r) => r.binding_in_force).length;
  const recent = pillars.filter((r) => r.recent).length;
  const amplitud = (covered / pillars.length) * 100;
  const vigencia = (inforce / pillars.length) * 100;
  const actualidad = (recent / pillars.length) * 100;
  return {
    icr: r1(W.amplitud * amplitud + W.vigencia * vigencia + W.actualidad * actualidad),
    covered,
    recent,
    actualidad: r1(actualidad),
  };
}

const emptyNine = () =>
  Array.from({ length: 9 }, () => ({ n: 0, binding_in_force: false, recent: false }));

describe("ICR verified-only rollup", () => {
  test("verified 2010 law with no recent verified activity yields actualidad 0", () => {
    const row = { n: 1, binding_in_force: true, recent: false };
    const result = icrFromVerified([row, ...emptyNine()]);
    expect(result.recent).toBe(0);
    expect(result.actualidad).toBe(0);
  });

  test("recent verified instrument raises actualidad", () => {
    const row = { n: 1, binding_in_force: true, recent: true };
    const result = icrFromVerified([row, ...emptyNine()]);
    expect(result.recent).toBe(1);
    expect(result.actualidad).toBe(10);
  });

  test("gaps are pillars with zero verified instruments", () => {
    const rows = [
      { n: 2, binding_in_force: true, recent: true },
      { n: 0, binding_in_force: false, recent: false },
      ...emptyNine().slice(0, 8),
    ];
    expect(icrFromVerified(rows).covered).toBe(1);
  });
});
