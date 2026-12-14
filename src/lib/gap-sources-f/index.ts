/**
 * gap-sources-f/ — one metadata module per source (full-geo
 * granularity). Same layout as gap-sources-e/: each module exports its own
 * `SOURCES` and `PREFIXES`, merged here; two builders adding two sources touch
 * two files. Adding a source: write `./<slug>.ts`, then one import + two
 * spreads here.
 */
import type { SourceMeta } from "../source-registry";
import * as JmeWasting from "./jme-wasting";
import * as UisHe from "./uis-he";
import * as DhsNutrition from "./dhs-nutrition";
import * as Civicus from "./civicus";
import * as EmberFill from "./ember-fill";
import * as IrenaFill from "./irena-fill";
import * as Ricyt from "./ricyt";
import * as CaricomStats from "./caricom-stats";
import * as AiIndices from "./ai-indices";
import * as ChileHealthInnovation from "./chile-health-innovation";
import * as Endi from "./endi";
import * as BaseDosDados from "./basedosdados";

const MODULES: Array<{
  SOURCES: Record<string, SourceMeta>;
  PREFIXES: Array<[string, string]>;
}> = [
  JmeWasting,
  UisHe,
  DhsNutrition,
  Civicus,
  EmberFill,
  IrenaFill,
  Ricyt,
  CaricomStats,
  AiIndices,
  ChileHealthInnovation,
  Endi,
  BaseDosDados,
];

export const GAP_F_SOURCE_REGISTRY: Record<string, SourceMeta> = Object.assign(
  {},
  ...MODULES.map((m) => m.SOURCES),
);

/** Longest prefixes first — `inferSourceKey` takes the first match. */
export const GAP_F_PREFIX_RULES: Array<[string, string]> = MODULES.flatMap(
  (m) => m.PREFIXES,
).sort((a, b) => b[0].length - a[0].length);
