/**
 * Co-located checks for ingest helpers touched by fix-pcache lanes.
 * (Owns path: scripts/ingest-multisource.test.ts)
 */
import { expect, test } from "bun:test";
import { isZeroVariance } from "./ingest-adm1-gdl";
import { ENDUTIH_MEX_2025 } from "./ingest-adm1-homicide";
import { alignWbIndicatorFields, deltaPctPriorYear, mergeCellCitations, mergeOverlayIndicator, mergeSeriesByYear, shouldRewriteLatamAggregate } from "./ingest-multisource";
import { deltaPct } from "./sources/lib";
import {
  gcfApprovalYearAllowed,
  gcfMaxApprovalYear,
  iloAnnualSurveyYearAllowed,
  widQualityIsRegionalImputation,
} from "./sources/adapters";

const cite = (id: string) => ({
  id,
  source: "test",
  title: id,
  retrieved_at: "2026-01-01T00:00:00.000Z",
  year: 2024,
});

const isGiraiMs = (id: string) => id.startsWith("girai-rai-");

test("mergeCellCitations keeps a multisource cite still referenced by a kept indicator", () => {
  const existing = [
    cite("wb-other-bra-2023"),
    cite("girai-rai-gtm-2024"),
    cite("girai-rai-orphan-2024"),
  ];
  // Fresh emit only for a different geo; GTM was a partial miss this run.
  const fresh = [cite("girai-rai-bra-2026")];
  const merged = mergeCellCitations(
    existing,
    fresh,
    ["girai-rai-gtm-2024", "girai-rai-bra-2026"],
    isGiraiMs,
  );
  const ids = merged.map((c) => c.id);
  expect(ids).toContain("girai-rai-gtm-2024");
  expect(ids).toContain("girai-rai-bra-2026");
  expect(ids).toContain("wb-other-bra-2023");
  expect(ids).not.toContain("girai-rai-orphan-2024");
});

test("mergeCellCitations rehydrates a referenced cite pruned from the cell via catalog", () => {
  const existing = [cite("wb-other-bra-2023")];
  const catalog = new Map([["girai-rai-guy-2024", cite("girai-rai-guy-2024")]]);
  const merged = mergeCellCitations(
    existing,
    [],
    ["girai-rai-guy-2024"],
    isGiraiMs,
    catalog,
  );
  expect(merged.map((c) => c.id)).toEqual([
    "wb-other-bra-2023",
    "girai-rai-guy-2024",
  ]);
});

test("isZeroVariance detects national-broadcast GDL columns", () => {
  expect(isZeroVariance([0.894, 0.894, 0.894])).toBe(true);
  expect(isZeroVariance([0.894, 0.9, 0.894])).toBe(false);
  expect(isZeroVariance([0.894])).toBe(false);
  expect(isZeroVariance([])).toBe(false);
});

test("ENDUTIH_MEX_2025 covers all 32 entidades with national 86.1", () => {
  expect(ENDUTIH_MEX_2025.national).toBe(86.1);
  expect(ENDUTIH_MEX_2025.vintage_year).toBe(2025);
  expect(Object.keys(ENDUTIH_MEX_2025.rates)).toHaveLength(32);
  expect(ENDUTIH_MEX_2025.rates["nuevo-leon"]).toBe(93.9);
  expect(ENDUTIH_MEX_2025.rates.chiapas).toBe(71.2);
  expect(ENDUTIH_MEX_2025.rates["ciudad-de-mexico"]).toBe(92.0);
});

test("gcfMaxApprovalYear stops at the last complete UTC year", () => {
  expect(gcfMaxApprovalYear(new Date("2026-10-15T12:00:00Z"))).toBe(2025);
  expect(gcfMaxApprovalYear(new Date("2025-12-31T23:00:00Z"))).toBe(2024);
});

test("gcfApprovalYearAllowed drops the incomplete year and rejects the future", () => {
  const max = gcfMaxApprovalYear(new Date("2026-10-16T00:00:00Z"));
  expect(max).toBe(2025);
  expect(gcfApprovalYearAllowed(2025, max)).toBe(true);
  expect(gcfApprovalYearAllowed(2026, max)).toBe(false);
  expect(gcfApprovalYearAllowed(2027, max)).toBe(false);
  expect(gcfApprovalYearAllowed(Number.NaN, max)).toBe(false);
});

