import { describe, expect, test } from "bun:test";
import {
  artifactDisclosure,
  contribuirPanelView,
  disclosedCount,
  parseContributionsSummary,
  trustLedgerView,
  type ContributionsSummary,
  type TrustLedgerView,
} from "./trust-ledger-state";

// The exact shape of the live artifact (public/api/v1/contributions.json).
const LIVE_EMPTY = {
  api_version: "1",
  generated_at: "2026-08-29T04:17:28.143Z",
  license_gate:
    "License-gated: cite-only contributions are published as citation references only (no values republished); non-commercial is aggregates-only; open/cc-by/share-alike may be baked as indicators.",
  count: 0,
  redistributable: 0,
  citation_only: 0,
  contributions: [],
};

describe("trustLedgerView", () => {
  test("configured + 0 → the honest empty state", () => {
    expect(trustLedgerView(true, 0)).toBe("empty");
  });

  test("unconfigured + 0 → ledger_off, a distinct disclosure", () => {
    expect(trustLedgerView(false, 0)).toBe("ledger_off");
  });

  test("rows always win — populated regardless of the configuration probe", () => {
    expect(trustLedgerView(true, 3)).toBe("populated");
    // A stale configured=false next to real rows must not hide them.
    expect(trustLedgerView(false, 1)).toBe("populated");
  });
});

describe("parseContributionsSummary", () => {
  test("parses the live empty artifact — count:0 is a valid, disclosable state", () => {
    const s = parseContributionsSummary(LIVE_EMPTY);
    expect(s).not.toBeNull();
    expect(s!.count).toBe(0);
    expect(s!.redistributable).toBe(0);
    expect(s!.citation_only).toBe(0);
    expect(s!.license_gate).toContain("cite-only");
    expect(s!.generated_at).toBe("2026-08-29T04:17:28.143Z");
  });

  test("keeps the license-gated counters on a populated artifact", () => {
    const s = parseContributionsSummary({
      ...LIVE_EMPTY,
      count: 5,
      redistributable: 3,
      citation_only: 2,
      contributions: [{}, {}, {}, {}, {}],
    });
    expect(s).toEqual({
      count: 5,
      redistributable: 3,
      citation_only: 2,
      license_gate: LIVE_EMPTY.license_gate,
      generated_at: LIVE_EMPTY.generated_at,
    });
    expect(trustLedgerView(true, s!.count)).toBe("populated");
  });

  test("unrecognizable shapes → null, never an invented count:0", () => {
    expect(parseContributionsSummary(null)).toBeNull();
    expect(parseContributionsSummary(undefined)).toBeNull();
    expect(parseContributionsSummary("nope")).toBeNull();
    expect(parseContributionsSummary({})).toBeNull();
    expect(parseContributionsSummary({ count: "0" })).toBeNull();
    expect(parseContributionsSummary({ count: NaN })).toBeNull();
    expect(parseContributionsSummary({ count: -1 })).toBeNull();
  });

  test("missing optional fields degrade to safe defaults", () => {
    const s = parseContributionsSummary({ count: 0 });
    expect(s).toEqual({ count: 0, redistributable: 0, citation_only: 0, license_gate: "", generated_at: "" });
  });
});

describe("disclosedCount", () => {
  // /contribuir holds two views of the ledger — the live /api/contribute stats
  // and the baked artifact. Rows anywhere win, so neither stale zero can hide
  // real pledges from a reviewer.
  test("both zero → zero", () => {
    expect(disclosedCount(0, 0)).toBe(0);
    expect(disclosedCount()).toBe(0);
  });

  test("rows on either side win", () => {
    expect(disclosedCount(0, 4)).toBe(4);
    expect(disclosedCount(4, 0)).toBe(4);
    expect(disclosedCount(2, 7)).toBe(7);
  });

  test("absent or non-finite views are ignored, never treated as rows", () => {
    expect(disclosedCount(undefined, null)).toBe(0);
    expect(disclosedCount(undefined, 3)).toBe(3);
    expect(disclosedCount(NaN, 0)).toBe(0);
    expect(disclosedCount(Infinity, 2)).toBe(2);
    expect(disclosedCount(-5, 0)).toBe(0);
  });

  test("paired with trustLedgerView, an empty panel can never hold a non-zero count", () => {
    // If either view reports rows the surface routes to `populated`, so the
    // non-populated branch (which renders the numeral) is only ever reached at 0.
    const view = trustLedgerView(true, disclosedCount(0, 6));
    expect(view).toBe("populated");
    expect(trustLedgerView(true, disclosedCount(0, 0))).toBe("empty");
  });
});

