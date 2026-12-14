/**
 * gap-sources-g/ — one metadata module per source.
 * Same layout as gap-sources-e/ and gap-sources-f/.
 */
import type { SourceMeta } from "../source-registry";
import * as GlobalDataBarometer from "./global-data-barometer";
import * as Ogdilac from "./ogdilac";
import * as WdiSe4allRefresh from "./wdi-se4all-refresh";

const MODULES: Array<{
  SOURCES: Record<string, SourceMeta>;
  PREFIXES: Array<[string, string]>;
}> = [
  GlobalDataBarometer,
  Ogdilac,
  WdiSe4allRefresh,
];

export const GAP_G_SOURCE_REGISTRY: Record<string, SourceMeta> = Object.assign(
  {},
  ...MODULES.map((m) => m.SOURCES),
);

/** Longest prefixes first — `inferSourceKey` takes the first match. */
export const GAP_G_PREFIX_RULES: Array<[string, string]> = MODULES.flatMap(
  (m) => m.PREFIXES,
).sort((a, b) => b[0].length - a[0].length);
