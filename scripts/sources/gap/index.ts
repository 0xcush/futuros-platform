/**
 * gap/ — drop-in adapter registry for the source-gap program.
 *
 * One self-contained module per source, spread into ALL_ADAPTERS via
 * ...GAP_ADAPTERS. Adding a source is a NEW FILE plus one import line — never an
 * edit inside the 4,400-line adapters.ts, so two streams adding two different
 * sources touch two different files (CLAUDE.md, "coordinating many instances" §3).
 *
 * Citation/deep-link metadata for each source key lives in src/lib/gap-sources.ts
 * and must be kept in lockstep: an adapter whose source_key has no registry entry
 * resolves to UNKNOWN and fails the fail-closed `check-source-links` build gate.
 *
 * Run one of these without re-fetching the other ~45 adapters:
 *   bun run scripts/ingest-multisource.ts --only=<substring of adapter name>
 */
import type { Adapter } from "../lib";
import {
  adapterITUDataHub, adapterWBBoost, adapterWBEducationSocial, adapterWBFindex,
  adapterWBGovTech, adapterWBInfraTrade, adapterYaleEPI,
} from "./data360-specs";
import {
  adapterGreenClimateFund, adapterIFCInvestments, adapterMIGAGuarantees,
  adapterWorldBankProjects,
} from "./dfi-projects";
import { adapterJointMalnutritionEstimates } from "./child-nutrition";
import { adapterIDEAVoterTurnout } from "./civic-participation";
import { adapterPAHOCoreIndicators } from "./paho";
import { WAVE_E_ADAPTERS } from "./wave-e";
import { WAVE_F_ADAPTERS } from "./wave-f";
import { WAVE_G_ADAPTERS } from "./wave-g";
import { WAVE_H_ADAPTERS } from "./wave-h";
import { WAVE_I_ADAPTERS } from "./wave-i";

export const GAP_ADAPTERS: Adapter[] = [
  adapterITUDataHub,
  adapterWBGovTech,
  adapterWBInfraTrade,
  adapterWBEducationSocial,
  adapterWBBoost,
  adapterWBFindex,
  adapterYaleEPI,
  adapterWorldBankProjects,
  adapterGreenClimateFund,
  adapterIFCInvestments,
  adapterMIGAGuarantees,
  adapterPAHOCoreIndicators,
  adapterJointMalnutritionEstimates,
  adapterIDEAVoterTurnout,
  ...WAVE_E_ADAPTERS,
  ...WAVE_F_ADAPTERS,
  ...WAVE_G_ADAPTERS,
  ...WAVE_H_ADAPTERS,
  ...WAVE_I_ADAPTERS,
];
