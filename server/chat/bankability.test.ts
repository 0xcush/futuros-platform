import { describe, expect, test } from "bun:test";
import { currency, matchInstrumentsByTicket, turnoverRisk } from "./tools-action.js";

// Instrument shapes mirror real records in public/data/financing-instruments/.
const IDB_INVESTMENT = {
  slug: "idb-investment-loan",
  name_es: "BID · Préstamo de Inversión (LON)",
  name_en: "IDB Investment Loan",
  issuer: "Banco Interamericano de Desarrollo (BID)",
  type: "concessional-loan",
  agency_tier: "multilateral-bank",
  ticket_min_usd: 5_000_000,
  ticket_max_usd: 500_000_000,
  ticket_range_label: "US$5 M · US$500 M",
  sectors: ["trabajo-economia", "salud"],
  countries_eligible: "all-LAC",
  application_url: "https://www.iadb.org/",
};
const IDB_LAB = {
  slug: "idb-lab-financing",
  name_es: "BID Lab · Financiamiento",
  type: "blended",
  agency_tier: "multilateral-bank",
  ticket_min_usd: 500_000,
  ticket_max_usd: 10_000_000,
  ticket_range_label: "US$500 k · US$10 M",
  sectors: ["trabajo-economia"],
  countries_eligible: "LAC",
  application_url: "https://bidlab.org/",
};
const FONPLATA = {
  slug: "fonplata-loan",
  name_es: "FONPLATA · Préstamo",
  type: "concessional-loan",
  ticket_min_usd: 2_000_000,
  ticket_max_usd: 100_000_000,
  ticket_range_label: "US$2 M · US$100 M",
  sectors: ["trabajo-economia"],
  // The one record whose eligibility is a delimited ISO2 grouping.
  countries_eligible: "Cuenca del Plata (AR/BO/BR/PY/UY)",
  application_url: "https://www.fonplata.org/",
};
const CORFO_CLOSED = {
  slug: "corfo-supercomputo-ia",
  name_es: "CORFO · Supercómputo IA",
  type: "grant",
  ticket_min_usd: 100_000,
  ticket_max_usd: 8_000_000,
  ticket_range_label: "US$100 k · US$8 M",
  sectors: ["trabajo-economia"],
  countries_eligible: "Chile",
  status: "closed",
  application_url: "https://www.corfo.cl/",
};
const CATALOG = [IDB_INVESTMENT, IDB_LAB, FONPLATA, CORFO_CLOSED];

// credit-cooperative-py-bo: the real Paraguayan pilot the product missed.
const PY_CAPEX = 4_800_000;

