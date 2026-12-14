/** Ingest half of the human-in-the-loop judging path. The implementation lives
 *  in export.ts (blinding, stripping and ingest share the map/gold contract and
 *  one seeded PRNG); this module is the canonical import point for consumers
 *  that only parse pasted replies. */
export { ingestVerdicts, type IngestedVerdict, type JudgeMapEntry } from "./export.js";
