import { describe, expect, test } from "bun:test";
import {
  DETER_MONTHLY_URL,
  deterSignal,
  fmtInt,
  fmtNum,
  lastCompleteMonth,
  parseDeterMonthly,
  parseProdesRates,
  parseTraceRankings,
  periodEndDate,
  prodesRatesUrl,
  prodesSignal,
  traceRankingsUrl,
  traceSignal,
  upsertEarthObsSignals,
} from "./bake-earthobs-signals";
import {
  EARTH_OBS_DEFAULT_MAX_AGE_DAYS,
  EARTH_OBS_MAX_AGE_DAYS,
  EARTH_OBS_SIGNAL_SOURCES,
  earthObsSignalStale,
  earthObsSignalViolation,
  type Signal,
} from "./sources/lib";
import { mergeSignals } from "./bake-signals";

// All fixtures inline — no network (bun test gates prebuild; see CLAUDE.md).

const BRA_NAMES = { es: "Brasil", en: "Brazil", pt: "Brasil" };
const T0 = "2026-09-01T00:00:00.000Z";

describe("formatting", () => {
  test("fmtNum uses decimal comma for ES/PT and dot for EN", () => {
    expect(fmtNum(278.739, true)).toBe("278,7");
    expect(fmtNum(278.739, false)).toBe("278.7");
    expect(fmtNum(1.04, true)).toBe("1,0");
  });

  test("periodEndDate lands on the true last day, leap years included", () => {
    expect(periodEndDate("2025-06")).toBe("2025-06-30");
    expect(periodEndDate("2024-02")).toBe("2024-02-29");
    expect(periodEndDate("2025-12")).toBe("2025-12-31");
  });
});

describe("parseTraceRankings", () => {
  const body = {
    totals: { gas: "co2e_100yr", emissionsQuantity: 6065403896.49 },
    rankings: [
      { rank: 1, country: "CHN", emissionsQuantity: 1200000000 },
      { rank: 5, country: "BRA", emissionsQuantity: 278739412.83 },
      { rank: 40, country: "ARG", emissionsQuantity: 30123456.7 },
      { rank: 200, country: "SUR", emissionsQuantity: 0 }, // zero → omitted, never a "0 Mt" fact
      { rank: 201, country: "GUY", emissionsQuantity: null },
    ],
  };

  test("keeps only requested ISO3s with finite positive values", () => {
    const parsed = parseTraceRankings(body, ["BRA", "ARG", "SUR", "GUY"]);
    expect(parsed).not.toBeNull();
    expect([...parsed!.byIso3.keys()].sort()).toEqual(["ARG", "BRA"]);
    expect(parsed!.byIso3.get("BRA")).toBeCloseTo(278739412.83);
  });

  test("an unpublished month (zero global total) parses to null, not zeros", () => {
    expect(parseTraceRankings({ totals: { emissionsQuantity: 0 }, rankings: body.rankings }, ["BRA"])).toBeNull();
    expect(parseTraceRankings({ totals: {}, rankings: [] }, ["BRA"])).toBeNull();
    expect(parseTraceRankings(null, ["BRA"])).toBeNull();
  });
});

describe("traceSignal", () => {
  const s = traceSignal("BRA", 278739412.83, "2025-06", BRA_NAMES, T0);

  test("figure is verbatim inside claim_es and passes the structural gate", () => {
    expect(s.figure).toBe("278,7 Mt CO₂e");
    expect(s.claim_es).toContain(s.figure!);
    expect(earthObsSignalViolation(s)).toBeNull();
  });

  test("cites the exact per-month API GET on an allowlisted host", () => {
    expect(s.source_url).toBe(traceRankingsUrl("2025-06"));
    expect(s.source_url).toBe(
      "https://api.climatetrace.org/v7/rankings/countries?gas=co2e_100yr&start=2025-06&end=2025-06",
    );
    expect(s.source_name).toBe("Climate TRACE");
  });

  test("shape: earth_obs type, month-end date, deterministic ids, trilingual claims", () => {
    expect(s.type).toBe("earth_obs");
    expect(s.date).toBe("2025-06-30");
    expect(s.id).toMatch(/^sig-[0-9a-f]{12}$/);
    expect(s.doc_id).toMatch(/^earthobs-[0-9a-f]{12}$/);
    expect(s.confidence).toBe(1);
    expect(s.claim_en).toContain("278.7 Mt CO₂e");
    expect(s.claim_pt).toContain("278,7 Mt CO₂e");
    // Same inputs → same signal (idempotent re-bakes).
    expect(traceSignal("BRA", 278739412.83, "2025-06", BRA_NAMES, T0)).toEqual(s);
  });
});

