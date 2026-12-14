import { test, expect } from "bun:test";
import { countryFromSearch, isoFromPath, resolvePageContext } from "./page-context";

test("isoFromPath reads atlas and mercados country segments", () => {
  expect(isoFromPath("/atlas/bra")).toBe("BRA");
  expect(isoFromPath("/mercados/MEX")).toBe("MEX");
  expect(isoFromPath("/mercados")).toBeUndefined();
  expect(isoFromPath("/governance/regulacion")).toBeUndefined();
});

test("countryFromSearch accepts roster ISO3 and rejects region tokens", () => {
  expect(countryFromSearch({ c: "PRY" })).toBe("PRY");
  expect(countryFromSearch({ c: "LATAM" })).toBeUndefined();
  expect(countryFromSearch({})).toBeUndefined();
});

test("resolvePageContext carries the last selected country onto other routes", () => {
  // country_select → chat_submit was the broken funnel step: a visitor picks BRA
  // on the atlas, then opens chat from /, /governance/* or /mercados, and the
  // question used to arrive with no country. The last selection now travels with
  // them; only an explicit country (or region pick) in the path/search outranks it.
  const mercados = resolvePageContext({
    pathname: "/mercados",
    search: {},
    atlasCountry: "PRY",
    atlasParameter: "educacion",
  });
  expect(mercados.country).toBe("PRY");
  // The open parameter card stays atlas-scoped: it names a UI state, not a topic
  // the visitor chose to carry around.
  expect(mercados.parameter).toBeUndefined();

  const governance = resolvePageContext({
    pathname: "/governance/regulacion",
    search: {},
    atlasCountry: "BRA",
    atlasParameter: null,
  });
  expect(governance.country).toBe("BRA");

  const home = resolvePageContext({
    pathname: "/",
    search: {},
    atlasCountry: "MEX",
    atlasParameter: null,
  });
  expect(home.country).toBe("MEX");
});

test("resolvePageContext lets an explicit path or search country outrank the atlas selection", () => {
  const mercadosBra = resolvePageContext({
    pathname: "/mercados/BRA",
    search: {},
    atlasCountry: "PRY",
    atlasParameter: "educacion",
  });
  expect(mercadosBra.country).toBe("BRA");
  expect(mercadosBra.parameter).toBeUndefined();

  const salaCol = resolvePageContext({
    pathname: "/sala",
    search: { c: "COL" },
    atlasCountry: "PRY",
    atlasParameter: null,
  });
  expect(salaCol.country).toBe("COL");
});

test("an explicit region-wide pick suppresses the country fallback", () => {
  // Sala's "Toda la región" writes ?c=LATAM: the visitor explicitly chose the
  // whole region, so the atlas country must not sneak back into the context.
  const sala = resolvePageContext({
    pathname: "/sala",
    search: { c: "LATAM" },
    atlasCountry: "PRY",
    atlasParameter: null,
  });
  expect(sala.country).toBeUndefined();
});

test("resolvePageContext keeps atlas selection on atlas paths", () => {
  const atlas = resolvePageContext({
    pathname: "/atlas",
    search: {},
    atlasCountry: "PRY",
    atlasParameter: "salud",
  });
  expect(atlas.country).toBe("PRY");
  expect(atlas.parameter).toBe("salud");

  const atlasPath = resolvePageContext({
    pathname: "/atlas/CHL",
    search: { parameter: "educacion" },
    atlasCountry: "PRY",
    atlasParameter: "salud",
  });
  expect(atlasPath.country).toBe("CHL");
  expect(atlasPath.parameter).toBe("salud");
});

test("resolvePageContext reads sala country filter from search", () => {
  const sala = resolvePageContext({
    pathname: "/sala",
    search: { c: "COL" },
    atlasCountry: null,
    atlasParameter: null,
  });
  expect(sala.country).toBe("COL");
});