describe("matchInstrumentsByTicket", () => {
  test("buckets by strict ticket containment", () => {
    const r = matchInstrumentsByTicket(CATALOG, PY_CAPEX, "trabajo-economia", "PRY", "es");
    const fits = r.fits_ticket.map((i) => i.slug);
    expect(fits).toContain("idb-lab-financing");
    expect(fits).toContain("fonplata-loan");
    // US$4.8M is BELOW the sovereign investment window's US$5M floor. That is the
    // observation the corpus can compute and the bake-off answer missed: a
    // sub-5M pilot is lab/TC/grant territory, not a sovereign loan.
    expect(r.below_minimum.map((i) => i.slug)).toContain("idb-investment-loan");
    expect(fits).not.toContain("idb-investment-loan");
  });

  test("below_minimum carries the shortfall, so the answer can say 'needs bundling'", () => {
    const r = matchInstrumentsByTicket(CATALOG, PY_CAPEX, "trabajo-economia", "PRY", "es");
    const idb = r.below_minimum.find((i) => i.slug === "idb-investment-loan");
    expect(idb?.shortfall_usd).toBe(200_000);
  });

  test("above_maximum carries the excess, so the answer can say 'needs syndication'", () => {
    const r = matchInstrumentsByTicket(CATALOG, 140_000_000, "trabajo-economia", "PRY", "es");
    const lab = r.above_maximum.find((i) => i.slug === "idb-lab-financing");
    expect(lab?.excess_usd).toBe(130_000_000);
  });

  test("resolves the delimited-ISO2 grouping FONPLATA uses", () => {
    // PRY is inside "Cuenca del Plata (AR/BO/BR/PY/UY)"...
    expect(
      matchInstrumentsByTicket([FONPLATA], PY_CAPEX, "trabajo-economia", "PRY", "es").fits_ticket.length,
    ).toBe(1);
    // ...and Ecuador is NOT a member, which a live answer got wrong.
    expect(
      matchInstrumentsByTicket([FONPLATA], PY_CAPEX, "trabajo-economia", "ECU", "es").fits_ticket.length,
    ).toBe(0);
  });

  test("drops a closed window even when its ticket range fits", () => {
    const r = matchInstrumentsByTicket([CORFO_CLOSED], 4_000_000, "trabajo-economia", "CHL", "es");
    expect(r.fits_ticket).toEqual([]);
    expect(r.candidates_considered).toBe(0);
  });

  test("filters by sector", () => {
    const r = matchInstrumentsByTicket(CATALOG, 20_000_000, "medio-ambiente-clima", "PRY", "es");
    expect(r.candidates_considered).toBe(0);
  });

  test("NEVER returns a rate/tenor/grace/rating FIELD, because none exists", () => {
    const r = matchInstrumentsByTicket(CATALOG, PY_CAPEX, "trabajo-economia", "PRY", "es");
    const keys = new Set(r.fits_ticket.flatMap((row) => Object.keys(row)));
    for (const forbidden of ["rate", "tenor", "grace", "rating", "spread", "concessionality", "maturity", "amortization"]) {
      for (const k of keys) expect(k.toLowerCase()).not.toContain(forbidden);
    }
    // `type: "concessional-loan"` DOES survive, and must: it is the catalog's own
    // bucket label. What must never appear is a numeric concessionality grade, or
    // any suggestion the bucket is one.
    expect(r.fits_ticket.some((row) => row.type === "concessional-loan")).toBe(true);
    // And the note tells the model rather than leaving it to infer.
    expect(r.note).toContain("NO rate, tenor, grace period, concessionality grade or credit rating");
    expect(r.note).toContain("not a verified concessionality grade");
  });

  test("the note names the bundling finding when nothing fits", () => {
    const r = matchInstrumentsByTicket([IDB_INVESTMENT], 1_000_000, "salud", "PRY", "es");
    expect(r.fits_ticket).toEqual([]);
    expect(r.note).toContain("bundled");
  });

  test("deterministic: tightest window first, stable tie-break", () => {
    const a = matchInstrumentsByTicket(CATALOG, PY_CAPEX, "trabajo-economia", "PRY", "es");
    const b = matchInstrumentsByTicket([...CATALOG].reverse(), PY_CAPEX, "trabajo-economia", "PRY", "es");
    expect(a.fits_ticket.map((i) => i.slug)).toEqual(b.fits_ticket.map((i) => i.slug));
    // idb-lab (9.5M wide) before fonplata (98M wide).
    expect(a.fits_ticket[0]?.slug).toBe("idb-lab-financing");
  });
});

/* ── display caps must be disclosed ───────────────────────────────────────── */

// FIT_LIMIT is 6 and EDGE_LIMIT is 3. On the real portfolio those caps are not
// an edge case — replayed against financing-instruments/_index.json, 56 of the
// 68 pilots (82%) cut at least one bucket — and `candidates_considered` cannot
// reveal it, because it counts all three buckets at once. A shortlist that reads
// as the complete set of windows is the allocator-side version of the gap
// `countries_without_data` closes for compute.
const wideCatalog = (n: number) =>
  Array.from({ length: n }, (_, k) => ({
    slug: `inst-${k}`,
    name_es: `Instrumento ${k}`,
    name_en: `Instrument ${k}`,
    type: "loan",
    issuer: "TEST",
    sectors: ["trabajo-economia"],
    countries_eligible: "all-LAC",
    // Widening ranges, all strictly containing PY_CAPEX: k=0 is the tightest.
    ticket_min_usd: PY_CAPEX - 1_000_000 * (k + 1),
    ticket_max_usd: PY_CAPEX + 1_000_000 * (k + 1),
    application_url: "https://example.org/",
  }));

