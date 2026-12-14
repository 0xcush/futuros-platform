import { expect, test } from "bun:test";
import { slugifyAdm1, DHS_ADM1_ALIASES } from "./ingest-adm1-malnutrition";

test("slugify strips accents and punctuation", () => {
  expect(slugifyAdm1("San Martín")).toBe("san-martin");
  expect(slugifyAdm1("Nuevo León")).toBe("nuevo-leon");
  expect(slugifyAdm1("A.A. Cáceres")).toBe("a-a-caceres");
});

test("Lambayaque alias resolves to the platform slug", () => {
  expect(DHS_ADM1_ALIASES.PER.Lambayaque).toBe("lambayeque");
  expect(slugifyAdm1("Lambayeque")).toBe("lambayeque");
});

test("1:1 ADM1 aliases cover Guyana regions, Haiti English labels, RAAN/RAAS, Islas de Bahía", () => {
  expect(DHS_ADM1_ALIASES.GUY["Region 1"]).toBe("barima-waini");
  expect(DHS_ADM1_ALIASES.GUY["Region 10"]).toBe("upper-demerara-berbice");
  expect(DHS_ADM1_ALIASES.HTI.Artibonite).toBe("artibonito");
  expect(DHS_ADM1_ALIASES.HTI["..Nippes"]).toBe("departement-des-nippes");
  expect(DHS_ADM1_ALIASES.HTI["Metropolitan area"]).toBeUndefined();
  expect(DHS_ADM1_ALIASES.NIC["Atlántico Norte (Raan)"]).toBe("costa-caribe-norte");
  expect(DHS_ADM1_ALIASES.NIC.Jinotega).toBe("jinotega-departamento");
  expect(DHS_ADM1_ALIASES.HND["Islas de Bahía"]).toBe("islas-de-la-bahia");
  expect(DHS_ADM1_ALIASES.COL["Bogotá"]).toBe("bogota-capital-district");
});
