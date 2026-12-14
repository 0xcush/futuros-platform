import { expect, test } from "bun:test";
import { assertSpendAllowed, flagValue } from "./live.js";

test("assertSpendAllowed refuses unless H2H_ALLOW_SPEND=1", () => {
  const prev = process.env.H2H_ALLOW_SPEND;
  delete process.env.H2H_ALLOW_SPEND;
  expect(() => assertSpendAllowed("r1-pilot")).toThrow(/H2H_ALLOW_SPEND=1/);
  process.env.H2H_ALLOW_SPEND = "1";
  expect(() => assertSpendAllowed("r1-pilot")).not.toThrow();
  if (prev === undefined) delete process.env.H2H_ALLOW_SPEND;
  else process.env.H2H_ALLOW_SPEND = prev;
});

test("flagValue reads the next argv token", () => {
  expect(flagValue(["--out", "x.json"], "--out")).toBe("x.json");
  expect(flagValue(["--out"], "--out")).toBeUndefined();
});
