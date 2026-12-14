import { expect, test } from "bun:test";
import { PARAMETER_SLUGS } from "@/shared";
import {
  EJE_IDS,
  PILAR_IDS,
  PILOT_STAGES,
  isPilotStage,
  normalizePilotStage,
} from "./taxonomy";

test("the ten ejes keep on-disk ParameterSlug ids", () => {
  expect(EJE_IDS).toEqual(PARAMETER_SLUGS);
  expect(EJE_IDS).toHaveLength(10);
  expect(EJE_IDS).toContain("trabajo-economia");
  expect(EJE_IDS).toContain("gobernanza-democratica");
});

test("the four strategic pilares are a different type", () => {
  expect(PILAR_IDS).toEqual([
    "fideicomiso-de-datos",
    "modelo-soberano",
    "gobernanza-y-democracia",
    "inteligencia-de-frontera",
  ]);
  for (const id of PILAR_IDS) {
    expect((EJE_IDS as readonly string[]).includes(id)).toBe(false);
  }
});

test("one PilotStage list; retired tokens map at the boundary", () => {
  expect(PILOT_STAGES).toEqual(["idea", "design", "funded", "piloting", "scaled"]);
  expect(isPilotStage("design")).toBe(true);
  expect(isPilotStage("designed")).toBe(false);
  expect(isPilotStage("concept")).toBe(false);
  expect(normalizePilotStage("designed")).toBe("design");
  expect(normalizePilotStage("concept")).toBe("idea");
  expect(normalizePilotStage("mvp")).toBe("design");
  expect(normalizePilotStage("scaling")).toBe("scaled");
  expect(normalizePilotStage("failed")).toBeNull();
});
