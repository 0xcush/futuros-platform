import { expect, test } from "bun:test";
import { WAVE_H_ADAPTERS } from "./index";
import { GAP_H_PREFIX_RULES, GAP_H_SOURCE_REGISTRY } from "../../../../src/lib/gap-sources-h";
import { GAP_PREFIX_RULES, GAP_SOURCE_REGISTRY } from "../../../../src/lib/gap-sources";
import { inferSourceKey } from "../../../../src/lib/source-registry";

test("wave H registers China-LAC, IBTrACS, UN Tourism, BIS, IATI, OSM, ERCE, GBIF, GFW, GitHub IG expand, Glottolog, OpenAlex expand, PISA, PSMSL, and WIPO", () => {
  expect(WAVE_H_ADAPTERS.map((a) => a.name)).toEqual([
    "BU GDP Center China-LAC loans",
    "NOAA IBTrACS tropical storm exposure",
    "UN Tourism inbound arrivals and receipts",
    "BIS property prices and credit",
    "IATI aid disbursements (d-portal)",
    "OpenStreetMap amenities (Geofabrik taginfo)",
    "UNESCO LLECE ERCE 2019 learning results (UIS)",
    "GBIF occurrences",
    "GFW tree cover loss (UMD Hansen)",
    "GitHub Innovation Graph (expanded datasets)",
    "Glottolog languages + AES endangerment",
    "openalex-expand (OA share + SDG works)",
    "OECD PISA mean scores",
    "PSMSL sea level (RLR annual)",
    "WIPO IP statistics (patents + trademarks by origin)",
  ]);
  expect(GAP_H_SOURCE_REGISTRY.BU_CHINA_LAC).toBeDefined();
  expect(GAP_H_SOURCE_REGISTRY.IBTRACS).toBeDefined();
  expect(GAP_H_SOURCE_REGISTRY.UNTOURISM).toBeDefined();
  expect(GAP_H_SOURCE_REGISTRY.BISSTATS).toBeDefined();
  expect(GAP_H_SOURCE_REGISTRY.IATI).toBeDefined();
  expect(GAP_SOURCE_REGISTRY.UNTOURISM?.key).toBe("UNTOURISM");
  expect(inferSourceKey("glottolog-lang-living-arg-2026")).toBe("GLOTTOLOG");
  expect(GAP_SOURCE_REGISTRY.UNTOURISM?.url_root).toBe(
    "https://www.untourism.int/tourism-statistics/tourism-data-inbound-tourism",
  );
  expect(GAP_SOURCE_REGISTRY.BU_CHINA_LAC?.key).toBe("BU_CHINA_LAC");
  expect(GAP_SOURCE_REGISTRY.IBTRACS?.key).toBe("IBTRACS");
  expect(GAP_SOURCE_REGISTRY.IBTRACS?.url_root).toBe(
    "https://www.ncei.noaa.gov/products/international-best-track-archive",
  );
  expect(GAP_SOURCE_REGISTRY.BU_CHINA_LAC?.url_root).toBe(
    "https://thedialogue.org/china-latin-america-finance-databases/",
  );
  expect(GAP_SOURCE_REGISTRY.BISSTATS?.key).toBe("BISSTATS");
  expect(GAP_SOURCE_REGISTRY.BISSTATS?.url_root).toBe("https://data.bis.org/");
  expect(GAP_SOURCE_REGISTRY.IATI?.key).toBe("IATI");
  expect(GAP_SOURCE_REGISTRY.IATI?.url_root).toBe("https://d-portal.org/");
  const merged = new Set(GAP_PREFIX_RULES.map(([p]) => p));
  for (const [p] of GAP_H_PREFIX_RULES) expect(merged.has(p), p).toBe(true);
  const infra = GAP_PREFIX_RULES.findIndex(([p]) => p === "bu-china-lac-infra-");
  const bare = GAP_PREFIX_RULES.findIndex(([p]) => p === "bu-china-lac-");
  expect(infra).toBeGreaterThanOrEqual(0);
  expect(bare).toBeGreaterThan(infra);
  const landfall = GAP_PREFIX_RULES.findIndex(([p]) => p === "ibtracs-landfall-");
  const ibtracsBare = GAP_PREFIX_RULES.findIndex(([p]) => p === "ibtracs-");
  expect(landfall).toBeGreaterThanOrEqual(0);
  expect(ibtracsBare).toBeGreaterThan(landfall);
  const rcpt = GAP_PREFIX_RULES.findIndex(([p]) => p === "untourism-rcpt-");
  const tourBare = GAP_PREFIX_RULES.findIndex(([p]) => p === "untourism-");
  expect(rcpt).toBeGreaterThanOrEqual(0);
  expect(tourBare).toBeGreaterThan(rcpt);
  const tchh = GAP_PREFIX_RULES.findIndex(([p]) => p === "bis-tchh-");
  const tc = GAP_PREFIX_RULES.findIndex(([p]) => p === "bis-tc-");
  expect(tchh).toBeGreaterThanOrEqual(0);
  expect(tchh).toBeLessThan(tc);
  expect(inferSourceKey("bis-tchh-bra-2024")).toBe("BISSTATS");
  expect(inferSourceKey("bis-tc-bra-2024")).toBe("BISSTATS");
  // Built-in / prior BIS rules still own other bis-* ids (not BISSTATS).
  expect(inferSourceKey("bis-cbpol-bra-2024")).toBe("BIS_CBPOL");
  const disbnomdb = GAP_PREFIX_RULES.findIndex(([p]) => p === "iati-aid-disbnomdb-");
  const commit = GAP_PREFIX_RULES.findIndex(([p]) => p === "iati-aid-commit-");
  const disb = GAP_PREFIX_RULES.findIndex(([p]) => p === "iati-aid-disb-");
  const iatiBare = GAP_PREFIX_RULES.findIndex(([p]) => p === "iati-aid-");
  expect(disbnomdb).toBeGreaterThanOrEqual(0);
  expect(commit).toBeGreaterThanOrEqual(0);
  expect(disb).toBeGreaterThanOrEqual(0);
  expect(disbnomdb).toBeLessThan(iatiBare);
  expect(commit).toBeLessThan(iatiBare);
  expect(disb).toBeLessThan(iatiBare);
  expect(disbnomdb).toBeLessThan(disb);
  expect(inferSourceKey("iati-aid-disb-bra-2024")).toBe("IATI");
  expect(inferSourceKey("iati-aid-disbnomdb-bra-2024")).toBe("IATI");
  expect(inferSourceKey("osm-amenity-hospital-ury-2025")).toBe("OSM_GEOFABRIK");
  expect(inferSourceKey("uis-erce-readmpl-arg-2019")).toBe("UIS_ERCE");
  expect(inferSourceKey("uis-erce-mathlses-per-2019")).toBe("UIS_ERCE");
  // Broader UIS rule must not capture ERCE ids.
  expect(inferSourceKey("uis-lit-bra-2020")).toBe("UIS");
  expect(inferSourceKey("gbif-occ-cri-2024")).toBe("GBIF");
  expect(inferSourceKey("gbif-pubshare-bra-2024")).toBe("GBIF");
  expect(inferSourceKey("gfw-tcl-bra-2025")).toBe("GFW_TCL");
  expect(inferSourceKey("gfw-primloss-bol-2025")).toBe("GFW_TCL");
  // Archetype gfw-* ids stay unowned (not GFW_TCL).
  expect(inferSourceKey("gfw-forest-bra-2024")).toBe("UNKNOWN");
  expect(inferSourceKey("github-orgs-bra-2026")).toBe("GITHUB");
  expect(inferSourceKey("github-lang-python-mex-2026")).toBe("GITHUB");
  expect(inferSourceKey("openalex-oa-share-bra-2024")).toBe("OPENALEX_FACETS");
  expect(inferSourceKey("openalex-sdg3-arg-2024")).toBe("OPENALEX_FACETS");
  // Built-in OpenAlex AI/total works keep the OPENALEX key.
  expect(inferSourceKey("openalex-ai-works-bra-2024")).toBe("OPENALEX");
});