describe("earthObsSignalViolation", () => {
  const good = traceSignal("ARG", 30123456.7, "2025-06", { es: "Argentina", en: "Argentina", pt: "Argentina" }, T0);

  test("rejects non-allowlisted hosts, http, bad dates, and unanchored figures", () => {
    expect(earthObsSignalViolation({ ...good, source_url: "https://evil.example/x" })).toContain("not an allowlisted");
    expect(earthObsSignalViolation({ ...good, source_url: good.source_url.replace("https:", "http:") })).toContain("https");
    expect(earthObsSignalViolation({ ...good, date: "2025-06" })).toContain("YYYY-MM-DD");
    expect(earthObsSignalViolation({ ...good, figure: "999 Mt CO₂e" })).toContain("not verbatim in claim_es");
    expect(earthObsSignalViolation({ ...good, source_url: "not a url" })).toContain("not a URL");
  });

  test("rejects the hand-edit vectors: self-published Zenodo, foreign cell, invented source, divergent translation", () => {
    // Zenodo mints DOIs for arbitrary uploads — deliberately NOT provenance here.
    expect(earthObsSignalViolation({ ...good, source_url: "https://zenodo.org/records/15014790" })).toContain("not an allowlisted");
    expect(earthObsSignalViolation({ ...good, parameter: "seguridad" })).toContain("is not medio-ambiente-clima");
    expect(earthObsSignalViolation({ ...good, source_name: "Fuente Inventada" })).toContain("not a known earth-obs source");
    expect(
      earthObsSignalViolation({ ...good, claim_en: "Argentina: Climate TRACE estimates 999.9 Mt CO₂e in June 2025." }),
    ).toContain("not present in claim_en");
  });
});

function llmSignal(over: Partial<Signal>): Signal {
  return {
    id: "sig-aaaaaaaaaaaa",
    type: "incident",
    claim_es: "x",
    claim_en: "x",
    date: "2026-07-01",
    geography_id: "BRA",
    parameter: "medio-ambiente-clima",
    source_url: "https://example.com/nota",
    source_name: "example.com",
    confidence: 0.9,
    extracted_at: T0,
    doc_id: "exa-000000000000",
    ...over,
  };
}

describe("upsertEarthObsSignals", () => {
  const oldTrace = traceSignal("BRA", 260000000, "2025-05", BRA_NAMES, T0);
  const newTrace = traceSignal("BRA", 278739412.83, "2025-06", BRA_NAMES, T0);
  const otherObs = { ...traceSignal("BRA", 1, "2025-06", BRA_NAMES, T0), source_name: "INPE / TerraBrasilis" };
  const llm = llmSignal({});

  test("replaces same-source earth_obs, keeps LLM signals and other obs sources", () => {
    const next = upsertEarthObsSignals([oldTrace, otherObs, llm], [newTrace], ["Climate TRACE"]);
    expect(next).toContain(llm);
    expect(next).toContain(otherObs);
    expect(next).toContain(newTrace);
    expect(next).not.toContain(oldTrace);
  });

  test("sorts date-desc like bake-signals' writeSignals", () => {
    const next = upsertEarthObsSignals([llm], [newTrace], ["Climate TRACE"]);
    expect(next.map((s) => s.date)).toEqual(["2026-07-01", "2025-06-30"]);
  });
});

