/**
 * gap/wave-i/ — source-gap wave I adapters.
 *
 * Same drop-in contract as wave E/F/G/H: one self-contained module per source,
 * spread into GAP_ADAPTERS; citation metadata lives in
 * `src/lib/gap-sources-i/<slug>.ts` and must land in the same commit.
 */
import type { Adapter } from "../../lib";
import { adapterEiaIes } from "./eia-ies";
import { adapterEmberPowerEmissions } from "./ember-power-emissions";
import { adapterEmdatHdxProfiles } from "./emdat-hdx-profiles";
import { adapterItuDatahubV3 } from "./itu-datahub-v3";
import { adapterReliefwebDisasters } from "./reliefweb-disasters";

export const WAVE_I_ADAPTERS: Adapter[] = [
  adapterEiaIes,
  adapterEmberPowerEmissions,
  adapterEmdatHdxProfiles,
  adapterItuDatahubV3,
  adapterReliefwebDisasters,
];
