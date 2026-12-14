// Pure-function tests for the chip-label derivation (CiteRef marker text).
// Run with `bun test src/lib/source-registry-label.test.ts`.
//
// Deliberately tests the extracted helpers from the plain lib module — no
// component render, so no I18nProvider mock.module dance is needed.

import { test, expect } from "bun:test";
import {
  deepLinkFor,
  inferSourceKey,
  internalChipLabel,
  isGenericSourceKey,
  shortSourceLabel,
  syntheticCitation,
} from "./source-registry";

// ---------------------------------------------------------------------------
// inferSourceKey routing
// ---------------------------------------------------------------------------

test("icr- ids route to CURATED, never UNKNOWN", () => {
  expect(inferSourceKey("icr-mex-ai-strategy-2024")).toBe("CURATED");
  // Synthetic fallback therefore exists (UNKNOWN would return null).
  expect(syntheticCitation("icr-mex-ai-strategy-2024")).not.toBeNull();
});

test("regulation instrument ids route to their observatory source, never UNKNOWN", () => {
  expect(inferSourceKey("ARG-cur-cohesion-identidad-genero-26743")).toBe("CURATED_LAW");
  expect(syntheticCitation("ARG-cur-cohesion-identidad-genero-26743")).not.toBeNull();
  expect(inferSourceKey("ARG-medio-ambiente-clima-national-plan-for-disaster-risk-reduction-2025-2029-pnrrd_2cc7")).toBe(
    "CLIMATE_LAWS",
  );
  expect(inferSourceKey("ARG-gobernanza-democratica-constitucion")).toBe("CONSTITUTE");
  expect(inferSourceKey("ARG-innovacion-soberania-tecnologica-plan-nacional-de-ia-2023")).toBe("AI_GOV");
  expect(inferSourceKey("ARG-S-1789-2026__educacion")).toBe("BILLS");
  expect(inferSourceKey("BOL-CONST-1__gobernanza-democratica")).toBe("CONST");
});

test("future cite-only regulation slugs route to their catalog key", () => {
  expect(inferSourceKey("BRA-justicia-estado-derecho-natlex-labour-code-2020")).toBe("NATLEX");
  expect(inferSourceKey("MEX-medio-ambiente-clima-ecolex-waste-law-2019")).toBe("ECOLEX");
  expect(inferSourceKey("PER-agricultura-alimentacion-faolex-water-2018")).toBe("FAOLEX");
  expect(inferSourceKey("CHL-innovacion-soberania-tecnologica-wipolex-patents-2021")).toBe("WIPO_LEX");
  expect(inferSourceKey("COL-justicia-estado-derecho-sherloc-trafficking-2022")).toBe("SHERLOC");
});

test("existing prefix routing is untouched", () => {
  expect(inferSourceKey("wb-ny-gdp-pcap-arg-2023")).toBe("WB");
  expect(inferSourceKey("frontier-subsea-bra-2025")).toBe("CURATED");
  expect(inferSourceKey("gov-energia-chl")).toBe("CURATED");
  expect(inferSourceKey("calc-latam-avg")).toBe("INTERNAL");
  expect(inferSourceKey("zzz-nope-2024")).toBe("UNKNOWN");
});

test("generic buckets are exactly CURATED / INTERNAL / UNKNOWN", () => {
  expect(isGenericSourceKey("CURATED")).toBe(true);
  expect(isGenericSourceKey("INTERNAL")).toBe(true);
  expect(isGenericSourceKey("UNKNOWN")).toBe(true);
  expect(isGenericSourceKey("WB")).toBe(false);
  expect(isGenericSourceKey("TELEGEO")).toBe(false);
});

// ---------------------------------------------------------------------------
// shortSourceLabel — first segment before "·" / "(" / ",", trimmed, 22 chars
// ---------------------------------------------------------------------------

test("shortSourceLabel splits on · ( , and clips to 22 chars", () => {
  expect(shortSourceLabel("UN Comtrade · HS 8542")).toBe("UN Comtrade");
  expect(shortSourceLabel("Ember")).toBe("Ember");
  expect(shortSourceLabel("TeleGeography Submarine Cable Map 2025")).toBe(
    "TeleGeography Submarin",
  );
  expect(shortSourceLabel("IRENA Renewable Capacity Statistics 2026 (rev)")).toBe(
    "IRENA Renewable Capaci",
  );
  expect(shortSourceLabel("Datacenter Map, DC Byte")).toBe("Datacenter Map");
});

// ---------------------------------------------------------------------------
// internalChipLabel — the visible bracket text for non-web ids
// ---------------------------------------------------------------------------

test("frontier record shows the real publisher, truncated like external chips", () => {
  expect(
    internalChipLabel("frontier-subsea-bra-2025", "TeleGeography Submarine Cable Map 2025"),
  ).toBe("TeleGeography Submarin");
  expect(internalChipLabel("frontier-chips-2025", "UN Comtrade · HS 8542")).toBe("UN Comtrade");
  expect(internalChipLabel("frontier-power-2025", "Ember")).toBe("Ember");
});

