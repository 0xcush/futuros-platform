import { expect, test } from "bun:test";
import { fmtNumber, joinValueUnit, unitGluesToValue } from "./format";

test("unitGluesToValue for suffix symbols", () => {
  expect(unitGluesToValue("%")).toBe(true);
  expect(unitGluesToValue("/100k")).toBe(true);
  expect(unitGluesToValue("USD")).toBe(false);
  expect(unitGluesToValue("años")).toBe(false);
});

test("joinValueUnit spacing rules", () => {
  expect(joinValueUnit("28.1", "/100k")).toBe("28.1/100k");
  expect(joinValueUnit("52.1", "%")).toBe("52.1%");
  expect(joinValueUnit("7,865", "USD")).toBe("7,865 USD");
});

test("fmtNumber groups thousands and spaces word units", () => {
  expect(fmtNumber(7865, "USD", "en")).toBe("7,865 USD");
  expect(fmtNumber(7865, "USD", "es")).toBe("7865 USD");
});

test("fmtNumber glues suffix units", () => {
  expect(fmtNumber(28.1, "/100k", "en")).toBe("28.1/100k");
  expect(fmtNumber(52.1, "%", "en")).toBe("52.1%");
});
