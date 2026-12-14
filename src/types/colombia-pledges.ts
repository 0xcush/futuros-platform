/**
 * colombia-pledges.ts — shapes for the international-response data of the
 * Colombia crisis suite (`public/data/colombia/real/pledges.json`,
 * `cat-ddo-terms.json`, `trm.json`).
 *
 * The modeling rule that gives this file its reason to exist: **offers are not
 * receipts.** Roughly USD 1.3bn in international OFFERS circulates in press
 * coverage, and the only honest way to show that number is split by status.
 * Every amount carries an explicit currency and scale unit — a bare number is
 * a bug the tests reject — and COP scale words are never translated across
 * magnitudes: in this codebase «mil millones» is 1e9 and «billón» is 1e12,
 * full stop.
 */

import type { RealFileMeta } from "@/lib/colombia-real-data";

/** Lifecycle of a pledge. `denegado` is on the record too — aid offered and refused entry is a finding, not an embarrassment to hide. */
export type PledgeStatus = "ofrecido" | "confirmado" | "desembolsado" | "denegado";

/** What kind of thing was pledged. Monetary types require a currency. */
export type PledgeType = "credito" | "donacion" | "en_especie" | "equipo";

/** ISO-4217 codes actually present in the record. */
export type PledgeCurrency = "USD" | "COP" | "EUR" | "CHF";

/**
 * Scale of `amount`. Monetary scales multiply into base currency units
 * (`millones` = 1e6, `miles` = 1e3); the rest are physical units that never
 * convert to money.
 */
export type PledgeUnit =
  | "unidades"
  | "miles"
  | "millones"
  | "toneladas"
  | "rescatistas";

export interface PledgeRow {
  pledge_id: string;
  /** Donor as named in the record («Banco Mundial (BIRF)», «El Salvador»…). */
  donor: string;
  donor_kind: "multilateral" | "bilateral" | "privado";
  type: PledgeType;
  /** Amount in `unit` scale. `null` only for unquantified offers (a DART team, a mapping activation). */
  amount: number | null;
  /** Required whenever the pledge is monetary; `null` for in-kind/teams. */
  currency: PledgeCurrency | null;
  /** Required whenever `amount` is present. */
  unit: PledgeUnit | null;
  /** What the pledge is, one line, Spanish (data language of the data set). */
  detail_es: string;
  status: PledgeStatus;
  /** Conditions attached to the pledge, verbatim-faithful to the record. */
  conditions_es?: string;
  note_es?: string;
  /** Ids into citations-real.json. Never empty. */
  citations: string[];
  /** Date the status was last verified against the record. */
  as_of: string;
}

export interface PledgesFile extends RealFileMeta {
  pledges: PledgeRow[];
}

/* ─── CAT DDO terms ──────────────────────────────────────────────────────── */

/** One row of the World Bank CAT DDO terms table. */
export interface CatDdoTerm {
  term_id: string;
  /** The value as recorded — numeric for amounts/durations, string for rates, dates and conditions. */
  value: number | string;
  /** Present exactly when the value is a monetary amount. */
  currency?: PledgeCurrency;
  /** Scale for numeric values («millones», «años») — required when `value` is numeric. */
  unit?: string;
  detail_es?: string;
  citations: string[];
  as_of: string;
}

export interface CatDdoTermsFile extends RealFileMeta {
  terms: CatDdoTerm[];
}

/* ─── TRM ────────────────────────────────────────────────────────────────── */

/** The official COP/USD reference rate (TRM), one row per certified vigencia. */
export interface TrmRate {
  rate_id: string;
  /** Pesos per one US dollar, as certified by the Superfinanciera. */
  cop_per_usd: number;
  valid_from: string;
  valid_to: string;
  source: string;
}

export interface TrmFile extends RealFileMeta {
  rates: TrmRate[];
}
