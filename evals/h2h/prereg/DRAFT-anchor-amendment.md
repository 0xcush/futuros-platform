### 5.3 The borrowed anchor sets — sources, removals and the draw (pre-data amendment, 2026-08-24)

§5 commits to "deterministically sampled borrowed sets" without saying which, or
how. This section fixes both, so a third party holding only this document and
`questions.json` can reproduce the draw. Driver: `evals/h2h/questions/sample-anchors.ts`
(pure, unit-pinned) and `evals/h2h/questions/fetch-anchors.ts` (the networked half).

**Five named benchmarks are removed. D1 and the D2 anchor set become MCQ-only.**

The anchor instrument is multiple-choice end to end: `AnchorItem` carries
`choices[]` and an `answer` index, §P.2.1 renders `{CHOICES}` as lettered
options, §P.5.1 scores arms C and D by argmax over the option-letter logprobs,
and §P.5.2 scores arms A and B with `scoreAnchor`. Four of the eight sets the
design spec named cannot be expressed in that format, and one cannot be
obtained under this study's protocol:

| Removed | Dim | Reason |
|---|---|---|
| MATH-500 | D1 | Free-response. There are no options to rank or to extract. |
| IFEval | D1 | Instruction-following, scored by a Python constraint verifier. There is no answer key of options. |
| GPQA-Diamond | D1 | HuggingFace-gated: access requires accepting a licence agreement under an account, and the anonymity protocol treats HuggingFace as one of only two identity leak points. No agreement is accepted under a deliberately anonymous identity. Separately, its terms forbid revealing items in plain text, which is incompatible with a published, reproducible item set. |
| Trueque | D2 | Open-ended QA scored by an LLM judge. **Also a pre-registration error, recorded as such: the version the design spec named — "Trueque 0.2" — has never been publicly released. Only `latam-gpt/Trueque-Benchmark-beta-0.1` (500 rows) exists.** |
| CHOCLO | D2 | Open-ended QA. Spanish only. |

Routing MATH-500 or IFEval into the MCQ path would mean inventing distractors,
at which point it is no longer the borrowed benchmark and its published scores
are no longer a reference point. Routing Trueque or CHOCLO in would mean a
second judge pipeline, and the judges are already this study's largest validity
exposure — §8 F-D discards every judge-scored result at κ < 0.60. Adding two
judged surfaces to a **secondary** outcome (the D2 primary is the home-turf
slice, not the anchor set) multiplies that exposure for no inferential gain.

**Trueque and CHOCLO are deferred, not dropped.** Measuring Latam-GPT against
its own team's published benchmarks has real evidential value, and both are a
named target for any run beyond this beta, conditional on a judge pipeline whose
reliability has been established first. `inria-chile/latamqa_mcq_pt-br` and
`latamqa_mcq_es-es`, which sit behind manual per-user approval, are deferred on
the same account-identity grounds as GPQA-Diamond.

**The surviving composition — 400 items, all MCQ:**

| Dim | n | Dataset | Revision | Licence | Lang | Ids |
|---|---|---|---|---|---|---|
| D1 | 109 | `CohereLabs/Global-MMLU`, config `es`, split `test` | `0e619dbeb34206cd48705a1a0ea7fb21cae09993` | Apache-2.0 | es | `d1-gmmlu-es-001…109` |
| D1 | 91 | `TIGER-Lab/MMLU-Pro`, config `default`, split `test` | `b189ec765aa7ed75c8acfea42df31fdae71f97be` | MIT | en | `d1-mmlu-pro-001…091` |
| D2 | 200 | `inria-chile/latamqa_mcq_es-la`, config `default`, split `train` | `fd9b1a09789db107d77162229cebcad47f32c03e` | MIT | es | `d2-latamqa-001…200` |

LatamQA is generated from Wikipedia "Cultura de &lt;país&gt;" articles; the
dataset is MIT-licensed and the underlying article text is CC BY-SA, attributed
here and in the paper. Item text for all three sets is committed to the
repository under those licences, so the frozen set is inspectable rather than
referenced by hash.

D1's 200 are split by preserving the two surviving sources' original 60 : 50
ratio: 200 × 60/110 = 109.09 → **109**, and 200 × 50/110 = 90.91 → **91**, under
largest-remainder rounding. No discretion was exercised in reallocating the 90
items the three removed D1 sets gave up.

**The draw, stated in full.** For each source, in isolation from the others:

1. **Eligibility — structural only.** A row is eligible iff it is a well-formed
   MCQ: non-empty question, ≥ 2 options, every option non-empty after trimming,
   options mutually distinct as exact strings, and a valid answer index. The
   filter never reads difficulty, subject, country or length, so it cannot shape
   the sample's content.
