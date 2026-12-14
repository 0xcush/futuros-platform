/**
 * probe.ts — dry-run one or more gap adapters and print their coverage.
 *
 * The ingest path (scripts/ingest-multisource.ts) writes 260 parameter-cache
 * cells plus citations.json; running it to find out whether a new adapter
 * returns anything is both slow and dirty. This runs the adapter in isolation
 * and writes nothing:
 *
 *   bun run scripts/sources/gap/probe.ts                # every gap adapter
 *   bun run scripts/sources/gap/probe.ts worldbank iadb # substring match
 *
 * Prints, per indicator: country count, year span, and one real (iso3, year,
 * value) triple so the numbers can be eyeballed against the source before any
 * of them reach a cell. An indicator under the 8-country floor is flagged —
 * ingest-multisource would silently drop it.
 */
import { GAP_ADAPTERS } from "./index";
import type { Adapter } from "../lib";

const terms = process.argv.slice(2).map((t) => t.toLowerCase()).filter((t) => !t.startsWith("-"));
const selected: Adapter[] = GAP_ADAPTERS.filter(
  (a) => terms.length === 0 || terms.some((t) => a.name.toLowerCase().includes(t)),
);

if (!selected.length) {
  console.error(
    `no gap adapter matches ${JSON.stringify(terms)} · available: ` +
      (GAP_ADAPTERS.map((a) => a.name).join(", ") || "(none registered yet)"),
  );
  process.exit(1);
}

let indicators = 0;
let thin = 0;

for (const adapter of selected) {
  const t0 = Date.now();
  let data;
  try {
    data = await adapter.run();
  } catch (e) {
    console.error(`✗ ${adapter.name} threw: ${(e as Error).message}`);
    continue;
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\n=== ${adapter.name} · ${data.length} indicator(s) · ${secs}s`);
  for (const d of data) {
    indicators++;
    const years = [...d.byCountry.values()].flat().map((p) => p.year);
    const span = years.length ? `${Math.min(...years)}-${Math.max(...years)}` : "-";
    const [iso, series] = [...d.byCountry.entries()][0] ?? ["-", []];
    const last = series[series.length - 1];
    const flag = d.byCountry.size < 8 ? "  ⚠ under the 8-country floor — would be dropped" : "";
    console.log(
      `  ${d.spec.id.padEnd(42)} ${String(d.byCountry.size).padStart(2)} geos  ${span.padEnd(10)}` +
        ` e.g. ${iso} ${last?.year ?? "-"} = ${last?.value ?? "-"} ${d.spec.unit}${flag}`,
    );
    if (d.byCountry.size < 8) thin++;
  }
}

console.log(
  `\n${indicators} indicator(s) across ${selected.length} adapter(s)` +
    (thin ? ` · ${thin} below the coverage floor` : ""),
);