test("icr record resolves to its publisher; unresolved icr falls back to Futuros", () => {
  expect(
    internalChipLabel("icr-mex-ai-strategy-2024", "Futuros · Observatorio Regulatorio"),
  ).toBe("Futuros");
  // Before the citations event lands: CURATED acronym, never "?".
  expect(internalChipLabel("icr-mex-ai-strategy-2024")).toBe("Futuros");
});

test("specific buckets keep their stable acronym even with a resolved record", () => {
  expect(internalChipLabel("wb-ny-gdp-pcap-arg-2023", "World Bank WDI 2023")).toBe("WB");
  expect(internalChipLabel("telegeo-cables-2025", "TeleGeography · Submarine Cable Map")).toBe(
    "TeleGeography",
  );
});

test("unresolved unknown ids keep the ? marker", () => {
  expect(internalChipLabel("zzz-nope-2024")).toBe("?");
  expect(internalChipLabel("zzz-nope-2024", "")).toBe("?");
  expect(internalChipLabel("zzz-nope-2024", "   ")).toBe("?");
  // …but a resolved record on an unknown-prefix id names the real source.
  expect(internalChipLabel("zzz-nope-2024", "Some Real Publisher (2024)")).toBe(
    "Some Real Publisher",
  );
});

test("gov-/calc- rows without a record keep their curated labels", () => {
  expect(internalChipLabel("gov-energia-chl")).toBe("Futuros");
  expect(internalChipLabel("calc-latam-avg")).toBe("calc");
});

// ---------------------------------------------------------------------------
// World Bank deep-links — archived WGI codes (link audit 2026-09-04)
// ---------------------------------------------------------------------------
// CiteRef prefers the citation record's own `url` and falls back to
// deepLinkFor(). Both paths had to move: the record urls were remapped in
// public/data/**, and the url_template below is what reconstructs a link for
// any WGI citation id that is NOT in the registry (chat, embeds, SourceTrace).

test("deepLinkFor remaps archived WGI ids onto the live GOV_WGI_ indicator", () => {
  expect(deepLinkFor("wb-cc-est-bra-2024")).toBe(
    "https://data.worldbank.org/indicator/GOV_WGI_CC.EST?locations=BR",
  );
  expect(deepLinkFor("wb-va-est-arg-2024")).toBe(
    "https://data.worldbank.org/indicator/GOV_WGI_VA.EST?locations=AR",
  );
  // All six, every geography form the template understands.
  for (const [stem, code] of [
    ["cc-est", "CC.EST"], ["ge-est", "GE.EST"], ["pv-est", "PV.EST"],
    ["rl-est", "RL.EST"], ["rq-est", "RQ.EST"], ["va-est", "VA.EST"],
  ] as const) {
    expect(deepLinkFor(`wb-${stem}-mex-2024`)).toBe(
      `https://data.worldbank.org/indicator/GOV_WGI_${code}?locations=MX`,
    );
    // Regional aggregate: no ?locations=, still the live code.
    expect(deepLinkFor(`wb-${stem}-latam-mean-2024`)).toBe(
      `https://data.worldbank.org/indicator/GOV_WGI_${code}`,
    );
  }
});

test("non-WGI World Bank ids keep their code untouched", () => {
  expect(deepLinkFor("wb-si-pov-gini-arg-2024")).toBe(
    "https://data.worldbank.org/indicator/SI.POV.GINI?locations=AR",
  );
  expect(deepLinkFor("wb-ny-gdp-pcap-cd-bra-2023")).toBe(
    "https://data.worldbank.org/indicator/NY.GDP.PCAP.CD?locations=BR",
  );
});

test("WB latam aggregate ids deep-link to locations=ZJ (LAC)", () => {
  expect(deepLinkFor("wb-ny-gdp-pcap-cd-latam-2025")).toBe(
    "https://data.worldbank.org/indicator/NY.GDP.PCAP.CD?locations=ZJ",
  );
  expect(deepLinkFor("wb-sp-dyn-le00-in-latam-2024")).toBe(
    "https://data.worldbank.org/indicator/SP.DYN.LE00.IN?locations=ZJ",
  );
  // Futuros unweighted mean stays indicator-level (no ZJ stand-in).
  expect(deepLinkFor("wb-ny-gdp-pcap-cd-latam-mean-2024")).toBe(
    "https://data.worldbank.org/indicator/NY.GDP.PCAP.CD",
  );
});

test("OpenAlex ids deep-link by institution country (LATAM = 25-country OR)", () => {
  expect(deepLinkFor("openalex-ai-works-bra-2025")).toBe(
    "https://openalex.org/works?filter=concepts.id:C154945302,authorships.institutions.country_code:br",
  );
  const latam = deepLinkFor("openalex-ai-works-latam-2025");
  expect(latam.startsWith("https://openalex.org/works?filter=concepts.id:C154945302,authorships.institutions.country_code:")).toBe(true);
  expect(latam).toContain("br");
  expect(latam).toContain("mx");
  expect(latam).toContain("|");
  // Must not collapse the regional mean to a single country.
  expect(latam.endsWith("country_code:br")).toBe(false);
});