test("overlay series merges by year: base 2014-2024 plus overlay 2022-2025", () => {
  const base = [
    { year: 2014, value: 22.73 },
    { year: 2015, value: 21.77 },
    { year: 2016, value: 20.74 },
    { year: 2017, value: 21.7 },
    { year: 2018, value: 20.49 },
    { year: 2019, value: 20.19 },
    { year: 2020, value: 30.13 },
    { year: 2021, value: 25.87 },
    { year: 2022, value: 1 },
    { year: 2023, value: 2 },
    { year: 2024, value: 3 },
  ];
  const overlay = [
    { year: 2022, value: 27.52 },
    { year: 2023, value: 29.05 },
    { year: 2024, value: 27.58 },
    { year: 2025, value: 25.7 },
  ];
  const merged = mergeSeriesByYear(base, overlay);
  expect(merged.map((p) => p.year)).toEqual([
    2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025,
  ]);
  expect(merged.filter((p) => p.year < 2022).map((p) => p.value)).toEqual(
    base.filter((p) => p.year < 2022).map((p) => p.value),
  );
  expect(merged.filter((p) => p.year >= 2022)).toEqual(overlay);
  expect(merged.find((p) => p.year === 2025)?.value).toBe(25.7);
});

test("poverty overlay keeps cube citations on years the informe does not publish", () => {
  const cubeCite = "inei-per-pobreza-per-2024";
  const informeCite = "inei-per-pobreza-per-2025";
  const cubeValues = [22.73, 21.77, 20.74, 21.7, 20.49, 20.19, 30.13, 25.87, 27.52, 29.05, 27.58];
  const informeValues = [20.74, 21.7, 20.49, 20.19, 30.13, 25.87, 27.52, 29.05, 27.58, 25.7];
  const cube = {
    id: "inei_per_pobreza",
    label: "Pobreza monetaria nacional (ENAHO)",
    value: 27.58,
    citation_id: cubeCite,
    vintage_year: 2024,
    series: cubeValues.map((value, i) => ({ year: 2014 + i, value })),
  };
  const informe = {
    id: "inei_per_pobreza",
    label: "Pobreza monetaria nacional (ENAHO)",
    value: 25.7,
    citation_id: informeCite,
    vintage_year: 2025,
    series: informeValues.map((value, i) => ({ year: 2016 + i, value })),
  };
  const merged = mergeOverlayIndicator(cube, informe);
  expect(merged.series.map((p) => p.value)).toEqual([
    22.73, 21.77, 20.74, 21.7, 20.49, 20.19, 30.13, 25.87, 27.52, 29.05, 27.58, 25.7,
  ]);
  expect(merged.citation_id).toBe(informeCite);
  expect(merged.series.filter((p) => p.year <= 2015).map((p) => p.citation_id)).toEqual([cubeCite, cubeCite]);
  expect(merged.series.filter((p) => p.year >= 2016).every((p) => p.citation_id === informeCite)).toBe(true);
  expect(merged.note).toContain("2014-2015");
  expect(merged.note_en).toContain("2014-2015");
  expect(merged.note_pt).toContain("2014-2015");
});

test("LATAM aggregate is not rewritten from a partial member set", () => {
  const disk = [
    "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU",
    "GTM", "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY",
    "SLV", "SUR", "TTO", "URY", "VEN",
  ];
  // #1280: UN SDG homicide came back for 12 of 25 countries and replaced the mean.
  const partial = ["ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU", "GTM", "GUY"];
  expect(partial).toHaveLength(12);
  expect(shouldRewriteLatamAggregate(partial, disk)).toBe(false);
  expect(shouldRewriteLatamAggregate(disk, disk)).toBe(true);
  // A wider fresh roster may replace a thinner published mean.
  expect(shouldRewriteLatamAggregate([...disk, "URY"], disk.slice(0, 10))).toBe(true);
  // Nothing on disk yet: a first write is allowed.
  expect(shouldRewriteLatamAggregate(partial, [])).toBe(true);
});

test("ILO annual survey years stop at the last complete year", () => {
  const now = new Date("2026-10-16T00:00:00Z");
  expect(iloAnnualSurveyYearAllowed(2025, now)).toBe(true);
  expect(iloAnnualSurveyYearAllowed(2026, now)).toBe(false);
  expect(iloAnnualSurveyYearAllowed(Number.NaN, now)).toBe(false);
});

test("WID data_quality 0 is regional imputation", () => {
  expect(widQualityIsRegionalImputation("0")).toBe(true);
  expect(widQualityIsRegionalImputation("1")).toBe(false);
  expect(widQualityIsRegionalImputation("")).toBe(false);
  expect(widQualityIsRegionalImputation(undefined)).toBe(false);
});

