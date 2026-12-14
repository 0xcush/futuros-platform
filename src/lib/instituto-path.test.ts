import { describe, expect, test } from "bun:test";
import { isInvestigacionLandingPath } from "./instituto-path";

describe("isInvestigacionLandingPath", () => {
  test("matches the landing, with or without a trailing slash", () => {
    expect(isInvestigacionLandingPath("/investigacion")).toBe(true);
    expect(isInvestigacionLandingPath("/investigacion/")).toBe(true);
    expect(isInvestigacionLandingPath("/investigacion?lang=en")).toBe(true);
    expect(isInvestigacionLandingPath("/investigacion#tu-lugar")).toBe(true);
  });

  test("never matches the library or anything else", () => {
    expect(isInvestigacionLandingPath("/investigacion/biblioteca")).toBe(false);
    expect(isInvestigacionLandingPath("/investigacion/biblioteca/")).toBe(false);
    expect(isInvestigacionLandingPath("/investigaciones")).toBe(false);
    expect(isInvestigacionLandingPath("/investigacion/x")).toBe(false);
    expect(isInvestigacionLandingPath("/")).toBe(false);
    expect(isInvestigacionLandingPath("/deck")).toBe(false);
    expect(isInvestigacionLandingPath("")).toBe(false);
  });
});