describe("artifactDisclosure", () => {
  // The summary→screen path: exactly what the panel displays out of the artifact.
  test("the live empty artifact discloses its zero, date and gate sentence", () => {
    const d = artifactDisclosure(parseContributionsSummary(LIVE_EMPTY));
    expect(d.count).toBe(0);
    expect(d.generatedOn).toBe("2026-08-29");
    expect(d.licenseGate).toContain("cite-only");
    expect(d.licenseGate).toBe(LIVE_EMPTY.license_gate);
  });

  test("a populated artifact's count reaches the screen, not a literal", () => {
    expect(artifactDisclosure(parseContributionsSummary({ ...LIVE_EMPTY, count: 12 })).count).toBe(12);
  });

  test("no artifact → the promised zero, and nothing invented around it", () => {
    for (const missing of [null, undefined]) {
      expect(artifactDisclosure(missing)).toEqual({ count: 0, licenseGate: null, generatedOn: null });
    }
  });

  test("omitted or blank fields render nothing — never a fabricated gate or date", () => {
    const d = artifactDisclosure(parseContributionsSummary({ count: 0 }));
    expect(d).toEqual({ count: 0, licenseGate: null, generatedOn: null });
    const blank = artifactDisclosure(parseContributionsSummary({ count: 0, license_gate: "   ", generated_at: " " }));
    expect(blank.licenseGate).toBeNull();
    expect(blank.generatedOn).toBeNull();
  });
});

describe("contribuirPanelView", () => {
  // /contribuir must never invent a count:0 disclosure when neither source
  // answered, and must not render the populated one-liner (artifact count can
  // disagree with the live KPI grid above).
  test("both sources missing → no panel", () => {
    expect(
      contribuirPanelView({
        hasProbeStats: false,
        hasArtifact: false,
        ledgerConfigured: true,
      }),
    ).toBeNull();
  });

  test("probe only → empty or ledger_off panel", () => {
    expect(
      contribuirPanelView({
        hasProbeStats: true,
        hasArtifact: false,
        ledgerConfigured: true,
        probeCount: 0,
      }),
    ).toBe("empty");
    expect(
      contribuirPanelView({
        hasProbeStats: true,
        hasArtifact: false,
        ledgerConfigured: false,
        probeCount: 0,
      }),
    ).toBe("ledger_off");
  });

  test("artifact only → empty or ledger_off panel", () => {
    expect(
      contribuirPanelView({
        hasProbeStats: false,
        hasArtifact: true,
        ledgerConfigured: true,
        artifactCount: 0,
      }),
    ).toBe("empty");
    expect(
      contribuirPanelView({
        hasProbeStats: false,
        hasArtifact: true,
        ledgerConfigured: false,
        artifactCount: 0,
      }),
    ).toBe("ledger_off");
  });

  test("populated → no panel on /contribuir", () => {
    expect(
      contribuirPanelView({
        hasProbeStats: true,
        hasArtifact: true,
        ledgerConfigured: true,
        probeCount: 0,
        artifactCount: 4,
      }),
    ).toBeNull();
    expect(
      contribuirPanelView({
        hasProbeStats: true,
        hasArtifact: false,
        ledgerConfigured: true,
        probeCount: 3,
      }),
    ).toBeNull();
    expect(
      contribuirPanelView({
        hasProbeStats: false,
        hasArtifact: true,
        ledgerConfigured: false,
        artifactCount: 1,
      }),
    ).toBeNull();
  });
});

