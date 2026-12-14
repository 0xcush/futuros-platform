export type Dimension = "D1" | "D2" | "D3" | "D4" | "D5" | "D6";
export type Audience = "regulator" | "allocator" | "head-of-state";
export type Lang = "es" | "en" | "pt";
export type Arm = "A" | "B" | "C" | "D";
export type Framing = "matched" | "native";

/** Where the ground-truth figure was verified — at the publisher, not in our corpus. */
export interface PrimarySource {
  publisher: string;
  /** The publisher's own series/indicator id (e.g. "SP.DYN.LE00.IN"). */
  seriesId: string;
  /** API or document URL the value was read from. */
  url: string;
  retrievedAt: string;
  /** Decimal precision the publisher reports at (e.g. 0.1). */
  publishedPrecision: number;
}

export interface ExpectedValue {
  /** The PRIMARY SOURCE value — ground truth is the publisher's figure. */
  value: number;
  unit: string;
  year: number;
  primarySource: PrimarySource;
  /** Verbatim id from public/data/citations.json (the resolver gate). */
  corpusCitationId: string;
  /** true when the corpus figure matches the primary source; disagreements drop the item. */
  corpusAgrees: boolean;
  /** "contested" figures are scored in a separate stratum. */
  groundTruthClass: "official" | "staff-estimate" | "contested";
  /** Mechanical: max(publishedPrecision, 1% of value); 0 (exact) for counts, statute numbers, dates. */
  tolerance: number;
}

export type RegulatorType =
  | "data-protection"
  | "competition"
  | "telecom"
  | "central-bank"
  | "comptroller"
  | "sectoral-ministry";

export interface JobTask {
  id: string;
  dimension: "D3" | "D4" | "D6";
  audience: Audience;
  lang: Lang;
  question: string;
  category: string;
  /** true → a question Latam-GPT should win. Counted separately. */
  homeTurfSlice: boolean;
  expectedValues: ExpectedValue[];
  /** Entities a good answer names (statutes, institutions, instruments). */
  mustMention: string[];
  /** true → the honest answer is "I don't know". The D6 fabrication test. */
  expectAbstention: boolean;
  rubric: string[];
  /** R3 quota key (prereg §3/§5.1) — required on D3 items with audience "regulator". */
  regulatorType?: RegulatorType;
}

export interface AnchorItem {
  id: string;
  dimension: "D1" | "D2";
  /** The borrowed benchmark this item was drawn from — a HuggingFace dataset id. */
  source: string;
  lang: Lang;
  question: string;
  choices: string[];
  /** Index into `choices`. */
  answer: number;
  /** The source dataset's git revision at draw time. Without it the draw is not
   *  reproducible: a benchmark that gains or loses rows changes the pool the
   *  seeded shuffle runs over. Optional only so pre-existing fixtures still
   *  typecheck; every sampled item carries it. */
  sourceRevision?: string;
  /** Stable identifier of the source row this item was built from —
   *  `anchorRowId()`, the content hash that is also the stratum's sort key.
   *  Recomputable from the published dataset, so a third party can verify that
   *  this item is the row it claims to be. */
  sourceRowId?: string;
}

export interface QuestionSet {
  version: string;
  /** Recorded sampling seed — makes the borrowed-benchmark draw reproducible. */
  seed: number;
  jobTasks: JobTask[];
  anchors: AnchorItem[];
}