describe("INPE DETER", () => {
  test("lastCompleteMonth steps back one month, across years", () => {
    expect(lastCompleteMonth("2026-08-21")).toBe("2026-07");
    expect(lastCompleteMonth("2026-01-05")).toBe("2025-12");
  });

  const deterBody = {
    type: "FeatureCollection",
    updated_date: "2026-08-21",
    features: [
      { properties: { cl: "DESMATAMENTO_CR", ar: 150.5, y: "26", m: "07", uf: "PA", np: 3 } },
      { properties: { cl: "MINERACAO", ar: 60.4, y: "26", m: "07", uf: "MT", np: 1 } },
      { properties: { cl: "CORTE_SELETIVO", ar: 999, y: "26", m: "07", uf: "AC", np: 2 } }, // degradation class → excluded
      { properties: { cl: "DESMATAMENTO_VEG", ar: 10, y: "26", m: "08", uf: "PA", np: 1 } }, // partial month, other bucket
    ],
  };

  test("parseDeterMonthly sums only deforestation/mining classes per month", () => {
    const parsed = parseDeterMonthly(deterBody);
    expect(parsed).not.toBeNull();
    expect(parsed!.updatedDate).toBe("2026-08-21");
    expect(parsed!.monthlyKm2.get("2026-07")).toBeCloseTo(210.9);
    expect(parsed!.monthlyKm2.get("2026-08")).toBeCloseTo(10);
  });

  test("parseDeterMonthly rejects bodies without a valid updated_date", () => {
    expect(parseDeterMonthly({ ...deterBody, updated_date: "" })).toBeNull();
    expect(parseDeterMonthly({ updated_date: "2026-08-21", features: [] })).toBeNull();
  });

  test("deterSignal: figure verbatim, latest-alert date, structural gate passes", () => {
    const s = deterSignal(210.9, "2026-07", "2026-08-21", T0);
    expect(s.figure).toBe("210,9 km²");
    expect(s.claim_es).toContain(s.figure!);
    expect(s.claim_es).toContain("último aviso: 21 de agosto de 2026");
    expect(s.date).toBe("2026-08-21"); // the strip's "última alerta" value
    expect(s.source_url).toBe(DETER_MONTHLY_URL);
    expect(s.source_name).toBe("INPE / DETER");
    expect(earthObsSignalViolation(s)).toBeNull();
  });
});

describe("INPE PRODES", () => {
  const ratesBody = {
    name: "PRODES LEGAL AMAZON",
    clazz: "deforestation_rates",
    periods: [
      {
        startDate: { year: 2023, month: 8, day: 1 },
        endDate: { year: 2024, month: 7, day: 31 },
        features: [{ loi: 1, loiname: 18278, areas: [{ type: 1, area: 6288 }] }],
      },
      {
        startDate: { year: 2024, month: 8, day: 1 },
        endDate: { year: 2025, month: 7, day: 31 },
        features: [
          { loi: 1, loiname: 18278, areas: [{ type: 1, area: 3000 }] },
          { loi: 1, loiname: 18279, areas: [{ type: 1, area: 2731 }] },
        ],
      },
    ],
  };

  test("parseProdesRates picks the latest period and sums its state areas", () => {
    const parsed = parseProdesRates(ratesBody);
    expect(parsed).toEqual({ startYear: 2024, endYear: 2025, km2: 5731 });
    expect(parseProdesRates({ periods: [] })).toBeNull();
    expect(parseProdesRates(null)).toBeNull();
  });

  test("parseProdesRates ignores non-state rows (a future loi!=1 aggregate must not double the sum)", () => {
    const withAggregate = structuredClone(ratesBody) as any;
    withAggregate.periods[1].features.push({ loi: 0, loiname: 99999, areas: [{ type: 1, area: 5731 }] });
    expect(parseProdesRates(withAggregate)!.km2).toBe(5731);
  });

  test("prodesSignal: ES thousands separator verbatim in claim, gate passes", () => {
    const s = prodesSignal({ startYear: 2024, endYear: 2025, km2: 5731 }, prodesRatesUrl(2025), T0);
    expect(s.figure).toBe("5.731 km²");
    expect(s.claim_es).toContain("5.731 km²");
    expect(s.claim_en).toContain("5,731 km²");
    expect(s.date).toBe("2025-07-31");
    expect(s.source_name).toBe("INPE / PRODES");
    expect(earthObsSignalViolation(s)).toBeNull();
    expect(fmtInt(987, true)).toBe("987");
  });
});

describe("bake-signals deletion passes exempt earth_obs", () => {
  test("mergeSignals keeps earth_obs even when its URL is outside the doc window", () => {
    const obs = traceSignal("BRA", 278739412.83, "2025-06", BRA_NAMES, T0);
    const staleLlm = llmSignal({ source_url: "https://gone.example/rotated-out" });
    const merged = mergeSignals([obs, staleLlm], [], new Map(), Date.now());
    expect(merged).toContain(obs);       // deterministic lane survives
    expect(merged).not.toContain(staleLlm); // LLM doc-window rule unchanged
  });
});

