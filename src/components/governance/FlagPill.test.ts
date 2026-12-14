import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FlagPill, flagLabel } from "./FlagPill";

const bills = JSON.parse(
  readFileSync(new URL("../../../public/data/legislation/bills.json", import.meta.url), "utf8"),
) as { flag: string }[];

const DISTINCT = [...new Set(bills.map((b) => b.flag))].sort();

const LABELS: Record<string, string> = {
  conflict: "Conflicto",
  opportunity: "Oportunidad",
  risk: "Riesgo",
  watch: "Vigilancia",
};

function html(flag: string) {
  return renderToStaticMarkup(createElement(FlagPill, { flag }));
}

test("legislation data flags are risk, conflict, opportunity, and watch", () => {
  expect(DISTINCT).toEqual(["conflict", "opportunity", "risk", "watch"]);
});

for (const flag of DISTINCT) {
  test(`${flag} renders its label`, () => {
    const label = LABELS[flag] ?? flag;
    expect(html(flag)).toContain(label);
    expect(flagLabel(flag)).toBe(label);
  });
}

test("an unknown flag renders the raw value and does not throw", () => {
  const flag = "not-a-real-flag";
  const markup = html(flag);
  expect(markup).toContain(flag);
  expect(markup).toContain("bg-[var(--bg-soft)]");
  expect(markup).not.toContain("Vigilancia");
  expect(flagLabel(flag)).toBe(flag);
});
