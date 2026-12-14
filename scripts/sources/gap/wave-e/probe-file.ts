/**
 * probe-file.ts — dry-run the adapters exported by ONE wave-E module.
 *
 * The wave-level harness (`gap/probe.ts`) reads `GAP_ADAPTERS`, so probing a new
 * adapter through it means first registering it in `wave-e/index.ts` — the one
 * shared append point this wave exists to avoid. Several builders registering
 * half-finished adapters at once is exactly the collision CLAUDE.md
 * ("coordinating many instances" §3) warns about.
 *
 * So: point this at the module file instead. It imports the file, finds every
 * exported `Adapter` (an object with `name` + `run`), runs them, and writes
 * nothing. A module can therefore be built and verified end-to-end before its
 * one line ever lands in the index.
 *
 *   bun run scripts/sources/gap/wave-e/probe-file.ts who-ghed.ts
 *   bun run scripts/sources/gap/wave-e/probe-file.ts ./ipu-parline.ts --json
 *
 * Prints per indicator: country count, year span, and one real (iso3, year,
 * value) triple, flagging anything under the 8-country floor that
 * `ingest-multisource` would silently drop.
 */
import path from "node:path";
import type { Adapter, IndicatorData } from "../../lib";

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const target = args.find((a) => !a.startsWith("-"));

if (!target) {
  console.error("usage: bun run scripts/sources/gap/wave-e/probe-file.ts <module.ts> [--json]");
  process.exit(1);
}

const resolved = path.resolve(
  target.startsWith(".") || path.isAbsolute(target) ? target : path.join(import.meta.dir, target),
);

const mod: Record<string, unknown> = await import(resolved);
const adapters = Object.values(mod).filter(
  (v): v is Adapter =>
    !!v && typeof v === "object" && typeof (v as Adapter).name === "string" &&
    typeof (v as Adapter).run === "function",
);

if (!adapters.length) {
  console.error(`no exported Adapter in ${resolved} — export a { name, run } object`);
  process.exit(1);
}

const report: Array<Record<string, unknown>> = [];
let indicators = 0;
let thin = 0;

for (const adapter of adapters) {
  const t0 = Date.now();
  let data: IndicatorData[];
  try {
    data = await adapter.run();
  } catch (e) {
    console.error(`✗ ${adapter.name} threw: ${(e as Error).message}`);
    process.exitCode = 1;
    continue;
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (!asJson) console.log(`\n=== ${adapter.name} · ${data.length} indicator(s) · ${secs}s`);
  for (const d of data) {
    indicators++;
    const years = [...d.byCountry.values()].flat().map((p) => p.year);
    const span = years.length ? `${Math.min(...years)}-${Math.max(...years)}` : "-";
    const [iso, series] = [...d.byCountry.entries()][0] ?? ["-", [] as { year: number; value: number }[]];
    const last = series[series.length - 1];
    const under = d.byCountry.size < 8;
    if (under) thin++;
    report.push({
      adapter: adapter.name, id: d.spec.id, geos: d.byCountry.size, span,
      unit: d.spec.unit, source_key: d.spec.source_key,
      sample_url: d.spec.source_url(iso === "-" ? "BRA" : iso),
      sample: last ? [iso, last.year, last.value] : null, under_floor: under,
    });
    if (!asJson) {
      console.log(
        `  ${d.spec.id.padEnd(42)} ${String(d.byCountry.size).padStart(2)} geos  ${span.padEnd(10)}` +
          ` e.g. ${iso} ${last?.year ?? "-"} = ${last?.value ?? "-"} ${d.spec.unit}` +
          (under ? "  ⚠ under the 8-country floor — would be dropped" : ""),
      );
      console.log(`  ${"".padEnd(42)} ↳ ${d.spec.source_url(iso === "-" ? "BRA" : iso)}`);
    }
  }
}

if (asJson) console.log(JSON.stringify(report, null, 2));
else console.log(`\n${indicators} indicator(s) across ${adapters.length} adapter(s)` + (thin ? ` · ${thin} below the coverage floor` : ""));
