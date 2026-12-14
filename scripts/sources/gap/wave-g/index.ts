/**
 * gap/wave-g/ — source-gap wave G adapters.
 *
 * Same drop-in contract as wave E/F: one self-contained module per source,
 * spread into GAP_ADAPTERS; citation metadata lives in
 * `src/lib/gap-sources-g/<slug>.ts` and must land in the same commit.
 *
 * Probe one module without registering it:
 *   bun run scripts/sources/gap/wave-e/probe-file.ts ../wave-g/<slug>.ts
 */
import type { Adapter } from "../../lib";
import { adapterGlobalDataBarometer } from "./global-data-barometer";
import { adapterOgdilacIndicators } from "./ogdilac-indicators";
import { adapterWdiSe4allRefresh } from "./wdi-se4all-refresh";
import { adapterCepalTimeUse } from "./cepal-time-use";
import { adapterComtradeHsComposition } from "./comtrade-hs-composition";
import { adapterDpaDigitalPolicy } from "./dpa-digital-policy";
import { adapterGemKeyAps } from "./gem-key-aps";
import { adapterHrmiEsrRights } from "./hrmi-esr-rights";
import { adapterIucnRedListIndex } from "./iucn-red-list-index";
import { adapterLapopAmericasBarometer } from "./lapop-americasbarometer";
import { adapterLatinobarometro } from "./latinobarometro-opinion";
import { adapterMediacloudAiAttention } from "./mediacloud-ai-attention";
import { adapterOverturePlaces } from "./overture-places";
import { adapterUcdpGedViolenceType } from "./ucdp-ged-violence-type";
import { adapterWdpaProtectedArea } from "./wdpa-protected-area";
import { adapterFredMirror } from "./fred-mirror";

export const WAVE_G_ADAPTERS: Adapter[] = [
  adapterGlobalDataBarometer,
  adapterOgdilacIndicators,
  adapterWdiSe4allRefresh,
  adapterCepalTimeUse,
  adapterComtradeHsComposition,
  adapterDpaDigitalPolicy,
  adapterGemKeyAps,
  adapterHrmiEsrRights,
  adapterIucnRedListIndex,
  adapterLapopAmericasBarometer,
  adapterLatinobarometro,
  adapterMediacloudAiAttention,
  adapterOverturePlaces,
  adapterUcdpGedViolenceType,
  adapterWdpaProtectedArea,
  adapterFredMirror,
];
