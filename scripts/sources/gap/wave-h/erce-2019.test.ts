import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import {
  ERCE_PICKS,
  adapterErce2019,
  erceBulkUrl,
  erceIndicatorsFromRecords,
  erceRecordUrl,
  erceSeriesFromUisRecords,
  isComparableLlece,
  type UisErceRecord,
} from "./erce-2019";
import { PREFIXES, SOURCES, erceDeepLink } from "./erce-2019.meta";

const FIXTURE: UisErceRecord[] = JSON.parse(
  fs.readFileSync(path.join(import.meta.dir, "fixtures", "erce-2019.json"), "utf8"),
).records;

const LLECE_FN = [{
  type: "Source",
  subtype: "Data sources",
  value: "Laboratorio Latinoamericano de Evaluacion de la Calidad de la Educacion (LLECE). Students achieving at least proficiency Level 3. Grade 6",
}];

test("adapter is exported with a stable name", () => {
  expect(adapterErce2019.name).toBe("UNESCO LLECE ERCE 2019 learning results (UIS)");
  expect(typeof adapterErce2019.run).toBe("function");
});

test("fixture: reading MPL keeps 17 LLECE countries with real TERCE/ERCE values", () => {
  const read = erceSeriesFromUisRecords(FIXTURE, "READ.PRIMARY");
  expect(read.size).toBe(17);
  expect(read.get("ARG")).toEqual([{ year: 2013, value: 32.5 }, { year: 2019, value: 31.9 }]);
  expect(read.get("PER")).toEqual([{ year: 2013, value: 31.3 }, { year: 2019, value: 49 }]);
  expect(read.get("CUB")).toEqual([{ year: 2019, value: 44.5 }]);
  expect(read.get("CHL")).toEqual([{ year: 2013, value: 58.4 }]);
  // PIRLS (TTO grade 4, BLZ 2001) and the BOL non-comparable diagnostic are dropped.
  expect(read.has("TTO")).toBe(false);
  expect(read.has("BLZ")).toBe(false);
  expect(read.has("BOL")).toBe(false);
  // SERCE 2006 is never included.
  for (const s of read.values()) for (const p of s) expect(p.year).toBeGreaterThanOrEqual(2013);
});

test("fixture: math MPL and low-SES disaggregations", () => {
  const math = erceSeriesFromUisRecords(FIXTURE, "MATH.PRIMARY");
  expect(math.size).toBe(17);
  expect(math.get("URY")).toEqual([{ year: 2013, value: 37.5 }, { year: 2019, value: 38 }]);
  expect(math.get("GTM")?.at(-1)).toEqual({ year: 2019, value: 6.7 });
  expect(math.has("BOL")).toBe(false);
  const rl = erceSeriesFromUisRecords(FIXTURE, "READ.PRIMARY.LOWSES");
  expect(rl.size).toBe(16);
  expect(rl.has("TTO")).toBe(false);
  expect(rl.get("MEX")).toEqual([{ year: 2019, value: 28.1 }]);
  expect(erceSeriesFromUisRecords(FIXTURE, "MATH.PRIMARY.LOWSES").size).toBe(16);
});

test("fixture -> 4 indicators, all over the 8-country floor, specs well-formed", () => {
  const data = erceIndicatorsFromRecords(FIXTURE);
  expect(data.map((d) => d.spec.id)).toEqual(ERCE_PICKS.map((p) => p.id));
  for (const d of data) {
    expect(d.byCountry.size).toBeGreaterThanOrEqual(8);
    expect(d.spec.minPoints).toBe(1);
    expect(d.spec.source_key).toBe("UIS_ERCE");
    expect(d.spec.label_es.includes("—")).toBe(false);
    expect(d.spec.source_name.includes("—")).toBe(false);
    for (const pl of d.spec.pillars) {
      expect(["educacion", "cohesion-social-inclusion"]).toContain(pl);
    }
  }
});

