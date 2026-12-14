/**
 * Live dry-run of the Sentinel-5P adapters. Writes nothing.
 *
 *   bun run scripts/sources/hf/sentinel5p-probe.ts [co|no2|all] [--days=1] [--json]
 *
 * Prints, per product, the newest complete OFFL day, the orbits read, the
 * range-read volume, and every country-day row with its pixel count.
 */
import { S5P_PRODUCTS, type S5pObservation, type S5pProductKey, runSentinel5p } from "./sentinel5p-tropomi";

const args = process.argv.slice(2);
const which = (args.find((a) => !a.startsWith("--")) ?? "all") as S5pProductKey | "all";
const days = Number(args.find((a) => a.startsWith("--days="))?.split("=")[1] ?? 1);
const asJson = args.includes("--json");

const keys: S5pProductKey[] = which === "all" ? ["co", "no2"] : [which];
const report: Record<string, unknown> = {};
for (const k of keys) {
  const p = S5P_PRODUCTS[k];
  const t0 = Date.now();
  const res = await runSentinel5p(p, { days });
  const rows = res.observations as S5pObservation[];
  report[k] = { coverage: res.coverage_iso3, rows };
  if (!asJson) {
    console.log(`\n== ${p.label} (${p.source}) · ${rows.length} rows · ${res.coverage_iso3.length} geos · ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    for (const r of rows) {
      console.log(
        `${r.iso3} ${r.period} ${p.field}=${r[p.field]} px=${r.s5p_pixels} orbits=${r.s5p_orbits?.join("+")} ${r.source_url}`,
      );
    }
    if (res.coverage_iso3.length < 8) console.log("⚠ under the 8-geo floor for this run");
  }
}
if (asJson) console.log(JSON.stringify(report, null, 1));
