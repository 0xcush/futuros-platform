// Tests for the catalog-validated tool-arg guard. Run with `bun test`.

import { test, expect } from "bun:test";
import type { DataSource } from "./data.js";
import { normalizeToolArgs, loadCatalog, fixCountry, fixParameter } from "./tools-validate.js";

const CATALOG: Record<string, unknown> = {
  "geographies.json": [
    { iso_code: "BRA", name_es: "Brasil", name_en: "Brazil", name_pt: "Brasil", level: "country" },
    { iso_code: "MEX", name_es: "México", name_en: "Mexico", name_pt: "México", level: "country" },
    { iso_code: "PER", name_es: "Perú", name_en: "Peru", name_pt: "Peru", level: "country" },
    { iso_code: "SUR", name_es: "Suriname", level: "region" }, // non-country → ignored
  ],
  "parameters.json": [
    { slug: "educacion", name_es: "Educación", name_en: "Education", name_pt: "Educação" },
    { slug: "salud", name_es: "Salud", name_en: "Health", name_pt: "Saúde" },
    { slug: "medio-ambiente-clima", name_es: "Medio ambiente y clima" },
  ],
};

const fakeData: DataSource = {
  async readJson<T>(rel: string): Promise<T | null> {
    return (CATALOG[rel] as T) ?? null;
  },
};

test("resolves Spanish country names and lowercase codes to ISO3", async () => {
  const cat = await loadCatalog(fakeData);
  expect(fixCountry(cat, "Brasil")).toBe("BRA");
  expect(fixCountry(cat, "méxico")).toBe("MEX");
  expect(fixCountry(cat, "mex")).toBe("MEX");
  expect(fixCountry(cat, "BRA")).toBe("BRA");
  expect(fixCountry(cat, "brazil")).toBe("BRA"); // english alias
});

test("resolves accented / name parameter forms to the bare slug", async () => {
  const cat = await loadCatalog(fakeData);
  expect(fixParameter(cat, "educación")).toBe("educacion");
  expect(fixParameter(cat, "Educacion")).toBe("educacion");
  expect(fixParameter(cat, "Medio ambiente y clima")).toBe("medio-ambiente-clima");
  expect(fixParameter(cat, "salud")).toBe("salud");
});

test("resolves EN/PT catalog names too — the catalog is trilingual", async () => {
  // PT is a shipped UI language and EN sessions are common; resolving only
  // name_es left "educação"/"education" filters silently matching nothing.
  const cat = await loadCatalog(fakeData);
  expect(fixParameter(cat, "educação")).toBe("educacion");
  expect(fixParameter(cat, "education")).toBe("educacion");
  expect(fixParameter(cat, "Saúde")).toBe("salud");
  expect(fixCountry(cat, "Brazil")).toBe("BRA");
  expect(fixCountry(cat, "Mexico")).toBe("MEX");
});

test("leaves unresolvable values untouched (never rejects)", async () => {
  const cat = await loadCatalog(fakeData);
  expect(fixCountry(cat, "Atlantis")).toBe("Atlantis");
  expect(fixParameter(cat, "cripto-defi")).toBe("cripto-defi");
  expect(fixCountry(cat, "")).toBe("");
});

test("region-level rows are not treated as countries", async () => {
  const cat = await loadCatalog(fakeData);
  expect(fixCountry(cat, "Suriname")).toBe("Suriname"); // unresolved, left as-is
});

test("normalizeToolArgs rewrites get_parameter_data country+parameter", async () => {
  const out = (await normalizeToolArgs(
    "get_parameter_data",
    { country: "Brasil", parameter: "Educación" },
    fakeData,
  )) as Record<string, unknown>;
  expect(out.country).toBe("BRA");
  expect(out.parameter).toBe("educacion");
});

test("normalizeToolArgs maps compare_countries countries[] array", async () => {
  const out = (await normalizeToolArgs(
    "compare_countries",
    { parameter: "salud", countries: ["Brasil", "mex", "PER"] },
    fakeData,
  )) as Record<string, unknown>;
  expect(out.countries).toEqual(["BRA", "MEX", "PER"]);
});

test("normalizeToolArgs handles recommend_action pillar arg", async () => {
  const out = (await normalizeToolArgs(
    "recommend_action",
    { country: "méxico", pillar: "Educación" },
    fakeData,
  )) as Record<string, unknown>;
  expect(out.country).toBe("MEX");
  expect(out.pillar).toBe("educacion");
});

test("normalizeToolArgs rewrites search_corpus country+parameter filters", async () => {
  // These filters key on ISO3 + bare slug in BOTH search arms; unnormalized
  // values ("Brazil", "educación") silently filtered out the entire tagged
  // corpus — a false absence. The free-text query must stay untouched.
  const out = (await normalizeToolArgs(
    "search_corpus",
    { query: "gasto por alumno", country: "Brazil", parameter: "educación" },
    fakeData,
  )) as Record<string, unknown>;
  expect(out.query).toBe("gasto por alumno");
  expect(out.country).toBe("BRA");
  expect(out.parameter).toBe("educacion");
});

test("free-text tools are untouched", async () => {
  const rm = await normalizeToolArgs("resolve_metric", { query: "deforestación" }, fakeData);
  expect(rm).toEqual({ query: "deforestación" });
});

test("get_dataset: catalog-keyed filters normalize, addressing survives", async () => {
  // The old exemption ("dataset-addressed → untouched") also exempted the
  // catalog-keyed FILTER args: parameter="educación" matched 0 index records
  // and shipped the mandated "real absence" note for data the corpus holds.
  const gd = (await normalizeToolArgs(
    "get_dataset",
    { dataset_id: "regulation-observatory", country: "Brasil", parameter: "educación" },
    fakeData,
  )) as Record<string, unknown>;
  expect(gd.dataset_id).toBe("regulation-observatory");
  expect(gd.country).toBe("BRA");
  expect(gd.parameter).toBe("educacion");

  // Batch shape too — get_dataset addresses per-country files via `countries`.
  const batch = (await normalizeToolArgs(
    "get_dataset",
    { dataset_id: "regulation", countries: ["Brasil", "méxico"], parameter: "Saúde" },
    fakeData,
  )) as Record<string, unknown>;
  expect(batch.countries).toEqual(["BRA", "MEX"]);
  expect(batch.parameter).toBe("salud");

  // Unresolvable values still pass through untouched (never rejecting), and
  // non-catalog addressing keys (id, slug) are never rewritten.
  const raw = (await normalizeToolArgs(
    "get_dataset",
    { dataset_id: "elections", id: "mx-2024", country: "Wakanda" },
    fakeData,
  )) as Record<string, unknown>;
  expect(raw.country).toBe("Wakanda");
  expect(raw.id).toBe("mx-2024");
});
