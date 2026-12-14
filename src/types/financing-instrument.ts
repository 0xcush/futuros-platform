// Financing instrument catalog types. Files live in
// /public/data/financing-instruments/*.json. Surfaced on pilot detail pages
// and consumed by /pilotos/portfolio for blended-finance display.

export type FinancingInstrumentType =
  | "grant"
  | "concessional-loan"
  | "blended"
  | "guarantee"
  | "equity"
  | "commercial-loan";

/**
 * Issuer tier. `national-agency` is the differentiator that powers the
 * /instrumentos comparator — the layer (FINEP, CORFO, ANII, EMBRAPII…) that
 * no other regional product surfaces. Existing IFI/philanthropy records are
 * classified at generate-time from the issuer string.
 */
export type AgencyTier =
  | "national-agency"
  | "multilateral-bank"
  | "dfi"
  | "philanthropy"
  | "private";

export type InstrumentStatus = "open" | "rolling" | "closed" | "suspended";

/** Source citation — mandatory on every figure for national-agency records. */
export interface InstrumentSource {
  label: string;
  url: string;
  year: number;
}

/**
 * Comparator-grade fields. All optional so the 50 legacy IFI/philanthropy
 * records keep validating; `agency_tier` and `reimbursable` are backfilled
 * for every record at generate-time so the filters stay complete.
 */
export interface FinancingInstrumentComparable {
  agency_tier?: AgencyTier;
  /** grant=false, credit=true, blended="mixed", equity/guarantee=undefined. */
  reimbursable?: boolean | "mixed";
  trl_min?: number;
  trl_max?: number;
  /** Required counterpart/company match, 0–100. */
  counterpart_pct?: number;
  /** Typical contract→first-disbursement lag in months (speed sort). */
  disbursement_lag_months?: number;
  currency_native?: string;
  /** Native-currency ticket label (USD label stays in ticket_range_label). */
  ticket_native_label?: string;
  status?: InstrumentStatus;
  call_deadline?: string | null;
  source?: InstrumentSource;
}

export interface FinancingInstrument extends FinancingInstrumentComparable {
  slug: string;
  name_es: string;
  name_en?: string;
  issuer: string;
  type: FinancingInstrumentType;
  ticket_min_usd: number;
  ticket_max_usd: number;
  ticket_range_label: string;
  /** ParameterSlug values OR "cross-cutting". */
  sectors: string[];
  countries_eligible: string;
  eligibility_es?: string;
  application_url: string;
  notes_es?: string;
  dates?: { last_update: string };
}

export interface FinancingInstrumentIndexEntry extends FinancingInstrumentComparable {
  slug: string;
  name_es: string;
  name_en?: string;
  issuer: string;
  type: FinancingInstrumentType;
  ticket_min_usd: number;
  ticket_max_usd: number;
  ticket_range_label: string;
  sectors: string[];
  countries_eligible: string;
  application_url: string;
}
