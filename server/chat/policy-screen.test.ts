import { describe, expect, test } from "bun:test";
import { screenPolicy, _wordBoundary } from "./policy-screen.js";

describe("policy-screen word boundaries", () => {
  test("desempleo is not empleo", () => {
    expect(_wordBoundary("el desempleo sube", "empleo")).toBe(false);
    expect(_wordBoundary("el desempleo sube", "desempleo")).toBe(true);
    expect(_wordBoundary("más empleo formal", "empleo")).toBe(true);
  });

  test("cribado / LatamGPT are not Costa Rica", () => {
    const r = screenPolicy("cribado LatamGPT para política de empleo");
    expect(r.warnings.some((w) => w.includes("cribado"))).toBe(true);
    expect(r.warnings.some((w) => w.includes("latamgpt"))).toBe(true);
    expect(r.export_allowed).toBe(false);
    expect(r.human_override_required).toBe(true);
  });

  test("mixed ejes from proposal text, not ambient country cells", () => {
    const r = screenPolicy(
      "Invertir en educación rural y crear empleo formal; energía renovable frente a la deforestación; el desempleo juvenil sigue alto.",
    );
    const by = Object.fromEntries(r.ejes.map((e) => [e.eje, e.tone]));
    expect(by.educacion).toBe("positive");
    expect(by["trabajo-economia"]).toBe("mixed"); // empleo + desempleo
    expect(by["medio-ambiente-clima"]).toBe("mixed"); // renovable + deforestación
    // ejes with no keywords stay neutral — never default from country cells
    expect(by.seguridad).toBe("neutral");
    expect(r.overall).toBe("mixed");
  });
});