2. **Row id.** `anchorRowId` = first 16 hex characters of
   `SHA-256(datasetId + " " + question + " " + options.join(" "))`. It is both
   the item's recorded `sourceRowId` and the stratum's sort key. A content hash
   is used rather than a dataset id column because not every source publishes
   one (LatamQA does not) and because it re-derives from the text itself: a
   third party who computes a different hash is holding different text.
3. **Deduplication.** Rows sharing a row id are the same item — MMLU, and
   therefore Global-MMLU, lists some items under more than one subject — and
   collapse into one pool entry, so no question can be drawn twice or carry
   double weight. Where collapsed rows **disagree** on which option is correct,
   the ground truth is ambiguous and the entry leaves the pool entirely;
   choosing between them would be an authoring judgement inside a borrowed
   benchmark. Both counts are reported below.
4. **Sort.** Row ids ascending. Parquet shard order is not part of a published
   dataset's contract; a content-hash sort is.
5. **Shuffle.** Seeded Fisher–Yates over the sorted pool — descending `i`,
   `j = floor(rng() × (i+1))`, swap — then take the first n. This is §P.6.3's
   procedure, applied verbatim to the borrowed sets.
6. **Per-stratum stream.** `mulberry32(masterSeed XOR fnv1a32(datasetId))`, so
   the sources are independent: re-drawing one cannot move another, and the
   order the sources are processed in cannot affect any result.
7. **Choice order.** Global-MMLU and MMLU-Pro publish their options in a fixed
   order, which is part of the benchmark and is preserved unchanged. LatamQA
   stores the correct answer in an `answer` field and its three distractors in
   `distractor1..3`, so the option order is ours to choose; leaving it as given
   would place the correct answer at position A in all 200 items and would score
   every arm's positional prior instead of its knowledge. Each LatamQA item's
   four options are therefore shuffled by the same Fisher–Yates from a
   **per-item** stream, `mulberry32(masterSeed XOR fnv1a32(datasetId + ":" + rowId))`.
   Keying on the row rather than on draw position makes an item's choice order a
   property of the item, identical whether it was drawn 1st or 200th.

The PRNG is written out in `sample-anchors.ts` and re-implementable from its
source comment; `Math.random()` is not used anywhere in the draw. The first
three outputs of `mulberry32(20260823)` are pinned in
`sample-anchors.test.ts` so a re-implementation can be checked in one step.

**Master seed = 20260823**, the value already recorded in `questions.json.seed`.
One master seed serves several independent procedures in this study — the anchor
draw here, the §P.6.3 robustness-pilot draw, and the vLLM sampling block of
§P.4.1. That is intentional and not a copy-paste: each procedure derives its own
stream from the master, and one recorded number is one fewer thing a referee has
to be told.

**Realised counts, recorded before the lock:**

| Dataset | Supplied | Eligible | Dupes collapsed | Conflicts dropped | Pool | Drawn |
|---|---|---|---|---|---|---|
| `CohereLabs/Global-MMLU` (es) | 14,042 | 14,028 | 64 | 0 | 13,964 | 109 |
| `TIGER-Lab/MMLU-Pro` | 12,032 | 12,031 | 0 | 0 | 12,031 | 91 |
| `inria-chile/latamqa_mcq_es-la` | 18,907 | 18,907 | 0 | 0 | 18,907 | 200 |

The 15 ineligible rows are defective source items, not exclusions of ours: 13
list the same option text twice (so two options are simultaneously correct) and
2 carry an empty option.

**No re-draw was performed.** Across the 200 drawn LatamQA items the correct
answer falls at positions A/B/C/D 69 / 33 / 49 / 49 times, which is more uneven
than chance would typically give. The mechanism was checked and is unbiased —
over the full 18,907-row pool the same rule places the answer 4,780 / 4,717 /
4,734 / 4,676 times, χ² = 1.18 on 3 df — so the imbalance in the drawn 200 is
sampling variation, observed after the fact. It is recorded here rather than
cured, because re-rolling a seed until the sample looks better is precisely what
a pre-registered draw exists to prevent.

**R3 is scoped to the authored set.** The ES 60 / PT 20 / EN 20 language mix of
§5.1 R3 governs the 160 authored job-tasks. The borrowed anchors carry the
language of their source benchmark and are not subject to it: D1 is 109 ES /
91 EN and the D2 anchor is 200 ES. No Portuguese anchor exists, because the only
Portuguese MCQ set in this family (`latamqa_mcq_pt-br`) is behind manual
approval. The ES/PT/EN parity secondary outcome is computed on the authored set
only.

**§11 attestation for this amendment.** (a) *Has any scored generation
occurred?* — [TO BE ANSWERED BY THE COMMITTER]. (b) *Has the amender seen any
result?* — [TO BE ANSWERED BY THE COMMITTER]. This amendment does not touch
primary outcomes, family size m = 17, test side, the tolerance rule, the
authored item content, or the falsification thresholds of §8. It changes which
borrowed benchmarks compose D1 and the D2 anchor, and narrows D1's scope claim
accordingly (§3, disclosure 18).

