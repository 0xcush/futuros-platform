/**
 * gap-sources-h/ — one metadata module per source.
 * Same layout as gap-sources-e/f/g.
 */
import type { SourceMeta } from "../source-registry";
import * as ChinaLacLoans from "./china-lac-loans";
import * as IbtracsStorms from "./ibtracs-storms";
import * as UnTourismArrivals from "./un-tourism-arrivals";
import * as BisPropertyCredit from "./bis-property-credit";
import * as IatiAid from "./iati-aid";

const MODULES: Array<{
  SOURCES: Record<string, SourceMeta>;
  PREFIXES: Array<[string, string]>;
}> = [ChinaLacLoans, IbtracsStorms, UnTourismArrivals, BisPropertyCredit, IatiAid];

export const GAP_H_SOURCE_REGISTRY: Record<string, SourceMeta> = Object.assign(
  {},
  ...MODULES.map((m) => m.SOURCES),
);

/** Longest prefixes first — `inferSourceKey` takes the first match. */
export const GAP_H_PREFIX_RULES: Array<[string, string]> = MODULES.flatMap(
  (m) => m.PREFIXES,
).sort((a, b) => b[0].length - a[0].length);
