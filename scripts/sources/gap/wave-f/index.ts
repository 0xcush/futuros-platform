/**
 * gap/wave-f/ — source-gap wave F adapters: full-geo granularity.
 *
 * Wave F answers one instruction (COS brief, 22 Aug 2026): when a stakeholder
 * point is country-specific, the platform must carry that data for ALL 25
 * geographies — and as granular as the official source publishes it. Same
 * drop-in contract as wave E (see ../wave-e/index.ts): one self-contained
 * module per source, spread into GAP_ADAPTERS; citation metadata for each
 * source key lives in `src/lib/gap-sources-f/<slug>.ts` and must land in the
 * same commit — an adapter whose `source_key` has no registry entry resolves
 * to UNKNOWN and fails the fail-closed `check-source-links` build gate.
 *
 * Honest-gap adapters (AI indices, Chile INE health/innovation, ENDI)
 * probe and return [] — they are registered so a refresh re-checks the hole
 * instead of silently forgetting it. RICYT graduated 2026-09-12 (Firecrawl
 * graduated 2026-09-12 (Firecrawl table probe → JSON API). CARICOM education
 * Excel packs wired 2026-09-12 via direct download (no Firecrawl).
 *
 * Probe one module without registering it:
 *   bun run scripts/sources/gap/wave-e/probe-file.ts ../wave-f/<slug>.ts
 */
import type { Adapter } from "../../lib";
import { adapterJmeWasting } from "./jme-wasting";
import { adapterUnicefExclusiveBf } from "./unicef-exclusive-bf";
import { adapterOwidFoodInsecurity } from "./owid-food-insecurity";
import { adapterUisHigherEducation } from "./uis-he";
import { adapterUisOutcomesDepth } from "./uis-outcomes-depth";
import { adapterDhsNutrition } from "./dhs-nutrition";
import { adapterCivicus } from "./civicus";
import { adapterEmberFill } from "./ember-fill";
import { adapterIrenaFill } from "./irena-fill";
import { adapterRicyt } from "./ricyt";
import { adapterCaricomEducation } from "./caricom-education";
import { adapterAiIndices, adapterIlia } from "./ai-indices";
import { adapterOxfordGair } from "./oxford-gair";
import { adapterChileHealthInnovation } from "./chile-health-innovation";
import { adapterEndi } from "./endi";
import { adapterOpenAlexTotalWorks } from "./openalex-total-works";

export const WAVE_F_ADAPTERS: Adapter[] = [
  adapterJmeWasting,
  adapterUnicefExclusiveBf,
  adapterOwidFoodInsecurity,
  adapterUisHigherEducation,
  adapterUisOutcomesDepth,
  adapterDhsNutrition,
  adapterCivicus,
  adapterEmberFill,
  adapterIrenaFill,
  adapterRicyt,
  adapterCaricomEducation,
  adapterIlia,
  adapterOxfordGair,
  adapterAiIndices,
  adapterChileHealthInnovation,
  adapterEndi,
  adapterOpenAlexTotalWorks,
];
