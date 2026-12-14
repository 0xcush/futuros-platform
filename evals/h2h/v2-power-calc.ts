/** Sample-size and MDE table for V2 confirmatory stratum — amendment §3 / FUNDER-V2-PLAN.
 *  Uses V1 discordance rates as planning priors; re-estimate after confirmatory arm-A pilot. */
import { holmBonferroni, minimumDetectableEffect } from "./stats/inference.js";
import { V2_CONFIRMATORY_FAMILY, V2_HOLM_FAMILY_SIZE } from "./stats/v2-family.js";

/** V1 EV slice discordance (b01+b10)/n — planning priors only. */
const V1_PSI = {
  "D3-B-C": 20 / 28,
  "D4-B-C": 8 / 17,
  "D4-B-A": (0 + 12) / 17,
} as const;

function holmAlphaStep(familySize: number, rank: number): number {
  return 0.05 / (familySize - rank + 1);
}

function fmtPct(x: number): string {
  return `${(x * 100).toFixed(1)} pp`;
}

function main(): void {
  const ns = [17, 30, 45, 60, 80, 100];
  const psiValues = [0.3, 0.47, 0.55] as const;
  console.log("# V2 confirmatory power sketch\n");
  console.log(`Holm family size (confirmatory primary): **${V2_HOLM_FAMILY_SIZE}** tests\n`);
  console.log("## Holm step thresholds (α = 0.05)\n");
  console.log("| Rank | Contrast | Holm threshold |");
  console.log("|---:|---|---:|");
  V2_CONFIRMATORY_FAMILY.forEach((t, i) => {
    console.log(`| ${i + 1} | ${t.dimension} ${t.contrast} | ${holmAlphaStep(V2_HOLM_FAMILY_SIZE, i + 1).toFixed(5)} |`);
  });
  console.log("\n## McNemar MDE (paired risk difference, 80% power, α = 0.05 two-sided)\n");
  console.log("| n | ψ = 0.30 | ψ = 0.47 (V1 D4 B−C) | ψ = 0.55 |");
  console.log("|---:|---:|---:|---:|");
  for (const n of ns) {
    const cols = psiValues.map((psi) => fmtPct(minimumDetectableEffect(n, psi)));
    console.log(`| ${n} | ${cols.join(" | ")} |`);
  }
  console.log("\n## D4 B−C sample-size justification\n");
  console.log(`- V1 observed: n = 17, effect +47 pp, p = 0.0078, **Holm does not reject** (family m = 17).`);
  console.log(`- V1 discordance ψ ≈ ${(V1_PSI["D4-B-C"] * 100).toFixed(0)}% (${8} discordant / 17 pairs).`);
  console.log(`- At n = 17, MDE(ψ = 0.47) ≈ ${fmtPct(minimumDetectableEffect(17, V1_PSI["D4-B-C"]))} — effect sits at the detection edge.`);
  console.log(`- At n = 60, MDE(ψ = 0.47) ≈ ${fmtPct(minimumDetectableEffect(60, V1_PSI["D4-B-C"]))} — a +47 pp effect survives Holm with margin.`);
  console.log(`- **Target:** ≥ 30 confirmatory D4 EV items (amendment bucket) → ~60 pairs with V1 replication stratum optional.`);
  console.log("\n## Sanity: Holm over uniform p-values\n");
  const demo = holmBonferroni(Array(V2_HOLM_FAMILY_SIZE).fill(0.004));
  console.log(`All p = 0.004 → ${demo.filter(Boolean).length}/${V2_HOLM_FAMILY_SIZE} reject at m = ${V2_HOLM_FAMILY_SIZE}.`);
}

if (import.meta.main) main();
