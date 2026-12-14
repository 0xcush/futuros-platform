// Pure tests for deterministic Contextual Retrieval (context prefixing).
import { test, expect } from "bun:test";
import { contextPrefix, contextualize } from "./contextual.js";

const maps = {
  family: { signals: "Señales", personas: "Personas" },
  country: { MEX: "México", BRA: "Brasil" },
  parameter: { seguridad: "Seguridad" },
};

test("contextPrefix builds Familia · País · Pilar from metadata", () => {
  expect(contextPrefix({ dataset_id: "signals", country: "MEX", parameter: "seguridad" }, maps)).toBe("Señales · México · Seguridad");
});

test("contextPrefix falls back to raw value for unknown ids, empty when nothing", () => {
  expect(contextPrefix({ country: "ZZZ" }, maps)).toBe("ZZZ");
  expect(contextPrefix({}, maps)).toBe("");
});

test("contextualize prepends context to a context-sparse signal text", () => {
  const out = contextualize("homicidios cayeron 12%", { dataset_id: "signals", country: "MEX", parameter: "seguridad" }, maps);
  expect(out.startsWith("Señales · México · Seguridad\n")).toBe(true);
  expect(out).toContain("homicidios cayeron 12%");
});

test("contextualize leaves text unchanged when no context resolves", () => {
  expect(contextualize("plain", {}, maps)).toBe("plain");
});

import { entryIso, entryParam, buildContextMaps } from "./contextual.js";

test("entryIso probes the field names datasets actually use", () => {
  expect(entryIso({ iso3: "bra" })).toBe("BRA");
  expect(entryIso({ geography_id: "mex" })).toBe("MEX");
  expect(entryIso({ country_primary_iso3: "col" })).toBe("COL");
  expect(entryIso({ geography: { iso3: "per" } })).toBe("PER");
  expect(entryIso({})).toBeUndefined();
});

test("entryParam reads parameter / parameter_primary", () => {
  expect(entryParam({ parameter: "seguridad" })).toBe("seguridad");
  expect(entryParam({ parameter_primary: "salud" })).toBe("salud");
  expect(entryParam({})).toBeUndefined();
});

test("buildContextMaps + contextualize prepend País · Pilar so a raw-text-only record gains context tokens", () => {
  const maps = buildContextMaps(
    [{ iso_code: "MEX", name_es: "México" }],
    [{ slug: "seguridad", name_es: "Seguridad" }],
    { signals: "Señales" },
  );
  const e = { geography_id: "mex", parameter: "seguridad" };
  const out = contextualize("homicidios cayeron 12%", { dataset_id: "signals", country: entryIso(e), parameter: entryParam(e) }, maps);
  expect(out).toContain("México");
  expect(out).toContain("Seguridad");
  expect(out).toContain("Señales");
  expect(out).toContain("homicidios cayeron 12%");
});
