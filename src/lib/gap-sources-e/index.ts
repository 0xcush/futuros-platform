/**
 * gap-sources-e/ — one metadata module per source.
 *
 * The first batch of 19 source records lives in a single `src/lib/gap-sources.ts`.
 * One shared file means every contributor appends to the same last line, so
 * this directory splits it — **one file per source**, each exporting its own `SOURCES` and
 * `PREFIXES`, merged here. Two people adding two sources touch two files.
 *
 * Each module exports:
 *   SOURCES  — Record<sourceKey, SourceMeta>, the publisher record. `url_root`
 *              is the provider's landing page; the adapter's `source_url(iso3)`
 *              must be strictly more specific or the fail-closed
 *              `check-source-links` gate fails the build.
 *   PREFIXES — [citation-id prefix, source key][], consulted by `inferSourceKey`
 *              so a source owns its own citation-id namespace.
 *
 * Adding a source: write `./<slug>.ts`, then add one import + two spreads here.
 */
import type { SourceMeta } from "../source-registry";
import * as BisCbpol from "./bis-cbpol";
import * as DesinventarSendai from "./desinventar-sendai";
import * as FreedomHouseFiw from "./freedom-house-fiw";
import * as OecdStip from "./oecd-stip";
import * as EdgarGhg from "./edgar-ghg";
import * as GitocOcindex from "./gitoc-ocindex";
import * as HdxHapi from "./hdx-hapi";
import * as IdbScl from "./idb-scl";
import * as IgarapeHomicide from "./igarape-homicide";
import * as ImfDatamapper from "./imf-datamapper";
import * as ImfGfs from "./imf-gfs";
import * as NetMeasurement from "./net-measurement";
import * as OchaFts from "./ocha-fts";
import * as OecTrade from "./oec-trade";
import * as Pefa from "./pefa";
import * as UruguayCkan from "./uruguay-ckan";
import * as ColombiaDatos from "./colombia-datos";
import * as UniandesAiReg from "./uniandes-ai-reg";
import * as Cele from "./cele";
import * as Girai from "./girai";
import * as PeInei from "./pe-inei";
import * as EcDatos from "./ec-datos";
import * as ClVhc from "./cl-vhc";
import * as ViirsNtl from "./viirs-ntl";
import * as SipriMilex from "./sipri-milex";
import * as UnEgdi from "./un-egdi";
import * as UnodcCts from "./unodc-cts";
import * as WbBusiness from "./wb-business";
import * as IdeaDatabases from "./idea-databases";
import * as IpuParline from "./ipu-parline";
import * as OcdsProcurement from "./ocds-procurement";
import * as WhoGhed from "./who-ghed";
import * as WhoHidr from "./who-hidr";
import * as WhoXmart from "./who-xmart";

const MODULES: Array<{
  SOURCES: Record<string, SourceMeta>;
  PREFIXES: Array<[string, string]>;
}> = [
  IdeaDatabases,
  IpuParline,
  OcdsProcurement,
  WhoGhed,
  WhoHidr,
  WhoXmart,
  BisCbpol,
  DesinventarSendai,
  FreedomHouseFiw,
  OecdStip,
  EdgarGhg,
  GitocOcindex,
  HdxHapi,
  IdbScl,
  IgarapeHomicide,
  ImfDatamapper,
  ImfGfs,
  Pefa,
  UruguayCkan,
  ColombiaDatos,
  UniandesAiReg,
  Cele,
  Girai,
  PeInei,
  EcDatos,
  ClVhc,
  ViirsNtl,
  NetMeasurement,
  OchaFts,
  OecTrade,
  SipriMilex,
  UnEgdi,
  UnodcCts,
  WbBusiness,
];

export const GAP_E_SOURCE_REGISTRY: Record<string, SourceMeta> = Object.assign(
  {},
  ...MODULES.map((m) => m.SOURCES),
);

/** Longest prefixes first — `inferSourceKey` takes the first match. */
export const GAP_E_PREFIX_RULES: Array<[string, string]> = MODULES.flatMap(
  (m) => m.PREFIXES,
).sort((a, b) => b[0].length - a[0].length);