---

## Line edits elsewhere in the document

**§2, H1 — replace:**

```
- **H1 (D1, general intelligence).** Arm A outperforms arm C. This tests model
  choice, not our own work — the Futuros corpus cannot help with GPQA physics or
  MATH-500, so B and D do not run on this dimension.
```

**with:**

```
- **H1 (D1, multiple-choice knowledge and reasoning).** Arm A outperforms arm C.
  This tests model choice, not our own work — the Futuros corpus cannot help
  with Global-MMLU chemistry or MMLU-Pro law, so B and D do not run on this
  dimension. H1 is **not** a claim about general intelligence beyond the
  multiple-choice format: free-response mathematics and instruction-following
  left the dimension with MATH-500 and IFEval (§5.3).
```

**§3, the D1 row — replace:**

```
| D1 | Accuracy, A vs C (MCQ, scored per §7's extraction rule, across Global-MMLU es, MMLU-Pro, GPQA-Diamond, MATH-500, IFEval) | Per-benchmark breakdown |
```

**with:**

```
| D1 | Accuracy, A vs C, across Global-MMLU es and MMLU-Pro (scored per §7's extraction rule). **Scope: D1 measures multiple-choice knowledge and reasoning, and nothing else. It does not measure free-response mathematical reasoning or instruction-following** — MATH-500 and IFEval are not multiple-choice and were removed (§5.3), so no claim about either capability may be drawn from this dimension | Per-benchmark breakdown (two benchmarks) |
```

**§3, the D2 row — replace** `Accuracy on the full 200-item anchor set (Trueque,
CHOCLO, LatamQA); D − C portability read` **with** `Accuracy on the full 200-item
anchor set (Inria LatamQA `es-la`; Trueque and CHOCLO deferred, §5.3); D − C
portability read`.

**§4, multiple-comparisons paragraph — replace** `the five D1 per-benchmark
breakdowns` **with** `the two D1 per-benchmark breakdowns`.

**§P.2.1, closing paragraph — replace:**

```
The D1 anchor sets (Global-MMLU es, MMLU-Pro, GPQA-Diamond, MATH-500, IFEval)
and the D2 anchor sets (Trueque, CHOCLO, LatamQA) carry their own language per
item; the mapping is mechanical and leaves no discretion at run time.
```

**with:**

```
The D1 anchor sets (Global-MMLU es, MMLU-Pro) and the D2 anchor set (Inria
LatamQA `es-la`) carry their own language per item — 109 es and 91 en on D1,
200 es on D2 (§5.3); the mapping is mechanical and leaves no discretion at run
time. MMLU-Pro items carry up to ten options, rendered A … J in array order.
```

---

## New §10 disclosures

```
18. **D1 does not measure free-response reasoning or instruction-following.**
    Three of its five originally named benchmarks were removed before the lock
    (§5.3): MATH-500 and IFEval because they are not multiple-choice and the
    anchor instrument is multiple-choice end to end, GPQA-Diamond because its
    gate requires a licence agreement under an account this study's anonymity
    protocol will not create. What remains — Global-MMLU es and MMLU-Pro —
    measures multiple-choice knowledge and reasoning. "General intelligence"
    must be read as exactly that scope wherever D1 is reported, and a reader
    who wants free-response mathematics or verified instruction-following from
    this study should note that neither was run on any arm.
19. **The D2 anchor set is one Wikipedia-derived benchmark, in one language.**
    Trueque and CHOCLO, the two benchmarks published by Latam-GPT's own team,
    are open-ended and would need a second judge pipeline; they are deferred
    rather than dropped (§5.3), and running against them remains the stronger
    test. What ran instead is Inria LatamQA `es-la`, generated from Wikipedia
    "Cultura de <país>" articles — so the D2 anchor measures encyclopaedic
    regional knowledge as Wikipedia records it, not lived regional or dialectal
    competence, and any model pre-trained on Spanish Wikipedia has seen the
    source articles. That contamination exposure is believed to fall on all
    four arms comparably, but it is not zero and cannot be quantified from our
    artifacts. The anchor set is also Spanish-only, because the Portuguese MCQ
    split is behind manual per-user approval; the D2 anchor therefore carries
    no ES/PT/EN parity read. None of this touches the D2 **primary**, which is
    the 30-item authored home-turf slice.
20. **MCQ text extraction can only understate arms A and B, never overstate
    them.** In 31 of the 400 anchor items one option's text contains another's.
    Where `scoreAnchor` falls through to its third rule — the correct option's
    text must appear and no other option's may (§P.5.2) — such an item can only
    score 0, because the shorter option is found inside the longer one. Arms C
    and D are unaffected: §P.5.1 scores them by logprob ranking and never
    reaches the text rule. The bias is therefore against arms A and B, which is
    against H1's direction and against arm B on D2, and it is left uncorrected
    rather than repaired item-by-item after the fact.
```
