import { expect, test } from "bun:test";
import { WAVE_E_ADAPTERS } from "./index";
import { ISO3_COUNTRIES } from "../../lib";
import { inferSourceKey, SOURCE_REGISTRY, deepLinkFor } from "../../../../src/lib/source-registry";

// This file's last test is the only one that touches the network. `bun test` gates
// `prebuild`, which gates every build and every scheduled refresh, so a live probe
// that merely *fails slower* under load is a landmine: it reddens unrelated ships.
// Per AGENTS.md the probe gets its own budget and SKIPS when upstream does not
// answer, asserting only on data it actually received. Observed: ~8s alone, past
// 30s under full-suite contention across 175 files.
const LIVE_BUDGET_MS = Number(process.env.RSF_NDGAIN_BUDGET_MS ?? 25_000);
const TIMED_OUT = Symbol("timed-out");

function withBudget<T>(work: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout>;
  const budget = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), ms);
  });
  return Promise.race([work, budget]).finally(() => clearTimeout(timer));
}

test("wave E registers the RSF and ND-GAIN parameter-cache bridges", () => {
  const names = WAVE_E_ADAPTERS.map((a) => a.name);
  expect(names).toContain("rsf-press-freedom");
  expect(names).toContain("ndgain-country-index");
});

test("RSF/ndgain citation prefixes resolve to the existing registry keys (no UNKNOWN)", () => {
  const rsfPrefixes = ["rsf-score", "rsf-political", "rsf-economic", "rsf-legal", "rsf-social", "rsf-safety"];
  for (const p of rsfPrefixes) {
    expect(inferSourceKey(`${p}-bra-2026`), p).toBe("RSF");
  }
  const ndgainPrefixes = ["ndgain-gain", "ndgain-vulnerability", "ndgain-readiness"];
  for (const p of ndgainPrefixes) {
    expect(inferSourceKey(`${p}-bra-2024`), p).toBe("NDGAIN");
  }
  expect(SOURCE_REGISTRY.RSF).toBeDefined();
  expect(SOURCE_REGISTRY.NDGAIN).toBeDefined();
});

test("NDGAIN citations deep-link per-country (not the bare landing)", () => {
  const url = deepLinkFor("ndgain-gain-bra-2024");
  expect(url).toBe("https://gain-new.crc.nd.edu/country/brazil");
  expect(url).not.toBe(SOURCE_REGISTRY.NDGAIN.url_root);
});

test("RSF citations deep-link per-country (unchanged existing behavior)", () => {
  const url = deepLinkFor("rsf-score-hti-2026");
  expect(url).toBe("https://rsf.org/en/country/haiti");
  expect(url).not.toBe(SOURCE_REGISTRY.RSF.url_root);
});

test("adapters cover all 25 LAC geographies from their own module scope", async () => {
  const rsf = WAVE_E_ADAPTERS.find((a) => a.name === "rsf-press-freedom")!;
  const nd = WAVE_E_ADAPTERS.find((a) => a.name === "ndgain-country-index")!;
  const settled = await withBudget(Promise.all([rsf.run(), nd.run()]), LIVE_BUDGET_MS);
  if (settled === TIMED_OUT) {
    console.log(`  [rsf/ndgain] upstream did not answer within ${LIVE_BUDGET_MS}ms · skipped (no fail)`);
    return;
  }
  const [rsfData, ndData] = settled;

  // A refused network (proxy 403, DNS, offline) makes an adapter return 0 rows: that is
  // "upstream did not answer", same as a timeout. Skip that adapter's assertions, keep
  // every assertion on data that did arrive.
  const SKIP_MSG = "upstream returned no data · skipped (no fail)";
  if (rsfData.length === 0) console.log(`  [rsf/ndgain] rsf-press-freedom: ${SKIP_MSG}`);
  if (ndData.length === 0) console.log(`  [rsf/ndgain] ndgain-country-index: ${SKIP_MSG}`);
  if (rsfData.length === 0 && ndData.length === 0) {
    console.log(`  [rsf/ndgain] ${SKIP_MSG}`);
    return;
  }

  if (rsfData.length > 0) {
    for (const d of rsfData) {
      expect(d.byCountry.size).toBeGreaterThanOrEqual(8);
      for (const iso of d.byCountry.keys()) {
        expect(ISO3_COUNTRIES as readonly string[]).toContain(iso);
      }
    }
    const score = rsfData.find((d) => d.spec.id === "rsf_press_freedom_score");
    expect(score).toBeDefined();
    expect(score!.byCountry.size).toBeGreaterThanOrEqual(24);
  }

  if (ndData.length > 0) {
    expect(ndData.length).toBe(3);
    for (const d of ndData) {
      expect(d.byCountry.size).toBe(25);
      const bra = d.byCountry.get("BRA");
      expect(bra).toBeDefined();
      expect(bra!.length).toBeGreaterThanOrEqual(20);
    }
  }
}, LIVE_BUDGET_MS + 5_000);
