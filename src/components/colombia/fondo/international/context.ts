/**
 * context.ts — the cited context figures around the pledge list.
 *
 * These four are deliberately NOT rows in `pledges.json`: the two press
 * aggregates would double-count the itemized list, and the two domestic lines
 * are not international money. They mirror `context_figures` in the published
 * dossier excerpt (`corpus/financiamiento-internacional-2026-08-13.json`) —
 * the tests assert the mirror is exact, so these constants cannot drift from
 * the citable document.
 *
 * Currency discipline as everywhere in the data set: amounts carry currency + unit
 * («millones» = 1e6 of the base currency), and COP figures render their USD
 * equivalence only through the certified TRM rate, cited.
 */

import type { PledgeCurrency } from "@/types/colombia-pledges";

export const DOSSIER_CITE = "col-dossier-financiamiento-2026-08-13";
export const TRM_CITE = "col-superfinanciera-trm";
export const IFRC_CITE = "col-ifrc-go-emergencia";

export interface ContextFigure {
  id: string;
  amount: number;
  currency: PledgeCurrency;
  unit: "millones";
  /** i18n key suffix under `colombia-o.context.` */
  labelKey: string;
  cite: string;
}

export const CONTEXT_FIGURES: readonly ContextFigure[] = [
  {
    id: "ofertas-total",
    amount: 1300,
    currency: "USD",
    unit: "millones",
    labelKey: "offers_total",
    cite: DOSSIER_CITE,
  },
  {
    id: "recaudo-internacional-temprano",
    amount: 3800,
    currency: "COP",
    unit: "millones",
    labelKey: "early_tally",
    cite: DOSSIER_CITE,
  },
  {
    id: "ungrd-linea-inmediata",
    amount: 35000,
    currency: "COP",
    unit: "millones",
    labelKey: "ungrd_line",
    cite: DOSSIER_CITE,
  },
  {
    id: "renta-diferimiento-costo",
    amount: 624000,
    currency: "COP",
    unit: "millones",
    labelKey: "renta_deferral",
    cite: DOSSIER_CITE,
  },
] as const;
