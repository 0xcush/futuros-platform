/**
 * sesnsp-municipal.test.ts · zero-network tests for the SESNSP adapter.
 * Fixtures are verbatim row excerpts of the ago2026 SESNSP files
 * (Estatal-Delitos-2015-2025, RNID Estatal/Municipal 2026) and of the
 * r.jina.ai rendering of the gob.mx listing page.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  DEFAULT_LINKS,
  DELITOS,
  ENTIDADES,
  annualSeries,
  buildAnnual,
  buildMonthly,
  buildMunicipal,
  decodeSesnsp,
  filenameFromDisposition,
  monthlySeries,
  normClave,
  parseSesnspLinks,
  splitCsvLine,
  tallyCsv,
  vintageFromFilename,
  withDownload,
  type SesnspSnapshot,
} from "./sesnsp-municipal";
import { buildCells, buildCitations } from "../../adm1/bake-sesnsp-delitos";
import { inferSourceKey } from "../../../../src/lib/source-registry";

const FIX = resolve(import.meta.dir, "fixtures");
const bytes = (f: string) => new Uint8Array(readFileSync(resolve(FIX, f)));
const HIST = decodeSesnsp(bytes("sesnsp-estatal-2015-2025.sample.csv"));
const RNID = decodeSesnsp(bytes("sesnsp-rnid-estatal-2026.sample.csv"));
const MUN = decodeSesnsp(bytes("sesnsp-rnid-municipal-2026.sample.csv"));
const AGO_2026 = { year: 2026, month: 8 };

describe("decoding + csv", () => {
  test("Latin-1 historical file decodes accents", () => {
    expect(HIST).toContain("Extorsión");
    expect(HIST.startsWith("Año,")).toBe(true);
  });
  test("UTF-8 BOM is stripped", () => {
    expect(RNID.startsWith("Año,")).toBe(true);
  });
  test("quoted fields with commas stay whole", () => {
    expect(splitCsvLine('2026,01,A,"Robo de cables, tubos",x')).toEqual(["2026", "01", "A", "Robo de cables, tubos", "x"]);
  });
  test("clave normalisation rejects out-of-range entities", () => {
    expect(normClave("1")).toBe("01");
    expect(normClave("32")).toBe("32");
    expect(normClave("33")).toBeNull();
    expect(normClave("")).toBeNull();
  });
  test("vintage comes from the filename", () => {
    expect(vintageFromFilename("RNID-Delitos_Estatal-2026-ago2026.zip")).toEqual({ year: 2026, month: 8 });
    expect(vintageFromFilename("Estatal-Delitos-2015-2025_ago2026.zip")).toEqual({ year: 2026, month: 8 });
    expect(vintageFromFilename("nothing.zip")).toBeNull();
  });
});

describe("delito aggregation", () => {
  const t = tallyCsv(HIST, "2015-2025");
  const { national, entities } = buildAnnual(t, AGO_2026);
  const sin = entities.find((e) => e.slug === "sinaloa")!;
  const ags = entities.find((e) => e.slug === "aguascalientes")!;

  test("homicidio doloso full years match SESNSP totals", () => {
    expect(sin.annual!.homicidio_doloso).toEqual([{ year: 2024, value: 805 }, { year: 2025, value: 1355 }]);
    expect(ags.annual!.homicidio_doloso).toEqual([{ year: 2024, value: 112 }, { year: 2025, value: 86 }]);
  });
  test("culposo never counted as doloso", () => {
    expect(sin.annual!.homicidio_doloso![0]!.value).not.toBe(805 + 614);
  });
  test("robo con violencia takes only the Con violencia modalities", () => {
    expect(sin.annual!.robo_con_violencia).toEqual([{ year: 2024, value: 3552 }, { year: 2025, value: 6411 }]);
  });
  test("other delitos", () => {
    expect(sin.annual!.feminicidio!.map((p) => p.value)).toEqual([26, 69]);
    expect(sin.annual!.extorsion!.map((p) => p.value)).toEqual([89, 104]);
    expect(sin.annual!.secuestro!.map((p) => p.value)).toEqual([7, 11]);
    expect(sin.annual!.violencia_familiar!.map((p) => p.value)).toEqual([7336, 6793]);
  });
  test("national = sum of entities in the sample", () => {
    expect(national.homicidio_doloso).toEqual([{ year: 2024, value: 917 }, { year: 2025, value: 1441 }]);
  });
  test("an incomplete year never becomes an annual point", () => {
    expect(annualSeries(new Map([[2026, new Array(12).fill(1)]]), AGO_2026)).toEqual([]);
    expect(annualSeries(new Map([[2025, new Array(12).fill(1)]]), AGO_2026)).toEqual([{ year: 2025, value: 12 }]);
  });
  test("a single point is dropped (minPoints 2, no imputation)", () => {
    const one = tallyCsv(HIST.split(/\r?\n/).filter((l, i) => i === 0 || l.startsWith("2025,")).join("\n"), "2015-2025");
    expect(buildAnnual(one, AGO_2026).entities).toEqual([]);
  });
});

describe("RNID monthly", () => {
  const t = tallyCsv(RNID, "rnid");
  const { entities } = buildMonthly(t, AGO_2026);
  const sin = entities.find((e) => e.slug === "sinaloa")!;

  test("placeholder zeros after the vintage month are cut", () => {
    const s = sin.monthly!.homicidio_doloso!;
    expect(s.length).toBe(8);
    expect(s[s.length - 1]!.period).toBe("2026-08");
    expect(s.map((p) => p.value)).toEqual([94, 95, 68, 95, 100, 106, 88, 101]);
  });
  test("tentativas excluded from feminicidio and extorsión", () => {
    const ags = entities.find((e) => e.slug === "aguascalientes")!;
    expect(ags.monthly!.feminicidio!.reduce((a, p) => a + p.value, 0)).toBe(2);
    expect(ags.monthly!.extorsion!.reduce((a, p) => a + p.value, 0)).toBe(4);
  });
  test("monthlySeries never emits months past the vintage", () => {
    expect(monthlySeries(new Map([[2026, new Array(12).fill(0)]]), { year: 2026, month: 3 }).map((p) => p.period))
      .toEqual(["2026-01", "2026-02", "2026-03"]);
  });
});

describe("municipal", () => {
  const t = tallyCsv(MUN, "rnid");
  const { periods, municipios } = buildMunicipal(t, AGO_2026);
  test("Culiacán homicidio doloso Jan-Aug 2026", () => {
    const cul = municipios.find((m) => m.cve === "25006")!;
    expect(cul.name).toBe("Culiacán");
    expect(cul.state_slug).toBe("sinaloa");
    expect(cul.homicidio_doloso).toEqual([71, 53, 49, 78, 80, 76, 46, 38]);
    expect(periods).toHaveLength(8);
  });
  test("municipal sums roll into state tally", () => {
    expect(t.state.get("homicidio_doloso")!.get("25")!.get(2026)!.slice(0, 8).reduce((a, b) => a + b, 0)).toBe(491 + 7);
  });
});

describe("link discovery + download plumbing", () => {
  const links = parseSesnspLinks(readFileSync(resolve(FIX, "gob-mx-listing.jina.md"), "utf8"));
  test("picks fuero común · Delitos files, skips Víctimas/Tablero/federal", () => {
    expect(links.estatalHist?.url).toBe(DEFAULT_LINKS.estatalHist!.url);
    expect(links.estatalRnid?.url).toBe(DEFAULT_LINKS.estatalRnid!.url);
    expect(links.municipalRnid?.url).toBe(DEFAULT_LINKS.municipalRnid!.url);
    expect(links.municipalHist?.url).toBe(DEFAULT_LINKS.municipalHist!.url);
  });
  test("download URL + filename helpers", () => {
    expect(withDownload("https://x.sharepoint.com/:u:/g/a?e=1")).toBe("https://x.sharepoint.com/:u:/g/a?e=1&download=1");
    expect(filenameFromDisposition(`attachment; filename*=utf-8''RNID%2dDelitos.zip; filename="RNID-Delitos.zip"`)).toBe("RNID-Delitos.zip");
  });
});

describe("wiring", () => {
  test("32 entidades with unique slugs", () => {
    expect(ENTIDADES).toHaveLength(32);
    expect(new Set(ENTIDADES.map((e) => e.slug)).size).toBe(32);
  });
  test("citation prefixes resolve to the SESNSP registry key", () => {
    expect(inferSourceKey("sesnsp-delitos-estatal-2015-2025")).toBe("SESNSP");
    expect(inferSourceKey("sesnsp-rnid-estatal-2026-08")).toBe("SESNSP");
    expect(inferSourceKey("sesnsp-rnid-municipal-2026-08")).toBe("SESNSP");
  });
  test("labels carry no em-dash", () => {
    for (const d of DELITOS) expect(`${d.label_es}${d.label_en}${d.definition_es}`).not.toContain("\u2014");
  });
  test("committed snapshot bakes into 32 cited cells with a deep-linked source", () => {
    const p = resolve(import.meta.dir, "data/sesnsp-delitos-estatal.json");
    if (!existsSync(p)) return;
    const snap = JSON.parse(readFileSync(p, "utf8")) as SesnspSnapshot;
    const cells = buildCells(snap);
    expect(cells).toHaveLength(32);
    const cits = buildCitations(snap);
    for (const c of cits) expect(String(c.url)).toContain("sharepoint.com");
    for (const { cell } of cells) {
      expect(cell.citation_id).toBe(snap.annual!.citation_id);
      expect((cell.state_series as unknown[]).length).toBeGreaterThanOrEqual(2);
    }
  });
});
