// Data-integrity and arithmetic tests for the international-response data.
//
// These run against the REAL baked files, because that is what ships: a test
// fixture could pass while the bake drifts. Four disciplines are pinned:
//
//   1. Currency-unit integrity — no bare numbers anywhere in the data set.
//   2. Status aggregation — offers, confirmations and disbursements never mix,
//      currencies never merge, and nothing official claims `desembolsado`.
//   3. TRM conversion — COP→USD only through the certified baked rate.
//   4. The `denegado` entry is on the record with its citation and note.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CatDdoTermsFile, PledgesFile, TrmFile } from "@/types/colombia-pledges";
import type { CitationsRealFile } from "@/lib/colombia-real-data";
import { amountBase, copToUsd, formatBaseInMillions, isMonetary, totalsByStatus, unquantified } from "../math";
import { CONTEXT_FIGURES } from "../context";

const ROOT = new URL("../../../../../..", import.meta.url).pathname;
const read = <T,>(p: string): T => JSON.parse(readFileSync(join(ROOT, p), "utf8")) as T;

const pledgesFile = read<PledgesFile>("public/data/colombia/real/pledges.json");
const termsFile = read<CatDdoTermsFile>("public/data/colombia/real/cat-ddo-terms.json");
const trmFile = read<TrmFile>("public/data/colombia/real/trm.json");
const citations = read<CitationsRealFile>("public/data/colombia/citations-real.json");
const corpus = read<{ context_figures: Array<{ id: string; amount: number; currency: string; unit: string }> }>(
  "public/data/colombia/corpus/financiamiento-internacional-2026-08-13.json",
);

const i18n = {
  es: read<Record<string, string>>("src/i18n/es/routes-colombia-o.json"),
  en: read<Record<string, string>>("src/i18n/en/routes-colombia-o.json"),
  pt: read<Record<string, string>>("src/i18n/pt/routes-colombia-o.json"),
};

const pledges = pledgesFile.pledges;
const citationIds = new Set(citations.citations.map((c) => c.id));

describe("currency-unit integrity (no bare numbers)", () => {
  test("every quantified amount names its scale unit", () => {
    for (const row of pledges) {
      if (row.amount !== null) {
        expect(row.unit, `${row.pledge_id} has an amount without a unit`).toBeTruthy();
        expect(row.amount).toBeGreaterThan(0);
      } else {
        expect(row.currency, `${row.pledge_id}: currency without amount`).toBeNull();
        expect(row.unit, `${row.pledge_id}: unit without amount`).toBeNull();
      }
    }
  });

  test("monetary pledges always carry an explicit currency; in-kind never does", () => {
    for (const row of pledges) {
      if (isMonetary(row)) {
        expect(["USD", "COP", "EUR", "CHF"], `${row.pledge_id} lacks a currency`).toContain(row.currency);
        expect(row.amount, `${row.pledge_id}: a credit/grant without an amount`).not.toBeNull();
      } else {
        expect(row.currency, `${row.pledge_id}: in-kind/team rows must not carry a currency`).toBeNull();
      }
    }
  });

  test("every row carries at least one citation that exists in citations-real.json", () => {
    for (const row of pledges) {
      expect(row.citations.length, `${row.pledge_id} is uncited`).toBeGreaterThan(0);
      for (const id of row.citations) {
        expect(citationIds.has(id), `${row.pledge_id} cites unknown ${id}`).toBe(true);
      }
    }
  });

  test("CAT DDO terms: numeric values carry units, all rows cited", () => {
    expect(termsFile.terms.length).toBe(8);
    for (const term of termsFile.terms) {
      if (typeof term.value === "number") {
        expect(term.unit, `${term.term_id}: numeric value without unit`).toBeTruthy();
      }
      expect(term.citations.length).toBeGreaterThan(0);
      for (const id of term.citations) expect(citationIds.has(id)).toBe(true);
    }
  });

  test("context figures mirror the published corpus excerpt exactly", () => {
    for (const figure of CONTEXT_FIGURES) {
      const baked = corpus.context_figures.find((c) => c.id === figure.id);
      expect(baked, `context figure ${figure.id} missing from corpus excerpt`).toBeTruthy();
      expect(baked?.amount).toBe(figure.amount);
      expect(baked?.currency).toBe(figure.currency);
      expect(baked?.unit).toBe(figure.unit);
      expect(citationIds.has(figure.cite)).toBe(true);
    }
  });
});

describe("status-total aggregation (offers are not receipts)", () => {
  const totals = totalsByStatus(pledges);

  test("statuses never mix and currencies never merge", () => {
    // Per-currency, per-status sums must re-add to the per-currency sum over all rows.
    for (const currency of ["USD", "COP", "EUR"] as const) {
      const direct = pledges
        .filter((r) => r.currency === currency)
        .reduce((acc, r) => acc + (amountBase(r) ?? 0), 0);
      const viaStatuses =
        (totals.ofrecido[currency] ?? 0) +
        (totals.confirmado[currency] ?? 0) +
        (totals.desembolsado[currency] ?? 0) +
        (totals.denegado[currency] ?? 0);
      expect(viaStatuses).toBeCloseTo(direct, 6);
    }
  });

  test("the encoded record: USD 501.2M confirmed, USD 21.5M offered, zero USD disbursed", () => {
    expect(totals.confirmado.USD).toBeCloseTo(501_200_000, 0);
    expect(totals.ofrecido.USD).toBeCloseTo(21_500_000, 0);
    expect(totals.desembolsado.USD ?? 0).toBe(0);
  });

  test("disbursed money is private-campaign only — nothing official has been received", () => {
    for (const row of pledges) {
      if (row.status === "desembolsado") {
        expect(row.donor_kind, `${row.pledge_id}: official money must not claim desembolsado`).toBe("privado");
      }
    }
    expect(totals.desembolsado.COP).toBeCloseTo(8_817_000_000, 0);
    expect(totals.desembolsado.EUR).toBeCloseTo(100_000, 0);
  });

  test("in-kind and team amounts never leak into monetary totals", () => {
    const monetaryBase = pledges.filter((r) => amountBase(r) !== null);
    for (const row of monetaryBase) expect(isMonetary(row)).toBe(true);
    // The refused 100 t must not appear as money anywhere.
    expect(Object.keys(totals.denegado)).toHaveLength(0);
  });

  test("unquantified offers are counted, not invented", () => {
    const rows = unquantified(pledges);
    for (const row of rows) expect(row.amount).toBeNull();
    // DART, Chile/Perú/Ecuador in-kind (donor-level in the dossier, no
    // verifiable quantities), Copernicus, Israel delegation.
    expect(rows.length).toBe(6);
  });
});