test("parser drops nulls, out-of-range, non-LAC geos, non-LLECE and non-comparable rows", () => {
  const rows: UisErceRecord[] = [
    { indicatorId: "READ.PRIMARY", geoUnit: "ARG", year: 2019, value: null, footnotes: LLECE_FN },
    { indicatorId: "READ.PRIMARY", geoUnit: "ARG", year: 2013, value: 120, footnotes: LLECE_FN },
    { indicatorId: "READ.PRIMARY", geoUnit: "ESP", year: 2019, value: 50, footnotes: LLECE_FN },
    { indicatorId: "READ.PRIMARY", geoUnit: "LAC", year: 2019, value: 30, footnotes: LLECE_FN },
    { indicatorId: "READ.PRIMARY", geoUnit: "MEX", year: 2006, value: 54.1, footnotes: LLECE_FN },
    { indicatorId: "READ.PRIMARY", geoUnit: "TTO", year: 2016, value: 80.3,
      footnotes: [{ value: "Progress in International Reading Literacy Study (PIRLS). Grade 4" }] },
    { indicatorId: "READ.PRIMARY", geoUnit: "BOL", year: 2017, value: 15.2,
      footnotes: [{ value: LLECE_FN[0].value + "; Nota aclaratoria: ... no son estrictamente comparables" }] },
    { indicatorId: "MATH.PRIMARY", geoUnit: "PER", year: 2019, value: 38.9, footnotes: LLECE_FN },
    { indicatorId: "READ.PRIMARY", geoUnit: "PER", year: 2019, value: 49, footnotes: LLECE_FN },
  ];
  const s = erceSeriesFromUisRecords(rows, "READ.PRIMARY");
  expect([...s.keys()]).toEqual(["PER"]);
  expect(s.get("PER")).toEqual([{ year: 2019, value: 49 }]);
  // minPoints enforced when raised; nothing imputed to reach it.
  expect(erceSeriesFromUisRecords(rows, "READ.PRIMARY", 2).size).toBe(0);
  expect(isComparableLlece(rows[5])).toBe(false);
  expect(isComparableLlece(rows[6])).toBe(false);
});

test("under the coverage floor an indicator is skipped, not padded", () => {
  const few = FIXTURE.filter((r) => ["ARG", "BRA", "MEX"].includes(String(r.geoUnit)));
  expect(erceIndicatorsFromRecords(few)).toEqual([]);
});

test("per-country URLs are specific and differ from url_root", () => {
  const root = SOURCES.UIS_ERCE.url_root;
  for (const iso of ISO3_COUNTRIES) {
    const u = erceRecordUrl("READ.PRIMARY", iso);
    expect(u).not.toBe(root);
    expect(u).toContain(`geoUnit=${iso}`);
  }
  expect(erceBulkUrl()).toContain("indicator=MATH.PRIMARY.LOWSES");
  expect(erceBulkUrl().match(/geoUnit=/g)?.length).toBe(ISO3_COUNTRIES.length);
});

test("metadata module: key, methodology, prefixes and deep links", () => {
  const m = SOURCES.UIS_ERCE;
  expect(m.key).toBe("UIS_ERCE");
  expect(m.url_root.length).toBeGreaterThan(20);
  expect(m.methodology.length).toBeGreaterThan(80);
  expect(m.methodology_en?.length ?? 0).toBeGreaterThan(80);
  expect(m.methodology_pt?.length ?? 0).toBeGreaterThan(80);
  expect(m.methodology.includes("—")).toBe(false);
  const pfx = PREFIXES.map(([p]) => p);
  for (const p of ERCE_PICKS) expect(pfx).toContain(`${p.citation_prefix}-`);
  for (const [p, k] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe("UIS_ERCE");
  }
  // No indicator prefix is a leading segment of another (ingest prune safety).
  const own = ERCE_PICKS.map((p) => p.citation_prefix + "-");
  for (const a of own) for (const b of own) if (a !== b) expect(b.startsWith(a)).toBe(false);

  expect(erceDeepLink("uis-erce-readmpl-arg-2019")).toBe(erceRecordUrl("READ.PRIMARY", "ARG"));
  expect(erceDeepLink("uis-erce-mathlses-per-2019")).toContain("indicator=MATH.PRIMARY.LOWSES&geoUnit=PER");
  const latam = erceDeepLink("uis-erce-readmpl-latam-2019");
  expect(latam).toContain("indicator=READ.PRIMARY&");
  expect(latam).not.toContain("geoUnit");
  expect(erceDeepLink("uis-erce-unknown-arg-2019")).toBe(m.url_root);
});
