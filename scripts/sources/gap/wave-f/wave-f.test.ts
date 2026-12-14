import { expect, test } from "bun:test";
import { WAVE_F_ADAPTERS } from "./index";
import { GAP_F_SOURCE_REGISTRY, GAP_F_PREFIX_RULES } from "../../../../src/lib/gap-sources-f";
import { GAP_SOURCE_REGISTRY, GAP_PREFIX_RULES } from "../../../../src/lib/gap-sources";
import { ISO3_COUNTRIES } from "../../lib";
import { CIVICUS_NAME_TO_ISO3, civicusSlug, civicusCountryUrl } from "./civicus";
import { DHS_ISO3_TO_CODE, DHS_CODE_TO_ISO3 } from "./dhs-nutrition";
import { scoresFromLandingHtml, AI_INDEX_LANDINGS } from "./ai-indices";
import { CHILE_CANDIDATE_FLOWS } from "./chile-health-innovation";
import { seriesFromRicytPayload } from "./ricyt";
import { adapterAiIndices } from "./ai-indices";

const PRODUCING = new Set([
  "JME wasting (WHO GHO NUTRITION_WH_2)",
  "UNESCO UIS higher education (GER.5T8)",
  "DHS StatCompiler child nutrition",
  "CIVICUS Monitor civic space",
  "Ember electricity fill",
  "IRENA generation and RE share",
  "RICYT CyT comparative API",
  "CARICOM education enrolment + GPI",
  "ILIA CEPAL/CENIA AI index",
]);

const HONEST_GAP = new Set([
  "AI indices Oxford GARI (honest gap)",
  "Chile INE.Stat health/innovation (honest gap)",
  "ENDI Ecuador (honest gap)",
]);

test("wave F registers producing + honest-gap adapters", () => {
  const names = WAVE_F_ADAPTERS.map((a) => a.name);
  expect(names.length).toBeGreaterThanOrEqual(10);
  for (const n of PRODUCING) expect(names).toContain(n);
  for (const n of HONEST_GAP) expect(names).toContain(n);
});

test("every producing adapter source_key has a registry entry and a prefix", async () => {
  // Static contract: registry keys the adapters will emit.
  const requiredKeys = ["JME_WASTING", "DHS", "CIVICUS", "RICYT", "CARICOM_STATS"];
  for (const key of requiredKeys) {
    expect(GAP_F_SOURCE_REGISTRY[key], key).toBeDefined();
    expect(GAP_SOURCE_REGISTRY[key], `merged ${key}`).toBeDefined();
    expect(GAP_F_SOURCE_REGISTRY[key].url_root.length).toBeGreaterThan(8);
    expect(GAP_F_SOURCE_REGISTRY[key].methodology.length).toBeGreaterThan(80);
  }
  // UIS / Ember / IRENA reuse built-in keys; prefixes must still land in the
  // merged GAP table so a WB refresh cannot drop the new citations.
  const requiredPrefixes = [
    "jme-wasting-",
    "dhs-stunting-",
    "civicus-score-",
    "uis-ger-5t8-",
    "ember-fossil-pct-",
    "irena-re-generation-",
    "ember-",
    "irena-",
    "ricyt-",
    "caricom-",
  ];
  const pfx = new Set(GAP_PREFIX_RULES.map(([p]) => p));
  for (const p of requiredPrefixes) {
    expect(pfx.has(p) || GAP_F_PREFIX_RULES.some(([q]) => q === p), p).toBe(true);
  }
});

test("CIVICUS name map covers all 25 coverage countries exactly once", () => {
  const isos = Object.values(CIVICUS_NAME_TO_ISO3);
  expect(new Set(isos).size).toBe(25);
  for (const iso of ISO3_COUNTRIES) {
    expect(isos, iso).toContain(iso);
  }
  expect(civicusSlug("El Salvador")).toBe("el-salvador");
  expect(civicusSlug("Trinidad and Tobago")).toBe("trinidad-and-tobago");
  expect(civicusSlug("Dominican Republic")).toBe("dominican-republic");
  expect(civicusCountryUrl("BRA")).toBe("https://monitor.civicus.org/country/brazil/");
  expect(civicusCountryUrl("BRA")).not.toBe("https://monitor.civicus.org/");
});