describe("the composed route invariants the panel's copy depends on", () => {
  // The panel's two honesty promises are properties of how /contribuir and
  // /confianza COMPOSE these functions, not of any one of them:
  //
  //   1. the non-populated branch never shows a non-zero numeral — its copy is
  //      the literal sentence "count: 0" and its verify line the literal
  //      `{ "count": N, "contributions": [] }`, so a numeral that disagreed
  //      would contradict itself in the same screenshot;
  //   2. the populated one-line summary is only ever rendered over an artifact
  //      that actually backs its numerals — otherwise it would assert
  //      "0 public contributions" over a ledger the live probe called non-empty.
  //
  // Both held only in prose until here. These pin the compositions themselves,
  // so a future caller that re-wires the panel fails a test instead of a
  // ministry screen-share.
  const COUNTS = [undefined, 0, 1, 7] as const;

  /** What each surface hands the panel, given the ledger state it observed. */
  function panelProps(view: TrustLedgerView, summary: ContributionsSummary | null) {
    return { view, disclosed: artifactDisclosure(summary), backing: summary?.count ?? 0 };
  }

  function assertHonest({ view, disclosed, backing }: ReturnType<typeof panelProps>) {
    if (view === "populated") {
      // Promise 2 — the numerals on screen come from the artifact, not a zero
      // the panel filled in because its fetch hadn't landed.
      expect({ view, backing: backing > 0 }).toEqual({ view, backing: true });
      expect(disclosed.count).toBe(backing);
    } else {
      // Promise 1 — the numeral agrees with the "count: 0" copy beside it.
      expect({ view, count: disclosed.count }).toEqual({ view, count: 0 });
    }
  }

  test("/contribuir: panel only when a source backs it; never fabricated zeros", () => {
    // The panel sits in the `stats.recent.length > 0` ELSE branch. It renders
    // only when contribuirPanelView returns a non-null empty/ledger_off view —
    // both sources missing or a populated count suppress the panel entirely.
    for (const probe of [undefined, 0] as const) {
      for (const artifact of COUNTS) {
        for (const ledgerConfigured of [true, false]) {
          const summary = artifact === undefined ? null : parseContributionsSummary({ count: artifact });
          const view = contribuirPanelView({
            hasProbeStats: probe !== undefined,
            hasArtifact: summary !== null,
            ledgerConfigured,
            probeCount: probe,
            artifactCount: summary?.count,
          });
          if (view === null) {
            // No evidence, or rows exist elsewhere — panel stays off.
            const wouldBe = trustLedgerView(ledgerConfigured, disclosedCount(probe, summary?.count));
            expect(probe === undefined && summary === null || wouldBe === "populated").toBe(true);
          } else {
            assertHonest(panelProps(view, summary));
          }
        }
      }
    }
  });

  test("/confianza: one artifact both routes and renders the panel", () => {
    for (const artifact of COUNTS) {
      if (artifact === undefined) continue; // the surface renders nothing without a parsed artifact
      for (const ledgerOn of [true, false]) {
        const summary = parseContributionsSummary({ count: artifact })!;
        assertHonest(panelProps(trustLedgerView(ledgerOn, summary.count), summary));
      }
    }
  });

  test("a probe reporting rows the artifact hasn't baked still can't fabricate a summary", () => {
    // The one composition that would break promise 2: the live probe says rows
    // exist while the artifact is absent or still zero. /contribuir cannot
    // reach it (rows in the probe mean `recent` is non-empty, so the panel
    // isn't rendered at all) — asserted here so a re-wire that DOES reach it,
    // by routing on the probe alone, fails loudly.
    const routedByProbeAlone = trustLedgerView(true, disclosedCount(3, undefined));
    expect(routedByProbeAlone).toBe("populated");
    expect(artifactDisclosure(null).count).toBe(0);
    // ...which is exactly the contradiction assertHonest rejects.
    expect(() => assertHonest(panelProps(routedByProbeAlone, null))).toThrow();
  });
});
