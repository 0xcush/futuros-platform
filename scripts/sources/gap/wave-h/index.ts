/**
 * gap/wave-h/ — source-gap wave H adapters.
 *
 * Same drop-in contract as wave E/F/G: one self-contained module per source,
 * spread into GAP_ADAPTERS; citation metadata lives in
 * `src/lib/gap-sources-h/<slug>.ts` and must land in the same commit.
 */
import type { Adapter } from "../../lib";
import { adapterChinaLacLoans } from "./china-lac-loans";
import { adapterIbtracsStorms } from "./ibtracs-storms";
import { adapterUnTourismInbound } from "./un-tourism-arrivals";
import { adapterBisPropertyCredit } from "./bis-property-credit";
import { adapterIatiAid } from "./iati-aid";
import { adapterOsmAmenities } from "./osm-amenities";
import { adapterErce2019 } from "./erce-2019";
import { adapterGbifOccurrences } from "./gbif-occurrences";
import { adapterGfwTreeCoverLoss } from "./gfw-tree-cover-loss";
import { adapterGitHubIgExpand } from "./github-ig-expand";
import { adapterGlottologLanguages } from "./glottolog-languages";
import { adapterOpenAlexExpand } from "./openalex-expand";
import { adapterOecdPisa } from "./pisa";
import { adapterPsmslSeaLevel } from "./psmsl-sea-level";
import { adapterWipoPatents } from "./wipo-patents";

export const WAVE_H_ADAPTERS: Adapter[] = [
  adapterChinaLacLoans,
  adapterIbtracsStorms,
  adapterUnTourismInbound,
  adapterBisPropertyCredit,
  adapterIatiAid,
  adapterOsmAmenities,
  adapterErce2019,
  adapterGbifOccurrences,
  adapterGfwTreeCoverLoss,
  adapterGitHubIgExpand,
  adapterGlottologLanguages,
  adapterOpenAlexExpand,
  adapterOecdPisa,
  adapterPsmslSeaLevel,
  adapterWipoPatents,
];
