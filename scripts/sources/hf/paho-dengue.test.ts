/**
 * PAHO dengue weekly (Arbo Portal 1008en Summary) · budget-free parser tests.
 * Fixture = verbatim rows of the live Summary.csv pulled 2026-09-30.
 * Zero network.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  applyPahoDengueFloor,
  epiWeekEndDate,
  extractTrustedUrl,
  isPahoDengueCsv,
  PAHO_DENGUE_CSV_URL,
  PAHO_DENGUE_SOURCE,
  PAHO_DENGUE_VERSION,
  pahoCountryToIso3,
  pahoMeasureKey,
  pahoNumber,
  parsePahoDengueSummaryCsv,
  type PahoDengueObservation,
} from "./paho-dengue";

const FIXTURE = readFileSync(join(import.meta.dir, "fixtures", "paho-dengue-summary.csv"), "utf8");
const TS = "2026-09-30T00:00:00.000Z";

describe("paho-dengue · parser", () => {
  const obs = parsePahoDengueSummaryCsv(FIXTURE, PAHO_DENGUE_CSV_URL, TS);
  const by = new Map(obs.map((o) => [o.iso3, o]));

  test("keeps only atlas countries with a reported week and case total", () => {
    expect([...by.keys()].sort()).toEqual(["BLZ", "BOL", "BRA", "COL", "SUR", "URY"]);
  });

  test("drops subregions, non-atlas territories and blank countries (no zero-fill)", () => {
    for (const iso of ["HTI", "NIC", "PRI", "USA", "CAN"]) expect(by.has(iso)).toBe(false);
  });

  test("Brazil values match the upstream row (thousands commas stripped)", () => {
    const b = by.get("BRA")!;
    expect(b.dengue_epi_week).toBe(37);
    expect(b.dengue_cases_ytd).toBe(1_294_963);
    expect(b.dengue_incidence_ytd).toBeCloseTo(606.363959881, 6);
    expect(b.dengue_lab_confirmed_ytd).toBe(347_667);
    expect(b.dengue_lab_confirmed_pct).toBeCloseTo(26.847639662, 6);
    expect(b.dengue_severe_ytd).toBe(663);
    expect(b.dengue_deaths_ytd).toBe(335);
    expect(b.dengue_cfr_pct).toBeCloseTo(0.025869465, 9);
    expect(b.dengue_serotypes).toBe("DEN 1,2,3,4");
    expect(b.source).toBe(PAHO_DENGUE_SOURCE);
    expect(b.version).toBe(PAHO_DENGUE_VERSION);
    expect(b.source_url).toBe(PAHO_DENGUE_CSV_URL);
  });

  test("period is the country's own epi-week end, not the fetch date", () => {
    expect(by.get("BRA")!.period).toBe("2026-09-19"); // EW37
    expect(by.get("BOL")!.period).toBe("2026-08-22"); // EW33
    expect(by.get("SUR")!.period).toBe("2026-05-16"); // EW19
    expect(by.get("BRA")!.observation_ts).toBe("2026-09-19T00:00:00.000Z");
    expect(by.get("BRA")!.available_ts).toBe(TS);
  });

  test("blank measures stay absent; reported zeros are kept", () => {
    const u = by.get("URY")!;
    expect(u.dengue_cases_ytd).toBe(0);
    expect(u.dengue_cfr_pct).toBeUndefined();
    expect(u.dengue_lab_confirmed_pct).toBeUndefined();
    expect(u.dengue_serotypes).toBeUndefined();
  });

  test("derived / population measures are not emitted", () => {
    const b = by.get("BRA")! as Record<string, unknown>;
    expect(Object.keys(b).some((k) => /pop|sd_d/i.test(k))).toBe(false);
  });

  test("HTML / gateway error body parses to []", () => {
    expect(isPahoDengueCsv("<!DOCTYPE html><html>403 Forbidden</html>")).toBe(false);
    expect(parsePahoDengueSummaryCsv("<html>403</html>", PAHO_DENGUE_CSV_URL, TS)).toEqual([]);
    expect(parsePahoDengueSummaryCsv("", PAHO_DENGUE_CSV_URL, TS)).toEqual([]);
  });
});

describe("paho-dengue · helpers", () => {
  test("country labels", () => {
    expect(pahoCountryToIso3("Dominican Republic")).toBe("DOM");
    expect(pahoCountryToIso3("El Salvador")).toBe("SLV");
    expect(pahoCountryToIso3("Bolivia (Plurinational State of)")).toBe("BOL");
    expect(pahoCountryToIso3("Puerto Rico")).toBeNull();
    expect(pahoCountryToIso3("Andean Subregion")).toBeNull();
  });

  test("measure labels (loose)", () => {
    expect(pahoMeasureKey("Epi. Week (a)")).toBe("dengue_epi_week");
    expect(pahoMeasureKey("Total of Dengue Cases (b)")).toBe("dengue_cases_ytd");
    expect(pahoMeasureKey("Incidence Rate (c)")).toBe("dengue_incidence_ytd");
    expect(pahoMeasureKey("% Lab Conf (x100)")).toBe("dengue_lab_confirmed_pct");
    expect(pahoMeasureKey("Laboratory Confirmed")).toBe("dengue_lab_confirmed_ytd");
    expect(pahoMeasureKey("Severe Dengue (d)")).toBe("dengue_severe_ytd");
    expect(pahoMeasureKey("Deaths")).toBe("dengue_deaths_ytd");
    expect(pahoMeasureKey("CFR (f)")).toBe("dengue_cfr_pct");
    expect(pahoMeasureKey("(SD/D) x100 (e)")).toBeNull();
    expect(pahoMeasureKey("Population X 1000")).toBeNull();
  });

  test("numbers never coerce blanks to zero", () => {
    expect(pahoNumber("1,294,963")).toBe(1294963);
    expect(pahoNumber("")).toBeNull();
    expect(pahoNumber("  ")).toBeNull();
    expect(pahoNumber(undefined)).toBeNull();
    expect(pahoNumber("n/a")).toBeNull();
  });

  test("epi-week end dates (MMWR: week 1 contains 4 January, Sun to Sat)", () => {
    expect(epiWeekEndDate(2026, 1)).toBe("2026-01-10");
    expect(epiWeekEndDate(2026, 37)).toBe("2026-09-19");
    expect(epiWeekEndDate(2025, 1)).toBe("2025-01-04");
    expect(epiWeekEndDate(2024, 1)).toBe("2024-01-06");
  });

  test("trusted ticket extraction", () => {
    const html =
      '<iframe src="https://phip.paho.org/trusted/AbC-123_xyz==:q9/views/1008en/Summary?:embed=y&:showVizHome=no"></iframe>';
    expect(extractTrustedUrl(html)).toBe(
      "https://phip.paho.org/trusted/AbC-123_xyz==:q9/views/1008en/Summary?:embed=y",
    );
    expect(extractTrustedUrl("<html>no ticket</html>")).toBeNull();
    expect(extractTrustedUrl(null)).toBeNull();
  });

  test("coverage floor: < 8 countries ships nothing", () => {
    const mk = (iso3: string): PahoDengueObservation => ({
      iso3,
      period: "2026-09-19",
      observation_ts: "2026-09-19T00:00:00.000Z",
      available_ts: TS,
      source: PAHO_DENGUE_SOURCE,
      version: PAHO_DENGUE_VERSION,
      source_url: PAHO_DENGUE_CSV_URL,
      dengue_cases_ytd: 1,
    });
    const seven = ["ARG", "BRA", "COL", "MEX", "PER", "BOL", "ECU"].map(mk);
    expect(applyPahoDengueFloor(seven)).toEqual([]);
    const eight = [...seven, mk("PAN")];
    expect(applyPahoDengueFloor(eight)).toHaveLength(8);
  });
});