describe("earth-obs age cap (prune-stale-signals lane)", () => {
  // The cap exists because earth_obs has no document window to age out of:
  // without it a dead upstream leaves its last reading on screen forever.
  const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

  test("a fresh monthly signal is not stale", () => {
    const s = traceSignal("BRA", 278739412.83, "2026-06", BRA_NAMES, T0);
    expect(s.date).toBe("2026-06-30");
    expect(earthObsSignalStale(s, at("2026-09-08"))).toBeNull();
  });

  test("Climate TRACE goes stale one day past its 365d cap, not before", () => {
    const s = traceSignal("BRA", 278739412.83, "2025-06", BRA_NAMES, T0); // date 2025-06-30
    expect(earthObsSignalStale(s, at("2026-06-30"))).toBeNull();          // exactly 365d
    expect(earthObsSignalStale(s, at("2026-07-01"))).toContain("366d old");
    expect(earthObsSignalStale(s, at("2026-07-01"))).toContain("365d cap for Climate TRACE");
  });

  test("the CURRENT PRODES signal survives: a flat ~400d cap would delete live data", () => {
    // date is the reference period END (2025-07-31); the rate publishes ~Nov
    // 2025 and stands until its successor lands ~Nov 2026.
    const s = prodesSignal({ startYear: 2024, endYear: 2025, km2: 5731 }, prodesRatesUrl(2025), T0);
    expect(s.date).toBe("2025-07-31");
    const ageOnAudit = Math.floor((at("2026-09-08").getTime() - at("2025-07-31").getTime()) / 86_400_000);
    expect(ageOnAudit).toBe(404);                        // past 400, and still correct
    expect(earthObsSignalStale(s, at("2026-09-08"))).toBeNull();
    expect(earthObsSignalStale(s, at("2026-11-15"))).toBeNull(); // successor lands about here
  });

  test("PRODES still expires once its successor is long overdue", () => {
    const s = prodesSignal({ startYear: 2024, endYear: 2025, km2: 5731 }, prodesRatesUrl(2025), T0);
    expect(earthObsSignalStale(s, at("2027-02-01"))).toBeNull();               // exactly 550d
    // Successor was due ~Nov 2026; by March 2027 it is months overdue.
    expect(earthObsSignalStale(s, at("2027-03-01"))).toContain("550d cap for INPE / PRODES");
  });

  test("DETER carries the monthly cap", () => {
    const s = deterSignal(320.5, "2025-08", "2025-09-03", T0);
    expect(earthObsSignalStale(s, at("2026-08-25"))).toBeNull();
    expect(earthObsSignalStale(s, at("2026-10-01"))).toContain("365d cap for INPE / DETER");
  });

  test("every allowlisted source has an explicit cadence cap", () => {
    // The structural allowlist and the cap table are two lists that must agree.
    // `EARTH_OBS_MAX_AGE_DAYS` is keyed by `EarthObsSource`, so adding a source
    // without a cap is a typecheck failure; this asserts the runtime shape too,
    // because the default is only safe for a MONTHLY feed — an annual source
    // silently inheriting 365 days would be pruned while still current, which is
    // the PRODES-at-404-days defect the per-source cap exists to prevent.
    expect(Object.keys(EARTH_OBS_MAX_AGE_DAYS).sort()).toEqual(
      [...EARTH_OBS_SIGNAL_SOURCES].sort(),
    );
  });

  test("an unknown source label falls back to the tightest cap, never a laxer one", () => {
    const cap = Math.min(...Object.values(EARTH_OBS_MAX_AGE_DAYS));
    expect(EARTH_OBS_DEFAULT_MAX_AGE_DAYS).toBe(cap);
    const s = { date: "2025-01-01", source_name: "Some Future Sensor" };
    expect(earthObsSignalStale(s, at("2026-06-01"))).toContain(`${cap}d cap`);
  });

  test("a malformed or missing date is the structural gate's job, not the clock's", () => {
    // Reporting it here too would prune it under a misleading reason.
    expect(earthObsSignalStale({ date: "not-a-date", source_name: "Climate TRACE" }, at("2026-09-08"))).toBeNull();
    expect(earthObsSignalStale({ source_name: "Climate TRACE" }, at("2026-09-08"))).toBeNull();
    expect(earthObsSignalViolation({ ...traceSignal("BRA", 1e9, "2026-06", BRA_NAMES, T0), date: "not-a-date" }))
      .toContain("not YYYY-MM-DD");
  });

  test("the LLM lane never reaches the cap: it stays document-bound", () => {
    // earthObsSignalStale is only ever called on type === "earth_obs"; an LLM
    // signal older than any cap keeps expiring by its document window instead.
    const old = llmSignal({ date: "2020-01-01" });
    const merged = mergeSignals([old], [], new Map(), Date.now());
    expect(merged).not.toContain(old);
  });
});
