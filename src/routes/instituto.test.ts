// Route-level checks for /investigacion (logic only; no DOM test library).
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createRootRoute, type AnyRoute } from "@tanstack/react-router";
import { buildInvestigacionRoutes } from "./_investigacion-routes";
import { isContent } from "@/components/instituto/useInstituto";
import { parseQty } from "@/components/instituto/CycleStrip";
import fixture from "@/components/instituto/__fixtures__/content.es.json";

const ROOT = join(import.meta.dir, "..", "..");

describe("/investigacion route", () => {
  test("the landing renders a page instead of redirecting; the library stays", () => {
    const routes = buildInvestigacionRoutes(createRootRoute() as unknown as AnyRoute);
    const byPath = new Map(routes.map((r) => [(r.options as { path?: string }).path, r.options as Record<string, unknown>]));
    expect([...byPath.keys()].sort()).toEqual(["/investigacion", "/investigacion/biblioteca"]);
    const landing = byPath.get("/investigacion")!;
    expect(landing.beforeLoad).toBeUndefined();
    expect(typeof landing.component).toBe("function");
    expect(typeof byPath.get("/investigacion/biblioteca")!.component).toBe("function");
  });

  test("the placeholder fixture satisfies the content shape check", () => {
    expect(isContent(fixture)).toBe(true);
    expect(isContent({ ...fixture, version: 2 })).toBe(false);
    expect(isContent({ error: "locked" })).toBe(false);
    expect(isContent(null)).toBe(false);
  });

  test("cycle quantities parse as ranges", () => {
    expect(parseQty("16-20")).toEqual({ lo: 16, hi: 20 });
    expect(parseQty("3")).toEqual({ lo: 3, hi: 3 });
    expect(parseQty("diez")).toBeNull();
    expect(parseQty("9-2")).toBeNull();
  });
});

describe("chrome strings only", () => {
  const ALLOWED = /^instituto\.(gate|ceremony|form|ui)\./;
  const dicts = (["es", "en", "pt"] as const).map((lang) => ({
    lang,
    dict: JSON.parse(readFileSync(join(ROOT, "src", "i18n", lang, "routes-instituto.json"), "utf8")) as Record<string, string>,
  }));

  test("every key is a gate, ceremony, form or ui key, with parity across languages", () => {
    const es = Object.keys(dicts[0]!.dict).sort();
    for (const { dict } of dicts) {
      expect(Object.keys(dict).sort()).toEqual(es);
      for (const k of Object.keys(dict)) expect(k).toMatch(ALLOWED);
    }
  });

  test("no em-dashes, and the ceremony lines are the agreed ones", () => {
    for (const { dict } of dicts) for (const v of Object.values(dict)) expect(v.includes("—")).toBe(false);
    expect(dicts[1]!.dict["instituto.ceremony.welcome"]).toBe("Welcome.");
    expect(dicts[2]!.dict["instituto.ceremony.welcome"]).toBe("Boas-vindas.");
    expect(dicts[0]!.dict["instituto.ceremony.agenda"]).toBe("Te invitamos a desarrollar una agenda.");
    expect(dicts[1]!.dict["instituto.ceremony.agenda"]).toBe("We invite you to develop an agenda.");
    expect(dicts[2]!.dict["instituto.ceremony.agenda"]).toBe("Convidamos você a desenvolver uma agenda.");
  });

  test("program text never reaches the client bundle sources", () => {
    // Program prose is served by the API. Spot-check that the chrome dictionaries
    // and the kit carry none of it, using the server copy as the reference.
    const server = JSON.parse(readFileSync(join(ROOT, "server", "investigacion", "content", "es.json"), "utf8")) as {
      themes: { items: Array<{ title: string }> };
      flywheel: { steps: Array<{ verb: string }> };
      timeline: { phases: Array<{ label: string }> };
    };
    const needles = [
      ...server.themes.items.map((i) => i.title),
      ...server.flywheel.steps.map((s) => s.verb),
      ...server.timeline.phases.map((p) => p.label),
    ];
    const kitDir = join(ROOT, "src", "components", "instituto");
    const files = [
      ...dicts.map(({ lang }) => join(ROOT, "src", "i18n", lang, "routes-instituto.json")),
      join(ROOT, "src", "routes", "instituto.tsx"),
      ...readdirSync(kitDir)
        .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
        .map((f) => join(kitDir, f)),
    ];
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      for (const n of needles) expect({ file: f, hit: text.includes(n) ? n : null }).toEqual({ file: f, hit: null });
    }
  });
});

describe("seven sections, no team", () => {
  test("the rail runs I to VII and ends at tu-lugar; no team section or kit file", () => {
    const page = readFileSync(join(ROOT, "src", "routes", "instituto.tsx"), "utf8");
    const rail = [...page.matchAll(/\{ id: "([a-z-]+)", n: "([IVX]+)"/g)].map((m) => `${m[2]} ${m[1]}`);
    expect(rail).toEqual(["I proposito", "II brecha", "III temas", "IV volante", "V ciclo", "VI calendario", "VII tu-lugar"]);
    expect(page.includes("TeamRow")).toBe(false);
    expect(readdirSync(join(ROOT, "src", "components", "instituto")).includes("TeamRow.tsx")).toBe(false);
    expect(isContent({ ...fixture, team: undefined })).toBe(true);
  });
});

describe("section VII is the research intake", () => {
  test("the join form is gone; the landing renders the intake with one submitter per page session", () => {
    const kitDir = join(ROOT, "src", "components", "instituto");
    expect(readdirSync(kitDir).includes("JoinForm.tsx")).toBe(false);
    const page = readFileSync(join(ROOT, "src", "routes", "instituto.tsx"), "utf8");
    expect(page.includes("<IntakeForm")).toBe(true);
    expect(page.includes("JoinForm")).toBe(false);
    expect(/useState<Submitter>\(\(\) => createSubmitter\(/.test(page)).toBe(true);
  });

  test("the Spanish-only note is the agreed line in each language, without em-dashes", () => {
    const line = (lang: string) =>
      (JSON.parse(readFileSync(join(ROOT, "src", "i18n", lang, "routes-instituto.json"), "utf8")) as Record<string, string>)[
        "instituto.form.spanish_only"
      ];
    expect(line("es")).toBe("Formulario en español.");
    expect(line("en")).toBe("Form in Spanish.");
    expect(line("pt")).toBe("Formulário em espanhol.");
  });
});
