import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ISO3_COUNTRIES, parseCsv } from "../../lib";
import {
  HRMI_ESR_CSV_URL,
  HRMI_PICKS,
  adapterHrmiEsrRights,
  assertHrmiEsrShape,
  hrmiByCountry,
  hrmiCountryUrl,
  hrmiIndicatorsFromRows,
} from "./hrmi-esr-rights";
import { PREFIXES, SOURCES } from "./hrmi-esr-rights.meta";

// Verbatim rows from esr-scores_2022_final.csv @ dfdb7187 (fetched 2026-09-30).
const rows = parseCsv(
  readFileSync(join(import.meta.dir, "fixtures/hrmi-esr-scores-sample.csv"), "utf8"),
);

test("adapter + specs are well-formed", () => {
  expect(adapterHrmiEsrRights.name).toContain("HRMI");
  expect(HRMI_ESR_CSV_URL).toMatch(/hrmi-dataportal-data\/[0-9a-f]{40}\/data\/esr-scores_2022_final\.csv$/);
  const valid = new Set([
    "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
    "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
    "cohesion-social-inclusion", "gobernanza-democratica",
  ]);
  const ids = new Set<string>();
  for (const p of HRMI_PICKS) {
    ids.add(p.spec.id);
    for (const s of p.spec.pillars) expect(valid.has(s)).toBe(true);
    expect(p.spec.source_key).toBe("HRMI");
    expect(p.spec.good_direction).toBe("up");
    for (const f of [p.spec.source_name, p.spec.label_es, p.spec.label_en]) expect(f).not.toContain("—");
  }
  expect(ids.size).toBe(HRMI_PICKS.length);
});

test("HRMI source meta + every citation prefix resolves", () => {
  const meta = SOURCES.HRMI;
  expect(meta).toBeDefined();
  expect(meta.license).toBe("non-commercial");
  expect(meta.methodology.length).toBeGreaterThan(80);
  expect(meta.methodology_en?.length ?? 0).toBeGreaterThan(80);
  expect(meta.methodology_pt?.length ?? 0).toBeGreaterThan(80);
  for (const p of HRMI_PICKS) {
    const cid = `${p.spec.citation_prefix}-mex-2019`;
    expect(PREFIXES.some(([pre, key]) => cid.startsWith(pre) && key === "HRMI")).toBe(true);
  }
});

test("per-country URL is a deep link, never url_root", () => {
  const root = SOURCES.HRMI.url_root;
  for (const iso of ISO3_COUNTRIES) {
    const u = hrmiCountryUrl(iso);
    expect(u).not.toBe(root);
    expect(u.endsWith(`/country/${iso}`)).toBe(true);
  }
});

test("parser takes Core/All/immediate-duty only, real values", () => {
  const educ = hrmiByCountry(rows, "Education");
  expect(educ.get("MEX")).toEqual([{ year: 2019, value: 83.7752 }]); // not the HiY 55.6254
  const work = hrmiByCountry(rows, "Work");
  expect(work.get("MEX")).toEqual([
    { year: 2018, value: 90.8569 },
    { year: 2019, value: 90.8569 },
  ]);
  expect(work.get("BRA")?.at(-1)).toEqual({ year: 2019, value: 88.9442 });
});

test("drops non-LAC, blanks and NA; no imputation", () => {
  const extra = [
    ...rows,
    { ...rows[1], country_code: "ABW", metric_code: "Work", standard: "Core", group: "All", score_wrt_immediate_duty: "50" },
    { ...rows[1], country_code: "URY", metric_code: "Work", standard: "Core", group: "All", year: "2019", score_wrt_immediate_duty: "" },
    { ...rows[1], country_code: "PRY", metric_code: "Work", standard: "Core", group: "All", year: "2019", score_wrt_immediate_duty: "NA" },
  ];
  const work = hrmiByCountry(extra, "Work");
  expect(work.has("ABW")).toBe(false);
  expect(work.has("URY")).toBe(false);
  expect(work.has("PRY")).toBe(false);
  expect([...work.keys()].sort()).toEqual(["BRA", "MEX"]);
});

test("8-country floor: Housing (9 geos) ships, Work (2) and QoL (1) are skipped", () => {
  const data = hrmiIndicatorsFromRows(rows);
  expect(data.map((d) => d.spec.id)).toEqual(["hrmi_esr_housing"]);
  const h = data[0];
  expect(h.byCountry.size).toBe(9);
  expect(h.byCountry.get("CHL")?.at(-1)).toEqual({ year: 2019, value: 99.802 });
  expect(h.spec.source_url("BOL")).toBe("https://rightstracker.org/en/country/BOL");
});

test("shape guard fails loudly on header drift or empty body", () => {
  expect(() => assertHrmiEsrShape([])).toThrow(/no rows/);
  const drifted = rows.map(({ score_wrt_immediate_duty: _drop, ...rest }) => rest);
  expect(() => assertHrmiEsrShape(drifted)).toThrow(/score_wrt_immediate_duty/);
  expect(assertHrmiEsrShape(rows).length).toBe(rows.length);
});