describe("TRM conversion math", () => {
  const rate = trmFile.rates[0]?.cop_per_usd ?? null;

  test("the baked rate is a plausible certified COP/USD vigencia", () => {
    expect(trmFile.rates.length).toBe(1);
    expect(rate).not.toBeNull();
    expect(rate!).toBeGreaterThan(1000);
    expect(rate!).toBeLessThan(20000);
    expect(trmFile.citations).toContain("col-superfinanciera-trm");
  });

  test("conversion is exact division by the certified rate, and round-trips", () => {
    expect(copToUsd(3_123.28, 3_123.28)).toBe(1);
    const cop = 8_817_000_000;
    const usd = copToUsd(cop, rate);
    expect(usd).not.toBeNull();
    expect(usd! * rate!).toBeCloseTo(cop, 3);
  });

  test("a missing or invalid rate yields null — never a fallback constant", () => {
    expect(copToUsd(1_000_000, null)).toBeNull();
    expect(copToUsd(1_000_000, 0)).toBeNull();
    expect(copToUsd(1_000_000, -1)).toBeNull();
    expect(copToUsd(1_000_000, Number.NaN)).toBeNull();
  });

  test("millions formatting keeps the currency code attached", () => {
    expect(formatBaseInMillions(501_200_000, "USD", "en-US")).toBe("USD 501.2 M");
    expect(formatBaseInMillions(8_817_000_000, "COP", "en-US")).toBe("COP 8,817 M");
  });
});

describe("the denegado entry is on the record", () => {
  const denied = pledges.filter((r) => r.status === "denegado");

  test("El Salvador's refused 100 t is present, quantified, cited and explained", () => {
    expect(denied.length).toBe(1);
    const row = denied[0];
    expect(row.donor).toBe("El Salvador");
    expect(row.amount).toBe(100);
    expect(row.unit).toBe("toneladas");
    expect(row.currency).toBeNull();
    expect(row.note_es && row.note_es.length).toBeGreaterThan(20);
    expect(row.citations.length).toBeGreaterThan(0);
  });

  test("the denegado status label exists in all three languages", () => {
    for (const lang of ["es", "en", "pt"] as const) {
      expect(i18n[lang]["colombia-o.intl.status.denegado"], `missing in ${lang}`).toBeTruthy();
    }
  });
});

describe("i18n namespace parity and coverage", () => {
  test("es, en and pt carry exactly the same keys", () => {
    const es = Object.keys(i18n.es).sort();
    expect(Object.keys(i18n.en).sort()).toEqual(es);
    expect(Object.keys(i18n.pt).sort()).toEqual(es);
  });

  test("every status, type, unit, CAT DDO term and context figure has a label", () => {
    for (const lang of ["es", "en", "pt"] as const) {
      const dict = i18n[lang];
      for (const row of pledges) {
        expect(dict[`colombia-o.intl.status.${row.status}`], `status.${row.status} (${lang})`).toBeTruthy();
        expect(dict[`colombia-o.intl.type.${row.type}`], `type.${row.type} (${lang})`).toBeTruthy();
        if (row.currency === null && row.unit !== null) {
          expect(dict[`colombia-o.intl.unit.${row.unit}`], `unit.${row.unit} (${lang})`).toBeTruthy();
        }
      }
      for (const term of termsFile.terms) {
        expect(dict[`colombia-o.intl.catddo.term.${term.term_id}`], `term.${term.term_id} (${lang})`).toBeTruthy();
      }
      for (const figure of CONTEXT_FIGURES) {
        expect(dict[`colombia-o.context.${figure.labelKey}`], `context.${figure.labelKey} (${lang})`).toBeTruthy();
        expect(dict[`colombia-o.context.${figure.labelKey}_note`], `context.${figure.labelKey}_note (${lang})`).toBeTruthy();
      }
    }
  });
});

describe("envelope honesty", () => {
  test("the data files declare synthetic:false and a consistent count", () => {
    for (const [file, rows] of [
      [pledgesFile, pledges],
      [termsFile, termsFile.terms],
      [trmFile, trmFile.rates],
    ] as const) {
      expect(file.synthetic).toBe(false);
      expect(file.count).toBe(rows.length);
      expect(file.citations.length).toBeGreaterThan(0);
      expect(file.ingest.note.length).toBeGreaterThan(0);
    }
    expect(pledgesFile.ingest.status).toBe("manual_cited");
    expect(trmFile.ingest.status).toBe("live");
  });
});
