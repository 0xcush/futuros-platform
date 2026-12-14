import { test, expect } from "bun:test";
import { unknownAtlasIso } from "./route-analytics";

test("known ISO3 is not a miss", () => {
  expect(unknownAtlasIso("/atlas/CHL")).toBeNull();
  expect(unknownAtlasIso("/atlas/chl")).toBeNull();
  expect(unknownAtlasIso("/atlas")).toBeNull();
  expect(unknownAtlasIso("/sala")).toBeNull();
});

test("unknown /atlas/{code} is a titled miss", () => {
  expect(unknownAtlasIso("/atlas/XXX")).toBe("XXX");
  expect(unknownAtlasIso("/atlas/not-a-country")).toBe("NOT-A-COUNTRY");
});