test("GCF delta_pct is not computed against a partial year", () => {
  const max = gcfMaxApprovalYear(new Date("2026-10-16T00:00:00Z"));
  const raw = [
    { year: 2023, value: 100 },
    { year: 2024, value: 100 },
    { year: 2025, value: 90 },
    { year: 2026, value: 30 },
  ];
  const kept = raw.filter((p) => gcfApprovalYearAllowed(p.year, max));
  expect(kept.map((p) => p.year)).toEqual([2023, 2024, 2025]);
  const complete = deltaPct(kept);
  const againstPartial = deltaPct(raw);
  expect(complete).toBeCloseTo(-10);
  expect(againstPartial).not.toBeCloseTo(complete);
});

test("wb citation_id follows the series tip when vintage_year has already moved", () => {
  const aligned = alignWbIndicatorFields({
    id: "sl_uem_neet_zs",
    citation_id: "wb-sl-uem-neet-zs-guy-2021",
    vintage_year: 2024,
    delta_pct: -31.55,
    series: [
      { year: 2021, value: 44.774 },
      { year: 2024, value: 31.311 },
    ],
  });
  expect(aligned.citation_id).toBe("wb-sl-uem-neet-zs-guy-2024");
  expect(aligned.vintage_year).toBe(2024);
  expect(aligned.delta_pct).toBe(-31.55);
});

test("a latam-mean wb id keeps its stem and takes the series tip year", () => {
  const aligned = alignWbIndicatorFields({
    id: "si_pov_nahc",
    citation_id: "wb-si-pov-nahc-latam-mean-2024",
    vintage_year: 2024,
    series: [
      { year: 2024, value: 30 },
      { year: 2025, value: 28.2 },
    ],
  });
  expect(aligned.citation_id).toBe("wb-si-pov-nahc-latam-mean-2025");
  expect(aligned.vintage_year).toBe(2025);
});

test("IMF projection ids stay on the vintage year, not the projected tip", () => {
  const aligned = alignWbIndicatorFields({
    id: "imf_gdp_growth",
    citation_id: "imf-weo-ngdp-rpch-jam-2025",
    vintage_year: 2025,
    series: [
      { year: 2025, value: 1 },
      { year: 2031, value: 2 },
    ],
  });
  expect(aligned.citation_id).toBe("imf-weo-ngdp-rpch-jam-2025");
  expect(aligned.vintage_year).toBe(2025);
});

test("GDP per capita delta is the prior observation the Diagnóstico prints", () => {
  // ARG NY.GDP.PCAP.CD 2024-2025 and a 3-year baseline that is not that change.
  const series = [
    { year: 2022, value: 13600 },
    { year: 2023, value: 14100 },
    { year: 2024, value: 13969.7836603737 },
    { year: 2025, value: 14898.0885943842 },
  ];
  const yoy = deltaPctPriorYear(series);
  expect(yoy).toBeCloseTo(6.645, 2);
  expect(deltaPct(series)).not.toBeCloseTo(yoy, 1);
  const aligned = alignWbIndicatorFields({
    id: "ny_gdp_pcap_cd",
    citation_id: "wb-ny-gdp-pcap-cd-arg-2025",
    vintage_year: 2025,
    delta_pct: deltaPct(series),
    series,
  });
  expect(aligned.delta_pct).toBeCloseTo(6.645, 2);
  expect(Number(aligned.delta_pct!.toFixed(1))).toBeCloseTo(6.6, 1);
});

test("merged wb series retargets citation_id to the tip year", () => {
  const base = {
    id: "si_pov_nahc",
    label: "Pobreza",
    value: 38.1,
    citation_id: "wb-si-pov-nahc-arg-2024",
    vintage_year: 2024,
    series: [
      { year: 2023, value: 41.7 },
      { year: 2024, value: 38.1 },
    ],
  };
  const overlay = {
    id: "si_pov_nahc",
    label: "Pobreza",
    value: 28.2,
    citation_id: "wb-si-pov-nahc-arg-2024",
    vintage_year: 2025,
    series: [
      { year: 2024, value: 38.1 },
      { year: 2025, value: 28.2 },
    ],
  };
  const merged = mergeOverlayIndicator(base, overlay);
  expect(merged.value).toBe(28.2);
  expect(merged.vintage_year).toBe(2025);
  expect(merged.citation_id).toBe("wb-si-pov-nahc-arg-2025");
});
