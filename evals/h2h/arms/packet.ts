import type { ArmResult } from "./ab.js";

/** Arm D's travel file: id → the evidence arm B actually retrieved, truncated
 *  box-side. A missing entry silently turns arm D into arm C (ruling F2), so
 *  building the packet REQUIRES an entry per id: ids with empty evidence are
 *  listed in `empty` for the run report, never silently dropped. Keys are
 *  sorted so the serialized packet hashes stably across runs. */
export function buildEvidencePacket(
  results: ReadonlyMap<string, Pick<ArmResult, "evidence">>,
): { packet: Record<string, string>; empty: string[] } {
  const packet: Record<string, string> = {};
  const empty: string[] = [];
  for (const id of [...results.keys()].sort()) {
    const evidence = results.get(id)!.evidence;
    packet[id] = evidence;
    if (evidence === "") empty.push(id);
  }
  return { packet, empty };
}

/** Prefer lines that carry figures or citation ids so arm D fits in 4,096 tokens.
 *  Empty input stays empty — the caller still lists it in `empty`. */
export function figureFirstPacket(evidence: string, maxChars = 8_000): string {
  const trimmed = evidence.trim();
  if (!trimmed) return "";
  if (trimmed.length <= maxChars) return trimmed;
  const lines = trimmed.split(/\n+/);
  const keep = lines.filter((ln) => /\d/.test(ln) || /cite|http|\[\d/i.test(ln));
  const preferred = (keep.length ? keep : lines).join("\n");
  if (preferred.length <= maxChars) return preferred;
  return preferred.slice(0, maxChars);
}