describe("matchInstrumentsByTicket — shortlist disclosure", () => {
  test("stays quiet when no cap bit", () => {
    const r = matchInstrumentsByTicket(CATALOG, PY_CAPEX, "trabajo-economia", "PRY", "es");
    expect(r.fits_ticket.length).toBeLessThanOrEqual(6);
    expect(r.buckets_truncated).toBeUndefined();
    expect(r.shortlist_note).toBeUndefined();
  });

  test("discloses shown-vs-matched when fits_ticket is cut", () => {
    const r = matchInstrumentsByTicket(wideCatalog(9), PY_CAPEX, "trabajo-economia", "PRY", "es");
    expect(r.fits_ticket).toHaveLength(6);
    expect(r.buckets_truncated?.fits_ticket).toEqual({ shown: 6, matched: 9 });
    expect(r.shortlist_note).toContain("SHORTLIST");
  });

  test("a cut bucket is never reported as the full option set", () => {
    const r = matchInstrumentsByTicket(wideCatalog(9), PY_CAPEX, "trabajo-economia", "PRY", "es");
    // The failure this prevents: six rows + considered=9 reads as "nine eligible,
    // six of which fit", when in fact all nine fit. The model must be told.
    expect(r.candidates_considered).toBe(9);
    expect(r.shortlist_note).toMatch(/never count them/i);
  });

  test("discloses the edge caps too, and only the buckets actually cut", () => {
    // Every window's ceiling is below this capex → all 9 land in above_maximum,
    // none in fits_ticket, so only above_maximum may be reported as truncated.
    const r = matchInstrumentsByTicket(wideCatalog(9), 500_000_000, "trabajo-economia", "PRY", "es");
    expect(r.above_maximum).toHaveLength(3);
    expect(r.buckets_truncated?.above_maximum).toEqual({ shown: 3, matched: 9 });
    expect(r.buckets_truncated?.fits_ticket).toBeUndefined();
    expect(r.buckets_truncated?.below_minimum).toBeUndefined();
  });

  test("the note's ordering claim holds: what is dropped is a wider window, never a better fit", () => {
    const r = matchInstrumentsByTicket(wideCatalog(9), PY_CAPEX, "trabajo-economia", "PRY", "es");
    // wideCatalog widens with k, so the six tightest are inst-0..inst-5.
    expect(r.fits_ticket.map((i) => i.slug)).toEqual(["inst-0", "inst-1", "inst-2", "inst-3", "inst-4", "inst-5"]);
    expect(r.shortlist_note).toContain("never a better fit");
  });
});

describe("currency — the as-of stamp derived from last_updated", () => {
  const now = new Date("2026-08-17T00:00:00Z");

  test("recent inside 30 days", () => {
    const c = currency("2026-08-01", now);
    expect(c.currency).toBe("recent");
    expect(c.verified_days_ago).toBe(16);
    expect(c.verified_as_of).toBe("2026-08-01");
  });

  test("aging past 30 days — the median profile is ~66 days old", () => {
    expect(currency("2026-06-12", now).currency).toBe("aging");
  });

  test("unverified past 90 days", () => {
    expect(currency("2026-01-10", now).currency).toBe("unverified");
  });

  test("a missing or unparseable stamp is unverified, never assumed fresh", () => {
    expect(currency(undefined, now).currency).toBe("unverified");
    expect(currency("", now).currency).toBe("unverified");
    expect(currency("not-a-date", now).currency).toBe("unverified");
    expect(currency(undefined, now).verified_as_of).toBeNull();
  });

  test("the two reported ministry failures both read as NOT recent", () => {
    // min-economia-bra and min-salud-ecu both carry last_updated 2026-06-12 and
    // both named a minister who had already been replaced.
    expect(currency("2026-06-12", now).currency).not.toBe("recent");
  });
});

describe("turnoverRisk — narrow by design", () => {
  const now = new Date("2026-08-17T00:00:00Z");
  const elections = [
    { iso3: "COL", date: "2026-05-31", level: "national-presidential", status: "completed" },
    { iso3: "ECU", date: "2025-11-16", level: "constitutional-referendum", status: "completed" },
    { iso3: "BRA", date: "2026-10-04", level: "national-presidential", status: "scheduled" },
  ];

  test("flags a minister when a matching national vote has already happened", () => {
    const r = turnoverRisk("ministro", "2026-01-28", elections, now);
    expect(r?.turnover_risk.election_date).toBe("2026-05-31");
    expect(r?.turnover_risk.level).toBe("national-presidential");
  });

  test("does NOT flag on a referendum: it replaces nobody", () => {
    expect(turnoverRisk("ministro", "2025-06-01", [elections[1]], now)).toBeNull();
  });

  test("does NOT flag on a SCHEDULED election that has not happened", () => {
    expect(turnoverRisk("ministro", "2026-03-20", [elections[2]], now)).toBeNull();
  });

  test("ignores non-electoral roles — the naive join flagged 73% of the directory", () => {
    for (const role of ["empresario", "activista", "academico", "periodista"]) {
      expect(turnoverRisk(role, "2020-01-01", elections, now)).toBeNull();
    }
  });

  test("needs a role_since to compare against", () => {
    expect(turnoverRisk("ministro", null, elections, now)).toBeNull();
  });

  test("an election BEFORE the person took office is not a turnover signal", () => {
    expect(turnoverRisk("ministro", "2026-07-01", elections, now)).toBeNull();
  });
});
