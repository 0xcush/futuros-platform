// Contract tests for what the provenance drawer can honestly present.
// resolveTraceSource is the drawer's source of truth for the Source section:
// URL fallback, link grade, reconstruction disclosure, publisher preference.

import { expect, test } from "bun:test";

const { resolveTraceSource } = await import("./SourceTrace");

const WB = "wb-sp-dyn-le00-in-mex-2024";

test("a record URL wins and grades as record", () => {
  const r = resolveTraceSource(WB, {
    id: WB,
    source: "World Bank",
    title: "Life expectancy",
    url: "https://data.worldbank.org/indicator/SP.DYN.LE00.IN?locations=MX",
    retrieved_at: "2026-01-01",
  });
  expect(r.grade).toBe("record");
  expect(r.url).toContain("locations=MX");
  expect(r.reconstructed).toBe(false);
});

test("an empty record URL falls through to the registry deep link (|| not ??)", () => {
  // `cite?.url ?? deepLinkFor(...)` kept "" and rendered <a href="">.
  const r = resolveTraceSource(WB, {
    id: WB,
    source: "World Bank",
    title: "Life expectancy",
    url: "",
    retrieved_at: "2026-01-01",
  });
  expect(r.url).not.toBe("");
  expect(r.url).toContain("worldbank.org");
  expect(r.grade).toBe("deep");
});

test("no registry record means reconstructed is disclosed", () => {
  const r = resolveTraceSource(WB, undefined);
  expect(r.reconstructed).toBe(true);
  expect(r.url).toContain("worldbank.org");
});

test("a URL-less citation on a landing-page-only source grades portal", () => {
  const r = resolveTraceSource("mex-lte-2015", {
    id: "mex-lte-2015",
    source: "Ley de Transicion Energetica",
    title: "LTE 2015",
    url: "",
    retrieved_at: "",
  });
  expect(r.grade).toBe("portal");
});

test("a CURATED_LAW citation shows the issuing institution, not the pipeline bucket", () => {
  const r = resolveTraceSource("ARG-cur-ley-26743-2012", {
    id: "ARG-cur-ley-26743-2012",
    source: "Ministerio de Justicia de la Nacion",
    title: "Ley 26.743, Identidad de genero",
    url: "https://servicios.infoleg.gob.ar/infolegInternet/anexos/195000-199999/197860/norma.htm",
    retrieved_at: "2026-01-01",
  });
  expect(r.publisher).toBe("Ministerio de Justicia de la Nacion");
  expect(r.grade).toBe("record");
});

test("a generic bucket defers to the record's real publisher", () => {
  const r = resolveTraceSource("mex-lte-2015", {
    id: "mex-lte-2015",
    source: "DOF, Diario Oficial de la Federacion",
    title: "Ley de Transicion Energetica",
    url: "https://www.dof.gob.mx/nota_detalle.php?codigo=5421295",
    retrieved_at: "2026-01-01",
  });
  expect(r.publisher).toBe("DOF, Diario Oficial de la Federacion");
  const wb = resolveTraceSource(WB, {
    id: WB,
    source: "WB",
    title: "x",
    url: "https://example.org",
    retrieved_at: "",
  });
  expect(wb.publisher.toLowerCase()).toContain("bank");
});