test("DHS country map is the 13 StatCompiler geos, invertible", () => {
  expect(Object.keys(DHS_ISO3_TO_CODE).length).toBe(13);
  for (const [iso, code] of Object.entries(DHS_ISO3_TO_CODE)) {
    expect(DHS_CODE_TO_ISO3[code]).toBe(iso);
    expect(ISO3_COUNTRIES as readonly string[]).toContain(iso);
  }
  // The 12 geos without a DHS code are a named gap, not a silent omit.
  const missing = (ISO3_COUNTRIES as readonly string[]).filter((i) => !DHS_ISO3_TO_CODE[i]);
  expect(missing.length).toBe(12);
  expect(missing).toContain("ECU");
  expect(missing).toContain("CHL");
  expect(missing).toContain("ARG");
});

test("RICYT payload parser scales GERD fractions and maps ISO2→ISO3", () => {
  const payload = {
    indicators: [{
      unit: "PERCENTAGE",
      countries: [
        {
          id: "AR",
          is_region: false,
          rows: [{
            id: "ID",
            name_en: "R&D",
            values: { "2022": "0.0055", "2023": "0.0060" },
          }],
        },
        {
          id: "XX",
          is_region: true,
          rows: [{ id: "ID", values: { "2023": "0.01" } }],
        },
      ],
    }],
  };
  const by = seriesFromRicytPayload(payload, { rowId: "ID", scale: 100 });
  const vals = by.get("ARG")?.map((p) => p.value) ?? [];
  expect(vals.length).toBe(2);
  expect(vals[0]).toBeCloseTo(0.55, 10);
  expect(vals[1]).toBeCloseTo(0.6, 10);
  expect(by.has("XX" as never)).toBe(false);
});

test("AI landing HTML without a spreadsheet emits no scores", () => {
  expect(scoresFromLandingHtml(null)).toEqual([]);
  expect(scoresFromLandingHtml("<html><p>ILIA 2025</p></html>")).toEqual([]);
  expect(scoresFromLandingHtml("<html><a href='/report.pdf'>PDF</a></html>")).toEqual([]);
  // A .xlsx *link* is still not a parsed table — wave F must not invent rows.
  expect(scoresFromLandingHtml("<a href='https://example.com/ilia.xlsx'>x</a>")).toEqual([]);
  expect(Object.keys(AI_INDEX_LANDINGS)).toEqual(["GDB"]);
});

test("Chile health/innovation candidates are not the live unemployment flows", () => {
  expect(CHILE_CANDIDATE_FLOWS).not.toContain("ENE_TD");
  expect(CHILE_CANDIDATE_FLOWS).not.toContain("INF_OI");
});

// A live probe must never gate the build. This test's job is to assert that OUR
// adapter does not invent rows — not that three third-party sites are reachable.
// It used to await the network with no budget of its own, so when ILIA/GIRAI/GDB
// were slow it burned bun's global 15s timeout and failed. `prebuild` runs the
// suite, so that failure took the whole data pipeline down with it: 7 of the last
// 23 social-pulse-ingest runs died this way, and the only symptom was data
// quietly going stale. A third party's uptime is not a defect in this repo.
//
// So: give the probe its own budget, well under the global timeout. If the
// upstreams are slow or refuse, SKIP. If they answer, still assert — that is the
// part with real value, because it catches the adapter starting to emit rows.
// Overridable so the skip path itself is testable: PROBE_BUDGET_MS=1 forces it.
const PROBE_BUDGET_MS = Number(process.env.PROBE_BUDGET_MS ?? 8_000);
const UPSTREAM_UNREACHABLE = Symbol("upstream-unreachable");

test("AI indices adapter emits no scores (live probe)", async () => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<typeof UPSTREAM_UNREACHABLE>((resolve) => {
    timer = setTimeout(() => resolve(UPSTREAM_UNREACHABLE), PROBE_BUDGET_MS);
  });

  let data: unknown;
  try {
    data = await Promise.race([adapterAiIndices.run(), deadline]);
  } catch {
    return; // upstream errored or refused — not ours to fail on
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (data === UPSTREAM_UNREACHABLE) return; // slow upstream — never gate on it
  expect(data).toEqual([]);
});
