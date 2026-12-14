import { expect, test } from "bun:test";
import { applyPageCountry, countriesNamedIn, mentionsRegion } from "./page-country.js";

test("countriesNamedIn reads uppercase ISO3 and ES/EN/PT exonyms", () => {
  expect(countriesNamedIn("Compare BRA and Chile")).toEqual(expect.arrayContaining(["BRA", "CHL"]));
  expect(countriesNamedIn("piloto bancável no Paraguai")).toContain("PRY");
  expect(countriesNamedIn("México vs Peru")).toEqual(expect.arrayContaining(["MEX", "PER"]));
  expect(countriesNamedIn("per capita GDP trend")).not.toContain("PER");
});

test("countriesNamedIn reads ES/EN/PT demonyms — the natural phrasing", () => {
  expect(countriesNamedIn("¿cómo está la banca peruana?")).toContain("PER");
  expect(countriesNamedIn("pilotos para fintechs colombianas")).toContain("COL");
  expect(countriesNamedIn("panorama do agro brasileiro")).toContain("BRA");
  expect(countriesNamedIn("la economía hondureña y el café guatemalteco")).toEqual(
    expect.arrayContaining(["HND", "GTM"]),
  );
  expect(countriesNamedIn("the Uruguayan precedent")).toContain("URY");
  // Country NOUNS keep their exact form: a stray plural is not a country.
  expect(countriesNamedIn("los chiles en nogada")).not.toContain("CHL");
});

test("mentionsRegion fires on region-wide phrasings, not on comparators", () => {
  expect(mentionsRegion("¿Qué pilotos bancables hay en América Latina?")).toBe(true);
  expect(mentionsRegion("panorama regulatorio en Latinoamérica")).toBe(true);
  expect(mentionsRegion("latest LATAM energy news")).toBe(true);
  expect(mentionsRegion("o cenário na América do Sul")).toBe(true);
  // Bare "la región" is the comparator in on-country questions; keep the bias.
  expect(mentionsRegion("¿cómo estamos frente a la región?")).toBe(false);
});

test("applyPageCountry fills a missing country on corpus tools", () => {
  const out = applyPageCountry("search_corpus", { query: "IA soberana" }, "BRA", "como va la IA");
  expect(out).toEqual({ query: "IA soberana", country: "BRA" });
});

test("applyPageCountry does not override an explicit country arg", () => {
  const out = applyPageCountry("get_parameter_data", { parameter: "salud", country: "MEX" }, "BRA", "salud");
  expect(out).toEqual({ parameter: "salud", country: "MEX" });
});

test("applyPageCountry stands down when the question names a different country", () => {
  const out = applyPageCountry("find_pilots", { parameter: "salud" }, "BRA", "piloto en Paraguay");
  expect(out).toEqual({ parameter: "salud" });
});

test("applyPageCountry stands down on a demonym subject", () => {
  const out = applyPageCountry("search_corpus", { query: "banca" }, "BRA", "¿cómo está la banca peruana?");
  expect(out).toEqual({ query: "banca" });
});

test("applyPageCountry stands down when the MODEL's own query names another country", () => {
  // The user question names no country; the model already targeted Uruguay.
  // Injecting BRA would hard-drop the URY record in both retrieval arms and
  // the answer would claim a false absence.
  const out = applyPageCountry(
    "search_corpus",
    { query: "plan Ceibal Uruguay una laptop por niño" },
    "BRA",
    "¿qué experiencias regionales hay de una laptop por niño?",
  );
  expect(out).toEqual({ query: "plan Ceibal Uruguay una laptop por niño" });
});

test("applyPageCountry stands down on an explicitly region-wide question", () => {
  expect(applyPageCountry("find_pilots", { parameter: "salud" }, "BRA", "¿Qué pilotos bancables hay en América Latina?")).toEqual({
    parameter: "salud",
  });
  expect(applyPageCountry("search_corpus", { query: "regulación IA" }, "MEX", "¿cómo va la regulación de IA en Latinoamérica?")).toEqual({
    query: "regulación IA",
  });
  expect(applyPageCountry("get_news", {}, "CHL", "latest LATAM energy news")).toEqual({});
});

test("applyPageCountry keeps the bias when the region is only the comparator", () => {
  const out = applyPageCountry("get_parameter_data", { parameter: "salud" }, "BRA", "¿cómo estamos frente a la región?");
  expect(out).toEqual({ parameter: "salud", country: "BRA" });
});

test("applyPageCountry still injects when the question names the SAME country", () => {
  const out = applyPageCountry("recommend_action", { pillar: "salud" }, "MEX", "México en salud");
  expect(out).toEqual({ pillar: "salud", country: "MEX" });
});

test("applyPageCountry ignores compare_countries and unknown tools", () => {
  expect(applyPageCountry("compare_countries", { parameter: "salud" }, "BRA", "x")).toEqual({ parameter: "salud" });
  expect(applyPageCountry("web_search", { query: "x" }, "BRA", "x")).toEqual({ query: "x" });
});
