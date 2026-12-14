// Dictionary contract for the trust ledger's diligence panel. There is no DOM
// test rig in this repo (tests are pure bun-test logic), so the render contract
// is pinned at its seam: every key the component consumes (TRUST_DILIGENCE_KEYS)
// must exist, non-empty, in all three languages, and the copy must actually
// disclose what the diligence pattern promises — the zero, the license gate, and
// the no-demo-data guarantee. A key that drifts or a language that loses its
// disclosure fails here, not in front of a ministry screen-share.
import { describe, expect, test } from "bun:test";
import { artifactDisclosure, parseContributionsSummary, TRUST_DILIGENCE_KEYS } from "../../lib/trust-ledger-state";
import liveArtifact from "../../../public/api/v1/contributions.json";
import es from "../../i18n/es/components-TrustLedgerDiligence.json";
import en from "../../i18n/en/components-TrustLedgerDiligence.json";
import pt from "../../i18n/pt/components-TrustLedgerDiligence.json";

const DICTS: Record<string, Record<string, string>> = { es, en, pt };
const KEYS = Object.values(TRUST_DILIGENCE_KEYS);

describe("TrustLedgerDiligence dictionaries", () => {
  test("every rendered key exists, non-empty, in es/en/pt", () => {
    for (const [lang, dict] of Object.entries(DICTS)) {
      for (const key of KEYS) {
        expect(`${lang}:${key}:${typeof dict[key]}`).toBe(`${lang}:${key}:string`);
        expect(dict[key]!.trim().length).toBeGreaterThan(0);
      }
    }
  });

  test("no stray keys — dictionaries carry exactly what the component renders", () => {
    for (const [lang, dict] of Object.entries(DICTS)) {
      expect({ lang, keys: Object.keys(dict).sort() }).toEqual({ lang, keys: [...KEYS].sort() });
    }
  });

  test("the empty state discloses count: 0 in every language", () => {
    for (const dict of Object.values(DICTS)) {
      expect(dict[TRUST_DILIGENCE_KEYS.stateEmpty]).toContain("count: 0");
      expect(dict[TRUST_DILIGENCE_KEYS.stateLedgerOff]).toContain("count: 0");
    }
  });

  test("the no-demo guarantee is explicit in every language", () => {
    const demoWord: Record<string, RegExp> = {
      es: /demostraci[oó]n/i,
      en: /demo/i,
      pt: /demonstra[cç][aã]o/i,
    };
    for (const [lang, dict] of Object.entries(DICTS)) {
      expect(dict[TRUST_DILIGENCE_KEYS.noDemo]).toMatch(demoWord[lang]!);
    }
  });

  test("the license gate names all five license postures, mirroring corpusPosture", () => {
    for (const dict of Object.values(DICTS)) {
      expect(dict[TRUST_DILIGENCE_KEYS.gateCiteOnly]).toContain("cite-only");
      expect(dict[TRUST_DILIGENCE_KEYS.gateNonCommercial]).toContain("non-commercial");
      for (const lic of ["open", "cc-by", "share-alike"]) {
        expect(dict[TRUST_DILIGENCE_KEYS.gateOpen]).toContain(lic);
      }
    }
  });

  test("the populated line interpolates the artifact's license-gated counters", () => {
    for (const dict of Object.values(DICTS)) {
      const line = dict[TRUST_DILIGENCE_KEYS.populatedLine]!;
      expect(line).toContain("{count}");
      expect(line).toContain("{redistributable}");
      expect(line).toContain("{citation_only}");
    }
  });

  test("the artifact-note label points at the JSON field, and is a label not a gate", () => {
    for (const [lang, dict] of Object.entries(DICTS)) {
      const label = dict[TRUST_DILIGENCE_KEYS.gateArtifactLabel]!;
      // Names the field so a reviewer can diff the note against the artifact.
      expect(`${lang}:${label.includes("license_gate")}`).toBe(`${lang}:true`);
      // It must not read as a fourth posture bullet — the bullets are our
      // reading of the gate, this only introduces the artifact's own sentence.
      expect(label).not.toContain("→");
      expect(label.length).toBeLessThan(60);
    }
  });
});

describe("TrustLedgerDiligence artifact disclosure", () => {
  // The panel's display path against the real baked artifact — what /contribuir
  // and /confianza now both pass as `summary`. Guards the wiring: if the artifact
  // ever stopped publishing generated_at or license_gate, both surfaces would
  // silently drop those disclosures and only this test would say so.
  test("the shipped /api/v1/contributions.json actually backs the panel", () => {
    const summary = parseContributionsSummary(liveArtifact);
    expect(summary).not.toBeNull();
    const d = artifactDisclosure(summary);
    expect(d.count).toBe(summary!.count);
    expect(d.generatedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(d.licenseGate).not.toBeNull();
    expect(d.licenseGate).toContain("cite-only");
  });

  test("without an artifact the panel still discloses the zero, and invents nothing", () => {
    // Both routes fetch best-effort; a failed fetch must not fabricate a date or
    // a gate sentence, and must not turn the count into anything but 0.
    expect(artifactDisclosure(null)).toEqual({ count: 0, licenseGate: null, generatedOn: null });
  });
});
