// D3/D4 battery filter — reuses the h2h question set, excludes home-turf (D2-only).

import type { JobTask } from "../h2h/types.js";

/** Full D3/D4 job tasks (93 items): authored D3 or D4, not home-turf. */
export function d3d4Battery(tasks: JobTask[]): JobTask[] {
  return tasks.filter(
    (t) => (t.dimension === "D3" || t.dimension === "D4") && !t.homeTurfSlice,
  );
}

/** Publisher-verified EV slice — one expectedValue, official ground truth only (h2h §3). */
export function evSlice(tasks: JobTask[]): JobTask[] {
  return d3d4Battery(tasks).filter((t) => {
    if (t.expectedValues.length !== 1) return false;
    const ev = t.expectedValues[0];
    return ev.groundTruthClass !== "staff-estimate" && ev.groundTruthClass !== "contested";
  });
}

/** Stratified pilot: one D3 regulator, one D4 allocator, one D3 non-EV (provenance-only). */
export function pilotItems(tasks: JobTask[]): JobTask[] {
  const battery = d3d4Battery(tasks);
  const d3ev = battery.find((t) => t.dimension === "D3" && t.expectedValues.length === 1);
  const d4ev = battery.find((t) => t.dimension === "D4" && t.expectedValues.length === 1);
  const d3no = battery.find((t) => t.dimension === "D3" && !t.expectedValues.length);
  const out = [d3ev, d4ev, d3no].filter(Boolean) as JobTask[];
  if (out.length < 3) throw new Error("pilot: could not stratify 3 items from battery");
  return out;
}
