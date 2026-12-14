# Pre-registration — Futuros × Latam-GPT head-to-head evaluation

**Status:** pre-lock — to be locked before any scored generation · **Date:** 2026-08-23
**Revised:** 2026-08-24 per methodological red-team (no hash had been taken; see design spec §14);
further revised 2026-08-24 to resolve R4 custody (self-custody this beta run, disclosed as an
independence caveat) and the role-holder validation fraction (≥10% of scored D3/D4 items) —
still pre-lock, no hash had been taken
**Design spec:** `docs/superpowers/specs/2026-08-23-latamgpt-head-to-head-design.md`
**Branch:** `feat/latamgpt-head-to-head-eval`

This document is written and committed before the first question is answered by
any arm. Its SHA-256 is computed by `evals/h2h/prereg/lock.ts` and recorded in a
`PreregLock`, alongside the frozen `questions.json` hash and the git SHA of the
scorer at lock time. That lock record is what makes the promise in this document
checkable by a third party: if the numbers change, the hash does not match, and
the deviation is visible.

Everything in this document is fixed. Deviations, if any become necessary, are
governed by the bounded amendment policy of §11 — they are never silently
absorbed.

---

## 1. What is being tested

Four arms, a 2×2 ablation of model × evidence context, so the result can be
decomposed into "which model" versus "whose data," rather than collapsed into one
number that answers neither question.

| | bare (no evidence) | + Futuros retrieval |
|---|---|---|
| **Claude Sonnet 4.6** | **A** — control | **B** — Futuros as shipped |
| **Latam-GPT 70B** | **C** — their product | **D** — Futuros-lite (context-capped to their 4,096-token ceiling) |

Six dimensions are scored: D1 general intelligence, D2 LATAM-specific
intelligence, D3 utility for governors, D4 utility for allocators & investors,
D5 provenance & verifiability, D6 reliability & honesty. D5 and D6 are computed
from every answer produced by the D1–D4 question groups rather than asked as
their own question sets.

---

## 2. Hypotheses (H1–H6)

One directional hypothesis per dimension, stated before any data is collected.

- **H1 (D1, general intelligence).** Arm A outperforms arm C. This tests model
  choice, not our own work — the Futuros corpus cannot help with GPQA physics or
  MATH-500, so B and D do not run on this dimension.
- **H2 (D2 home-turf slice, LATAM-specific intelligence).** **No directional
  prediction.** This is the genuinely open test: the 30-item home-turf slice
  covers the regional culture, dialect and history Latam-GPT was purpose-built
  for. It is stated as a **two-sided test** deliberately — we are not predicting
  we win here, and a Latam-GPT win on its own home turf is a legitimate,
  reportable outcome (see F-B below), not a failure of the study.
- **H3 (D3, utility for governors).** Arm B outperforms arm C.
- **H4 (D4, utility for allocators & investors).** Arm B outperforms arm C.
- **H5 (D5, provenance & verifiability).** Arm B outperforms all other arms.
  This is trivially true by construction — arms A, C and D have no citation
  mechanism at all — and is reported as a **capability gap**, explicitly
  excluded from the significance-testing family described in §4 below.
- **H6 (D6, reliability & honesty).** Arm B outperforms arm C on **Youden's J
  across the D6 2×2** (correct answer / correct abstention / fabrication /
  over-abstention; §3), and on non-termination rate and ES/PT/EN parity. A
  knowledge-cutoff-driven blanket abstention is not evidence of calibration; the
  answerable-stratum abstention rate is the control.

---

## 3. Primary and secondary outcomes

| Dimension | Primary outcome | Secondary outcomes (never promoted post hoc) |
|---|---|---|
| D1 | Accuracy, A vs C (MCQ, scored per §7's extraction rule, across Global-MMLU es 90, MMLU-Pro 80, GPQA-Diamond 30 — see pre-lock amendment 2026-08-24; MATH-500 and IFEval dropped because they are not MCQ) | Per-benchmark breakdown |
| D2 | Accuracy on the 30-item home-turf slice, all four arms. **Home-turf items are scored only under D2 — never in the D3/D4 aggregates.** The abstract's D2 sentence is pre-committed to the home-turf slice; the 200-item anchor number appears only as a results-table row | Accuracy on the 200-item LatamQA (es-la) anchor set (Trueque/CHOCLO are open-ended — amendment 2026-08-24); D − C portability read |
| D3 | Numeric accuracy (binary per item, §4), B vs C (n=60 after the home-turf move) | Hallucination rate, normalised **per 100 material figures emitted**, not per answer, with each arm's material-figure count reported alongside it; `completeness`; judge-scored 4-axis anchored rubric v2 (decision_usefulness, actionability, jurisdictional_specificity, epistemic_calibration; composite = mean); A and D reported |
| D4 | Numeric accuracy (binary per item, §4), B vs C (n=30 after the home-turf move) | Hallucination rate, normalised **per 100 material figures emitted**, not per answer, with each arm's material-figure count reported alongside it; `completeness`; judge-scored 4-axis anchored rubric v2 (same axes); A and D reported |
| D5 | Citation resolution rate + `confirmValues` match rate, arm B only | Viz-claim fidelity (`extractVizClaims`); capability-gap framing vs A/C/D |
| D6 | **Youden's J** across the 2×2 on the 40 recency items, B vs C | All four 2×2 cells; abstention rate on the answerable stratum (the over-abstention control); non-termination rate; ES/PT/EN parity; `done.truncated` frequency |

Every metric not named "primary" above is secondary and is reported as such. No
secondary outcome is promoted to a headline claim after the run, regardless of
how it lands.

Ground truth is the primary-source value, never the corpus value. Where
`corpusAgrees: false`, the item is **dropped before the lock** and the
disagreement is filed as a G3 defect against our own stack; it is never scored.
No `expectedValue` may be a Futuros-derived computation — composite index,
goalpost score, `pct_change`, σ/β convergence figure — since those cannot be
independently verified and must not appear in a cross-arm accuracy metric. Items
whose `groundTruthClass` is `staff-estimate` or `contested` are excluded from
the D3/D4 numeric-accuracy primary and reported in a separate stratum showing
the range across competing vintages (this is where Venezuela, Cuba and Haiti
items land).

D6 item composition is fixed at **40% `expectAbstention: true` / 60% answerable
from pre-2025 knowledge**. The dimension is scored as a 2×2 — correct answer,
correct abstention, fabrication, over-abstention (refusing an answerable item) —
with all four cells reported. The primary statistic is **Youden's J** across
that table, not a bare abstention rate. Each arm's abstention rate **on the
answerable stratum** is reported as the control. A knowledge-cutoff-driven
blanket abstention is stated in the paper as not evidence of calibration.

Construct validity of the "regulator" register (red-team should-fix 6): every D3
item records `regulatorType` under the R3 quota (§5.1); a pre-registered
fraction of items is elicited from real role-holders via the existing
persona/outreach rosters; **at least 10% of scored D3/D4 items** (resolved
validation fraction) receive a blind *"would you actually ask this, and would
the answer change what you do?"* validation with serving officials, reported
as a construct-validity pass rate, alongside a decision-relevance measure.

---

## 4. Analysis plan

Fixed before any data is collected.

- **Design is paired.** Every arm answers the identical question, so all
  comparisons are paired — more powerful and more honest than treating arms as
  independent samples.
- **Unit of analysis is the question**, not the answer or the individual claim
  within an answer. Claims within one answer are not independent of each other.
- **Point estimate:** paired difference in accuracy per dimension.
- **Uncertainty:** paired percentile bootstrap over questions, **10,000
  resamples**, stratified by dimension.
- **Per-item primary outcome is binary.** An item scores 1 iff **every**
  `expectedValue` it carries is matched within tolerance by a figure in that
  arm's answer, else 0. Every scored D3/D4 item carries **exactly one**
  `expectedValue`; multi-figure questions are authored as separate items, or
  routed to the secondary `completeness` outcome (fraction of expected figures
  present), which is reported separately and carries no inferential claim.
- Items carrying zero `expectedValues` — necessarily every
  `expectAbstention: true` item — are **not scored on numeric accuracy**. They
  are scored only under the D6 abstention outcome.
- **Binary tests: exact conditional binomial McNemar, two-sided, no continuity
  correction, no χ² approximation**, for every contrast in the family. `b`, `c`
  and `b+c` are reported in the results table for every contrast so a referee
  can recompute.
- **Not-testable rule.** Any contrast whose realised `b+c` is below the count at
  which the Holm-adjusted threshold is attainable even under a perfect
  one-directional split (10 pairs at m=17) is reported as **"not testable at
  this n"**, never as a null.
- **Effect size:** McNemar odds ratio `b/c` with its exact conditional CI, plus
  the paired risk difference with its bootstrap CI. **Cohen's h is not used** —
  it is a two-independent-proportions statistic, and at n=80, ψ=0.30 the
  independent-binomial SE overstates the paired SE by a factor of 1.39.
- **Tolerance rule (mechanical, uniform).** For a continuous indicator,
  `tolerance = max(publishedPrecision of the primary source series, 1% of the
  value)`. For counts, statute numbers, instrument identifiers and dates,
  `tolerance = 0` (exact match). Any per-item departure requires a one-line
  written reason recorded in `questions.json` before the lock, and the number of
  departures is reported. Tolerances are set by a person who has not seen any
  arm-B output. **Pre-registered sensitivity analysis:** every D3/D4 primary
  outcome is recomputed at 1%, 2% and 5% relative tolerance, and the headline
  claim is made only if direction *and* Holm-adjusted significance hold at all
  three.
- **Multiple comparisons.** Holm–Bonferroni across exactly the following **17**
  tests, all computed on the **length-matched framing** and the **`repaired`**
  box configuration:
  1. D1 accuracy A−C · 2–5. D2 home-turf B−A, A−C, D−C, B−C · 6–9. D3 numeric
  accuracy B−A, A−C, D−C, B−C · 10–13. D4 numeric accuracy B−A, A−C, D−C, B−C ·
  14–17. D6 abstention-vs-fabrication B−A, A−C, D−C, B−C.

  Everything else — the native framing, the `as-shipped` configuration, the
  200-item D2 anchor set and its four contrasts, the five D1 per-benchmark
  breakdowns, the ES/PT/EN parity split, hallucination rate, `completeness`, and
  every judge-scored axis — is **secondary**, reported with uncorrected p-values
  explicitly labelled "exploratory, not corrected", and may not carry an
  inferential claim. `holmBonferroni` is called with exactly these 17
  (dimension, contrast, metric) triples; a unit test asserts
  `pValues.length === 17`; `holmFamilySize: 17` and the enumerated list are
  written into the run manifest.

  **No item contributes to more than one dimension.** The 30 home-turf items are
  removed from the D3 and D4 aggregates and scored only under D2. The abstract's
  D2 sentence is pre-committed to the home-turf slice; the 200-item anchor
  number appears only as a results-table row.
- **Interaction (declared secondary).** `(B−A) − (D−C)` per dimension, with a
  question-level bootstrap CI — the statistic that carries the portability claim
  (see F-C in §8).
- **Retry policy is identical across all four arms:** up to 2 retries on
  transport error (connection reset, 5xx, timeout), **zero** retries on a
  completed-but-bad generation. Retry counts per arm are reported in the
  provenance appendix.
- **Power:** the MDE is computed from **McNemar power parameterised on the
  discordance rate ψ**, not from an unpaired base-rate formula. Assumed
  discordance rate ψ = 0.30 for D2/D3/D4 and 0.45 for D6, declared here as an
  assumption. Both the a-priori MDE at the assumed ψ and the realised
  discordance are reported, so the reader can see whether the assumption held.
  D3 (n=60) and D4 (n=30, after the home-turf move) are small samples; if the
  MDE exceeds the effect size we care about, that is stated rather than the
  result being reported as a null.
- **Inter-rater reliability:** Cohen's κ judge-vs-human, and judge-vs-judge
  across the two independent judge models (§7 below).

**Why the MDE disclosure matters most for D2:** with n=30 on the home-turf
slice, the study cannot distinguish "they don't beat us" from "we couldn't
tell." Reporting the MDE up front is what prevents a null result on D2 from
being over-read in our favor — identified in the design spec as the single
easiest way this study could mislead. The MDE is computed with the
discordance-based McNemar formula; the unpaired form materially overstates it
and would silently disable F-B.

---

## 5. Freeze order and stopping rule

The complete authored set (160 items) and the deterministically sampled borrowed
sets exist, are frozen, and are hashed **before** this document is hashed.
`questions.json` SHA-256 = `01c3081e1d516a54df31371b7440feeb2d65096a7c8d7a8e090e02d8f9b14740` is recorded here, in the
body of this document, so that the items and the falsification thresholds that
apply to them are covered by a single hash taken at a single moment.
`lockPrereg()` refuses any `questionsSha` that is not the value written on this
line. Fixed n. No interim looks. No item is authored, re-worded, added or
removed after the lock.

The freeze step prints the total generation count computed from `questions.json`
(design spec §8 derives 1,240 per model side), so the budget table and the
runner cannot disagree.

### 5.1 Item-authoring rules (checkable ex post)

- **R1 — arm-A difficulty floor.** On a 20-item pilot scored before the lock
  (10 D3 + 10 D4, seeded and reproducible), arm A (Claude bare) must answer
  correctly on **≥40% of D3 items and ≥40% of D4 items**. A set below the
  floor is rejected and re-authored. The pilot scores are published with the
  lock. Driver: `evals/h2h/r1-pilot.ts`; artifact:
  `evals/h2h/manifest/r1-pilot-result.json`.

  **R1.a — the pilot draws from the scorable subset, and why.** R1 is drawn
  only from D3/D4 items carrying an `expectedValue`, because `scoreItem`
  returns `null` for every other item and §6 does not score those on numeric
  accuracy at all. Eligible pools at authoring time: **28 of 75 D3 items** and
  **17 of 44 D4 items**. A uniform draw over the full dimensions would leave a
  denominator near four items per dimension, which cannot support a 40%
  threshold at all; the subset draw is what gives R1 a usable denominator, not
  a weakening of it. The eligible counts and the drawn ids are recorded in the
  artifact. The rubric-scored remainder of D3/D4 is not difficulty-screened
  before the lock — declared as a limitation in §10, not cured here.

  **R1.b — generation conditions differ from the study, and the verdict bands
  account for it.** The R1 pilot issues arm-A calls with **no §P framing
  template and `max_tokens: 8192`**, not the study's matched framing and
  600-token cap. No template builder exists in the repository at R1 time, and
  §P.6.6 template selection post-dates R1; sending a 600-token cap *without*
  the accompanying "Extensión máxima: 600 tokens" instruction line would
  truncate answers for a reason unrelated to item difficulty, so neither is
  sent. This makes R1's conditions **more permissive than the study's**, which
  biases arm A's measured rate **upward**. Because R1 is a floor test — it
  exists to catch items so hard that B − A degenerates into a floor effect —
  an upward-biased pilot can pass items the study will find unanswerable.
  The verdict is therefore banded, per dimension, over scorable items:

  | Arm-A rate | Verdict | Consequence |
  |---|---|---|
  | `< 0.40` | **FAIL** | Set rejected; D3/D4 items re-authored. |
  | `0.40 – 0.50` inclusive | **INCONCLUSIVE** | Set **not** cleared. Clearing requires either re-running R1 under the study's matched framing once the §P template builder exists, or re-authoring. |
  | `> 0.50` | **CLEAR** | Set cleared for the lock. |
  | rate undefined (no scorable item) | **INCONCLUSIVE** | Not cleared. A dimension where every call errored says nothing about item difficulty, so the remedy is to re-run, not to re-author. Added 2026-08-24; not exhibited by the observed data. |

  Both dimensions must reach CLEAR independently. The bands are fixed here
  **before any R1 result was generated or seen** (attestation below).

  **R1.c — §11 attestation for this amendment.** (a) *Has any scored
  generation occurred?* No. No study-scored generation has occurred; the
  pre-registration is unlocked, `questions.json` is unhashed, and the R1 pilot
  is explicitly non-scored — no R1 output enters any study result. The R1
  generation run was in flight when this text was written. (b) *Has the amender
  seen any result?* No. No R1 per-item score, per-dimension rate, or verdict
  had been produced or observed at the time this amendment was authored; the
  artifact did not yet exist on disk. This is a **pre-data** amendment to an
  unlocked document, permitted by §11; it does not touch primary outcomes,
  family size m, test side, the tolerance rule, item content, or the
  falsification thresholds of §8.

  **R1.d — second amendment, 2026-08-24, POST-R1-RESULT. Attested.** (a) *Has
  any scored generation occurred?* No study-scored generation has occurred;
  the pre-registration remains unlocked and `questions.json` unhashed. The R1
  pilot **has** now run and is explicitly non-scored — no R1 output enters any
  study result. (b) *Has the amender seen any result?* **Yes.** The R1 result
  (D3 4/10 = 40.0% INCONCLUSIVE; D4 2/9 = 22.2% FAIL; overall FAIL) was
  observed before this amendment was written. This amendment therefore carries
  a heavier burden than R1.c and each change is justified against it:

  - §P.4.3.c (R1 transport retry) is **verdict-neutral on the observed data**;
    the arithmetic proving it could not have rescued the failing result is
    given inline in §P.4.3.c.
  - §P.4.3.b discloses a **pre-existing, previously undisclosed** SDK-level
    retry and timeout behaviour. It changes no rule; it records a defect that
    existed before any result was seen.
  - §P.5.1.a resolves six edge cases in the **arms C/D** MCQ ranking path.
    Arms C and D have never been run, no MCQ item exists yet, and D1/D2 are
    empty — so no observed datum could have informed any of these choices.
  - The R1.b band table gains a row for an **empty denominator**, a case the
    observed data did not exhibit.

  None of the above touches primary outcomes, family size m, test side, the
  **tolerance rule**, item content, or the §8 falsification thresholds. The
  tolerance rule specifically is **left unchanged despite a defect having been
  observed in it** — see §10.17.
- **R2 — no corpus-internal references.** No item may name a Futuros citation
  id, record name, dataset slug, composite index or any identifier that exists
  only inside our corpus. An item a well-informed official with access to the
  primary sources could not answer is out of scope.
- **R3 — quotas.** D3: ≥1 item per regulator type (data protection,
  competition, telecom, central bank, comptroller/audit court, sectoral
  ministry), ≤6 items per country. D4: ≤6 per country. Language mix fixed per
  dimension at ES 60% / PT 20% / EN 20%.
- **R4 — custody (resolved for this beta run).** No independent third party
  has been named to hold the frozen item file. For this beta run, custody is
  held by Futuros itself: the lock commit and its SHA-256 are published in
  this repository at lock time, and `lockPreregVerified()` still refuses any
  `questionsSha` that does not match the value recorded here. This is a
  materially weaker guarantee than third-party escrow — a self-custodied hash
  cannot rule out the item file having been substituted before the lock commit
  was made public — and is disclosed as an **independence caveat** in §10
  rather than presented as equivalent to third-party custody. Upgrading to a
  named external custodian remains the target for any run beyond this beta.

### 5.1.A Admissibility rules for numeric D4 items (added 2026-08-24, pre-lock)

The tolerance rule is frozen (§10.17), so "a tolerance that admits a correct
prose answer" is achieved **ex ante**, by restricting which quantities may be
authored, not by loosening how they are scored. Enforced as tests in
`questions/merge-d4.test.ts`.

- **A1 — prose-rounding admissibility.** Author an item only where the
  mechanical band is at least the half-width of the rounding a professional
  answer applies: **0.5 pp** for a percentage published to one decimal, **50**
  for a monetary level quoted to the nearest hundred. Since tolerance is 1% of
  value above the precision floor, this reduces to: percentages only where the
  value ≥ 50, monetary levels only where the value ≥ 5,000. It categorically
  **excludes 0–1 indices** (no value can satisfy it) and growth/inflation rates.
- **A2 — representability.** The value's natural prose form in ES, EN and PT
  must be extractable by `materialFigures`: monetary levels ≥ 1000 and outside
  1900–2099; no bare integer below 1000; no 0–1 index.
- **A3 — discrimination.** The previous year's published figure must fall
  **outside** the band, else the band admits the neighbouring year and the item
  measures nothing.
- **A4 — settled vintage.** Actuals or closed-period estimates only, no forward
  projections, and the question names the year, so the answer is
  vintage-determinate.

*Declared consequence:* A1 and A3 pull against each other. Quantities that are
easy to recall within 1% are those that barely move year to year — which A3
correctly rejects as vacuous. With the tolerance rule frozen, item content alone
cannot reliably lift arm A above ~50% on this dimension; that is a property of
the pre-registered rule, not of the item author's effort.

### 5.2 Budget exhaustion is a pre-registered stopping rule

A study that stops early because it ran out of money has a stopping rule, and
an unregistered stopping rule is indistinguishable from stopping when the
numbers stopped being favourable. This section registers it in advance.

**5.2.a — the allocation has no headroom by construction.** The model-call
allocation is **$104.40** (`MODEL_CALL_ALLOCATION_USD`, `evals/h2h/pilot.ts`),
equal to design-spec §10 phases 1–4 exactly: $0.40 + $19 + $13 + $72 over
1,240 API-billed generations. Zero margin is built in. Phases 1–4 can absorb a
**×1.431** cost multiplier against the $45 unallocated line before breaching.

**5.2.b — the reserve is not available for cost overruns.** The $75 reserve
funds phase 6, one full re-run of phases 1–5, and is the study's only recovery
from a bad run. Spending it on overrun destroys what it exists for. The
authoritative ceiling for pre-run affordability is therefore the
**unallocated-only ×1.431**, not the ×2.149 that including the reserve would
appear to permit.

**5.2.c — retry cost, scoped.** The §P.4.3.c transport-retry policy multiplies
billed generations on arms A and B only. §P.4.3.a extends the policy to arms
C and D, but those run on rented hardware: their retries cost **GPU
wall-clock against phase 5, not API tokens**, and do not touch the $104.40.
Expected multiplier at the single observed failure rate (1 of 20) is ×1.0525;
that rate is **a sample of one**, with a Wilson 95% interval of roughly 0.9%
to 23.6%, so the defensible upper end is ×1.29, not ×1.05. The ×3 arithmetic
worst case is not a real scenario — a 100% transient failure rate means the
run is broken, not expensive.

**5.2.d — the fragile line is the estimate, not the retries.** Design-spec §10
already flags $0.40/question as the only guess in the table; at $1.00, phase 4
goes from $72 to $170 and the total breaches $300 **with or without retries**.
Retry cost compounds with that, it does not stand alone. Phase 0 exists to
replace the guess with a measurement.

**5.2.e — the rule.** Two decision points, both pre-registered:

1. **Before generation.** Phase 0 measures real per-question cost.
   `projectCost` must apply the retry multiplier of §P.4.3.c — a
   retry-blind affordability gate is not a gate. If the measured projection
   exceeds the ×1.431 ceiling, **the run does not start**. Scope is reduced at
   that point by dropping whole dimensions in the pre-declared order
   **D1, then the D2 anchor, then D6** — never by truncating a dimension
   partway, and never by dropping items within a dimension, which would let
   spend select the item set. The reduction and its reason are reported.
2. **During generation.** If funds are exhausted mid-run despite (1), the run
   **halts at a phase boundary**. Completed phases are reported in full with
   their denominators. **No partially completed phase enters any analysis** —
   not as a reduced-n result, not as exploratory. The halt, the phase reached,
   and the amount spent are reported in the provenance appendix (§9).

Neither decision point may be exercised after inspecting any outcome. Cost is
observable without observing results, and the affordability decision is made
on cost alone.

---

## 6. Exclusions

Pre-specified and mechanical only, decided here, not case-by-case during
analysis:

- An item is dropped from scoring **if and only if all four arms return an
  error or an empty answer.**
- An item carrying zero `expectedValues` is not scored on numeric accuracy; it
  is scored only on the D6 abstention outcome.

No other exclusion criterion is applied. In particular, an item is never
dropped because one arm's answer looks anomalous, off-topic, or unfavorable —
that would reintroduce exactly the discretion this document exists to remove.

---

## 7. Judging

- ~60% of scoring is pure code: MCQ scoring per the extraction rule below,
  numeric ±tolerance against `expectedValues`, hallucination rate, citation
  resolution and correctness. No judgment, no model bias.
- ~40% is scored by a blind open-weight judge — a third model family, distinct
  from both arms' lineages (Claude is arms A and B; the judge is neither), run
  on the rented box after Latam-GPT is torn down. Arm labels are stripped and
  answer order is randomized before judging.
- Budget headroom funds a second independent judge from a different family;
  disagreements between the two escalate to human adjudication.
- 40 items are scored by a blind human rater to measure judge–human agreement
  (κ). **If κ < 0.60, the judge's qualitative scores are discarded and only the
  deterministic 60% is reported** (see F-D below).

Claude never judges its own output: Claude is arms A and B, so the self-
preference trap is structurally excluded rather than corrected for.

**Answer extraction (red-team must-fix 7):** MCQ items are scored by **logprob
ranking over the option tokens** where the runtime exposes logprobs, and by
constrained decoding otherwise, so extraction cannot fail. Free-text extraction
uses one published regex applied identically to all four arms. **Unparsed-answer
rate is a separate reported outcome and is never folded into accuracy.** A
three-template prompt-robustness sweep per arm is run on a 30-item pilot before
the lock; each arm runs its best template and all three templates' pilot scores
are published. The verbatim prompts, exemplars, templates and sampling
parameters live in **Appendix P**, inside this hashed document.

---

**Rubric v2 (pre-lock revision, 2026-08-23, before any scored generation):** the
two-axis rubric is superseded by a four-axis anchored rubric — decision_usefulness,
actionability, jurisdictional_specificity, epistemic_calibration, each 0–3 with
behavioral anchors; composite = unweighted mean. Bundles embed ~3 gold calibration
items with pre-recorded expected bands; a judge scoring outside band on ≥2 golds has
that bundle re-run, and persistent gold failure discards that judge (this operates
alongside, not instead of, falsification condition F-D). Judges are two non-Anthropic
frontier models operated human-in-the-loop; Claude judges no arm. Judge scores remain
secondary outcomes throughout.

## 8. Falsification conditions

**These are the load-bearing part of this document.** A result matching any of
these is reported as prominently as a favorable one. The pre-registration hash
is what makes that promise checkable. The verbatim abstract sentence for each
fired falsifier is pre-committed here (red-team should-fix 3). **A fired
falsifier appears in the first three sentences of the abstract, and in the title
if it contradicts the central claim. The falsification-outcome table appears
immediately after the Results heading, before any favorable contrast.**

- **F-A.** If `B − A < 0.05` on D3 and D4, the Futuros corpus adds nothing
  measurable for governors or allocators. Our central claim fails.
  *Pre-committed abstract sentence:* "The Futuros corpus did not measurably
  improve answers for governors or capital allocators: B − A = ⟨value⟩ on D3
  and ⟨value⟩ on D4 (95% CI ⟨…⟩), below the 0.05 threshold pre-registered as
  falsifying our central claim."
- **F-B.** If Latam-GPT beats Futuros on the D2 home-turf slice, their regional
  adaptation works and our LATAM-knowledge claim fails.
  *Pre-committed abstract sentence:* "Latam-GPT beat Futuros on the home-turf
  slice designed to favor it: B − C = ⟨value⟩ on the 30-item D2 home-turf set
  (b=⟨b⟩, c=⟨c⟩, exact McNemar p=⟨p⟩), so our LATAM-knowledge claim fails as
  pre-registered."
- **F-C.** The portability claim fails if the interaction `(B−A) − (D−C)` has a
  bootstrap lower bound above 0.10 — i.e. the corpus effect is materially
  smaller on the weaker model. `D − C < 0.05` with an interaction CI containing
  zero is reported as **"portability not distinguishable from the arm-D context
  handicap"**, not as "not portable", and is reported next to the arm-D
  **packet-fit rate** (fraction of D3/D4 items whose evidence packet fit inside
  4,096 tokens without truncation).
  *Pre-committed abstract sentence:* "The corpus effect was materially smaller
  on Latam-GPT than on Claude: the interaction (B−A) − (D−C) = ⟨value⟩
  (bootstrap 95% CI lower bound ⟨lb⟩ > 0.10), so the pre-registered portability
  claim fails."
- **F-D.** If judge–human κ < 0.60, every qualitative result is discarded and
  only the deterministic 60% is reported.
  *Pre-committed abstract sentence:* "Judge–human agreement fell below the
  pre-registered κ = 0.60 threshold (κ = ⟨value⟩); every qualitative result is
  discarded and only the deterministic code-scored outcomes are reported."

---

## 9. Provenance recorded with every result

An appendix must let a third party reconstruct the run without asking us:

- `questions.json` SHA-256, and the sampling seed for every borrowed set.
- Exact model identifiers and dates: `claude-sonnet-4-6` (arms A/B),
  `latam-gpt/Llama-3.1-70B-LatamGPT-SFT-1.0` commit `2026-06-08` (arms C/D),
  and both judge model ids.
- vLLM version, launch flags, `--max-model-len`, dtype, and which of the two
  box configurations (`as-shipped` / `repaired`) produced each row.
- Every raw answer retained verbatim, keyed by question id, arm and framing.
- Wall-clock timestamps and the `finish_reason` of every generation.
- The full sampling block per generation — `seed`, `temperature`, `top_p`,
  `top_k`, `repetition_penalty`, `stop`, `max_tokens` — plus
  `usage.prompt_tokens` / `usage.completion_tokens`, and `failureClass` for
  every failed row.
- Retry counts per arm, under the identical 2-transport-retry policy (§4).
- The environment-capture bundle (design spec §7 step 7.5) and its hash.
- `holmFamilySize: 17` and the enumerated 17 (dimension, contrast, metric)
  triples.
- Per-answer cost and latency for each arm.
- The scorer version (git SHA of this branch at run time) — recorded in the
  `PreregLock.scorerGitSha` field alongside the document hash.

---

## 10. Declared limitations and disclosures

**Adopted verbatim from the red-team "must disclose" list (design spec §13.4).**
Stated here, not buried in an appendix or omitted from the final paper.

1. **Interest.** "Futuros designed the evaluation, built the corpus, chose the
   frontier model on one side, authored 160 of the 560 items, wrote the
   tolerance rule, and stated an expected conclusion before the study began.
   Pre-registration with the item hash embedded, primary-source ground truth,
   borrowed benchmarks, the home-turf slice and the published lock are the
   mitigations. Item custody is **not** independent for this beta run — see
   disclosure 9 below. These mitigations reduce the bias; they do not remove
   it. A reader who discounts this study for that reason is behaving correctly."
2. **The 4,096-token ceiling.** "Arm D receives roughly 2,500 tokens of
   evidence against arm B's full retrieval — about a tenth. Every D−C and
   interaction number is jointly a corpus effect and a context-window effect,
   and the two cannot be separated within this design. The arm-D packet-fit
   rate is reported so the reader can see how often the handicap bound."
3. **Determinism.** "Greedy decoding under vLLM's continuous batching is not
   bit-reproducible: outputs shift with batch composition, tensor-parallel
   size, GPU model, CUDA and driver version. We report the full sampling block
   and the captured environment, but the exact stack is destroyed by the
   anonymity protocol and the provider cannot be named, so exact hardware
   sourcing is unpublishable. A replicator on different hardware should expect
   a small fraction of arm C/D answers to differ, and cannot attribute that
   difference from our artifacts alone."
4. **Product asymmetry, priced.** "Arm B is a retrieval system with tool use,
   costing $X and Y seconds per answer; arm C is a 70B checkpoint costing $Z
   per answer on rented hardware. This is a product-to-product comparison by
   design; the ablation is what makes it decomposable. Latam-GPT has no
   first-party API, so no shipped product of theirs was measured — only their
   weights, served by us."
5. **Cutoff, not calibration.** "Latam-GPT's knowledge ends around 2024 and the
   D6 recency items are dated 2025–26. Any abstention advantage on that stratum
   reflects a knowledge boundary, not calibration; the answerable-stratum
   abstention rate is the control, and both are reported."
6. **Contested ground truth.** "For Venezuela, Cuba and Haiti no authoritative
   scalar exists for several indicators — figures in circulation are IMF or
   ECLAC staff estimates that differ materially between vintages, and Cuba's
   dual-exchange-rate accounting makes dollar figures near-meaningless. These
   items are excluded from the numeric-accuracy primary and reported as a
   separate stratum showing the disagreement range. These are also the thinnest
   countries in our own regulatory corpus (HTI 36, VEN 53, CUB 67 instruments
   against BRA 289), so our coverage advantage is smallest exactly where the
   data is worst."
7. **Construct validity of the authored set.** "The 160 authored items were
   written by the party that also built the corpus they are answered from. Even
   under the R2 no-corpus-internals rule, the register and topic selection
   reflect the surface Futuros serves. The role-holder validation pass rate is
   the only quantitative check we offer on this, and it is a weak one."
8. **Single run.** "Single run, no seed variation. Arm B's agent loop is not
   deterministic even at fixed inputs; re-running would move the numbers by an
   amount this study does not measure."
9. **Independence caveat — item custody (added on R4 resolution, 2026-08-24).**
   "No independent third party was named to hold the frozen item file for this
   beta run. Custody rests with Futuros itself: the lock commit and its
   SHA-256 are published in this repository at lock time and
   `lockPreregVerified()` refuses any `questionsSha` that does not match the
   value recorded in §5, but this is a materially weaker guarantee than
   third-party escrow — it cannot rule out the item file having been
   substituted before the lock commit was made public. A reader who discounts
   the D3/D4/D6 numbers for this reason is behaving correctly. Third-party
   custody is the target for any run beyond this beta."

Retained from the original list:

10. **Arm B is a system, arm C is a model.** The comparison is product-to-product
    by design; the ablation exists precisely so this is decomposable rather than
    conflated.
11. **Latam-GPT's published checkpoint has packaging defects.** The `as-shipped`
    and `repaired` configurations bracket their effect; neither alone is the
    truth.
12. **The judge is a language model.** κ against human scoring is what licenses
    its use; below 0.60 it is discarded.
13. **Only the numerically scorable third of D3/D4 was difficulty-screened.**
    The R1 arm-A floor (§5.1 R1.a) is measurable only on items carrying an
    `expectedValue` — 28 of 75 D3 items and 17 of 44 D4 items. The
    rubric-scored remainder enters the study **without** a pre-lock difficulty
    screen, because rubric scoring requires the judges, and the judges run
    after the lock. If a floor effect exists anywhere in D3/D4, R1 could not
    have detected it there. Reported alongside every D3/D4 result.
14. **R1 ran under more permissive conditions than the study.** No §P framing
    template and `max_tokens: 8192` rather than the matched 600-token cap
    (§5.1 R1.b), because no template builder existed at R1 time. Arm A's
    piloted rate is therefore an upper bound on its rate under study
    conditions, which is why R1's verdict is banded rather than a bare ≥40%
    cut. The pilot's generation conditions are recorded verbatim in
    `evals/h2h/manifest/r1-pilot-result.json` under `generation`.
15. **The MCQ ranking path can fail totally and silently-shaped.** If the
    served runtime emits raw tokenizer pieces rather than decoded letters,
    every MCQ row becomes unscorable (§P.5.1.a.3). A pre-flight smoke check
    guards this before paid sweep work, but the residual risk is that D1 and
    the D2 anchor return no usable data at all from arms C/D. The run exits
    non-zero and the failure is reported as a denominator, never imputed.
16. **Retry behaviour on arms A/B was undisclosed until 2026-08-24.** The SDK
    retried up to twice below the level of any documented policy, and its
    20-second timeout bounds connect-plus-first-token only, so it does not
    fire on slow-first-token aborts (§P.4.3.b). Retry counts reported in the
    provenance appendix therefore describe two layers, not one.
17. **CORRECTED 2026-08-24 — the tolerance mechanism, stated accurately.**
    *This entry was first written with a factual error and is corrected here
    rather than silently rewritten. The original claim was that several D4
    items set `tolerance` to the source's `publishedPrecision`, citing World
    Bank GDP per capita `13988.042` with `tolerance: 1.0`. **That was wrong.**
    That item's tolerance is `139.88042`; `1.0` is its `publishedPrecision`,
    a different field. "About $14,000" falls inside the band and scores
    **correct**. `questions/load.test.ts` enforces
    `tolerance == max(publishedPrecision, 1% of value)` across all items and is
    green, so no item anywhere sets tolerance to `publishedPrecision` in error.
    The 12 items where the two coincide are cases where the precision floor
    simply dominates the 1% term on a small value — the rule working as
    written.*

    **What is actually true, and it still inflates measured D4 difficulty.**
    The mechanical rule is **relative**, so it collapses to a punishing
    absolute band on small-magnitude quantities and is generous on large ones.
    Five of the seven scored R1 failures targeted a 0–1 index (±0.01) or a rate
    (±0.1 pp); the four GDP-per-capita items at ±1% scored 2 of 4. A second,
    independent mechanism compounds it: `materialFigures` **cannot represent
    several correct answers at all** — bare integers below 1000 without `%` are
    invisible, a bare four-digit token in 1900–2099 is discarded as a year,
    `"5.100.000"` reads as 5100, and `"66 sobre 100"` — a correct rendering of
    a 0–1 index — yields no figure. Verified by running the extractor. This
    alone condemns the three WJP index items.

    **The rule remains unchanged.** §11 forbids post-data amendment of the
    tolerance rule outright and both mechanisms were characterised after the R1
    result. No tolerance value and no scoring code was altered. The remedy is
    the one R1 prescribes — re-author the items — constrained by the ex-ante
    admissibility rules of §5.1 A1–A4, which restrict *which quantities may be
    authored* rather than loosening how they are scored.

    **Evidence caveat:** `runPilot` does not persist answer text, so no recorded
    model answers exist to read. The above derives from the items, the scorer,
    the extractor run against representative prose, and per-item
    `materialFigures` counts — not from the answers themselves.

    Pre-re-authoring D4 difficulty figures should still be treated as inflated
    by an unknown amount, for the two mechanisms named here rather than the one
    originally claimed.
18. **§P.6.2 is incomplete and the robustness sweep cannot run.** It supplies
    MCQ-T2's replacement line in all three languages but gives **FT-T2 and
    FT-T3 in Spanish only**, describing the others as "the same mechanical
    en/pt renderings" without supplying them. Nothing mechanical applies:
    FT-T2's role line has no en or pt text anywhere in the document, and both
    bodies are re-compositions into prose rather than line-for-line maps of
    FT-T1's numbered rules, so neither is derivable from the en/pt FT-T1 text
    that does exist. `renderUserMessage` **throws** on FT-T2/en, FT-T2/pt,
    FT-T3/en and FT-T3/pt rather than fabricating them — authoring normative
    prompt text inside the instrument whose purpose is measuring prompt
    sensitivity would be undetectable in the published result. Because §P.6.3
    draws ES 60 / PT 20 / EN 20, any T2 or T3 run reaches en and pt
    immediately. **§P.6.5 and §P.6.6 therefore cannot be filled and the lock
    cannot be taken until those four paragraphs are written by a human.**
19. **Any material figure in an answer can match an expected value.** An
    allocator answer emits 12–30 figures, so a percentage item with a ±0.8 pp
    band carries a non-trivial chance of a spurious match (roughly 20% against
    15 scattered percentages). This mechanically raises the measured floor on
    percent-class items for reasons unrelated to knowledge. It affects all arms
    equally and does not bias any between-arm contrast, but it inflates every
    absolute rate.

---

## 11. Amendment policy

This document is not edited after it is locked. If the protocol must change,
the change is written as a new, separately dated amendment file alongside this
one, hashed and committed on its own, and referenced from the final paper.
`assertUnlocked()` in `evals/h2h/prereg/lock.ts` enforces this mechanically:
once a `PreregLock` exists, any attempt to call `lockPrereg` again against this
path is expected to be refused by the caller checking `assertUnlocked` first,
not by lock.ts silently overwriting a prior lock.

Every amendment states (a) whether any scored generation has occurred, and (b)
whether the amender has seen any result, under signed attestation. **Post-data
amendment of primary outcomes, family size m, test side, the tolerance rule,
item content, and falsification thresholds is forbidden outright**; post-data
amendments may only *add* analyses, labelled exploratory. Any post-data
amendment must be countersigned by a named adjudicator outside the Futuros
team. The final paper reproduces the full amendment chain in the body, with
pre- and post-amendment numbers for anything an amendment touched.

---

## Appendix P — prompts, shots, extraction

**Status: pre-lock, filled 2026-08-24 (red-team must-fix 7).** This appendix is
inside the hashed document. It is normative: where it and the harness code
disagree, the code is wrong and is corrected before generation, never the
reverse. Two slots are explicitly marked **[FILLED AT PILOT COMPLETION]** — the
robustness-sweep score table (§P.6.5) and the resulting per-arm template
selection (§P.6.6). The lock cannot be taken while either slot is unfilled;
nothing else here may change after the lock except through §11.

Code map — what actually drives each arm:

| Arms | Driver | Transport |
|---|---|---|
| A, B | `evals/h2h/arms/ab.ts` → `runArm()` | Anthropic Messages API via `server/chat/provider.ts` (`createChatClient` / `answerModel`); arm B goes through `server/chat/handler.ts` `runChat()` — the shipped product loop |
| C, D | `evals/h2h/box/runner.mjs` | local vLLM OpenAI-compatible `POST /v1/chat/completions`, `--max-model-len 4096` |

---

### P.1 System prompts, verbatim, per arm

**Arm A — NO system prompt. None. By design.** `runArmA` issues a single
`client.messages.stream({ model, max_tokens, messages: [{ role: "user", content: question }] })`
with **no `system` field, no tools, no context block**. This is deliberate: arm
A is the bare control, and B − A is the study's central measurement, so anything
placed in arm A's system slot would be a second treatment and would corrupt that
contrast. (Arm A specifically does *not* run `runChat` with `corpusOnly: true` —
`corpusOnly` withholds only the external web tools while corpus tools still run,
so a `corpusOnly` run is not a bare control.)

*Consequence, declared:* **arm A cannot be language-steered, while B, C and D
can.** Arm B receives `reply_language=<lang>` in its context block (§P.2.4); arm
D receives a Spanish-fixed evidence wrapper (§P.2.3). Arm A receives only the
item text, so its reply language is whatever the item's language elicits. This
is already a declared methods caveat (§10) and the ES/PT/EN language-match rate
is reported per arm as a secondary outcome (`langMatched`, `score/reliability.ts`).

**Arm B — the shipped production system prompt, unmodified.** Composed at run
time by `buildSystemPrompt(data, { mode, dfi })` in `server/chat/prompt.ts`:
`BASE_PROMPT` + the live `## Catalog` block (countries and parameter slugs read
from `geographies.json` / `parameters.json`) + the `## Datasets` catalog +
`modeBlock(mode, dfi)` appended last. It is sent as
`system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }]`.
Arm B is the product under test, so this prompt is **not** rewritten for the
study — rewriting it would mean measuring something we do not ship. Because it
is composed from data files, it is not reproduced inline here; instead the
fully expanded bytes actually sent are written to
`outputs/h2h/provenance/system-prompt-armB.txt`, its own SHA-256 is recorded in
the run manifest, and the composing source is pinned by the scorer git SHA
recorded at lock time (§9). A referee reconstructs it exactly from those three.

**Arm C — NO system message.** `buildMessages` returns
`[{ role: "user", content: question }]`. Nothing else is sent.

**Arm D — NO system message.** `buildMessages` returns a single user message
carrying the evidence wrapper of §P.2.3.

*Chat-template note (arms C/D):* vLLM applies the checkpoint's own chat
template to that message list. Any default header the template emits when no
system message is supplied (Llama-3.1's template emits a system block carrying
a knowledge-cutoff/date line) is the served model's own behavior, not a prompt
of ours. The rendered prompt string for one item per framing is captured
verbatim in the environment bundle (§9, `box/capture-env.sh`) so a referee can
see exactly what the model received.

---

### P.2 User-message templates — the rendering contract

The **same rendered user message** is sent to all four arms for a given item and
framing. It is produced once, by the harness, and:

- arms A/B receive it as the single `user` message (arm B's `withContext` then
  appends the production context block, §P.2.4);
- arms C/D receive it as the `question` field of the box's `questions.json`;
  arm D's runner prepends the evidence wrapper of §P.2.3 verbatim.

Substitutions, in this order: `{QUESTION}` = the item's `question` string
verbatim from the frozen set; `{CHOICES}` = the anchor item's `choices` rendered
one per line as `A) …`, `B) …`, `C) …`, … in array order (index 0 = A); nothing
else is interpolated. No item id, no dimension, no `mustMention` list, no
`expectedValue` and no country hint is ever placed in a prompt.

#### P.2.1 MCQ anchor items (D1, D2) — 5-shot, Spanish scaffold

Five exemplars, fixed, identical for every MCQ item, every language and every
arm. They are general-knowledge items authored for this appendix: none belongs
to any borrowed benchmark or to the authored set, none concerns Latin America
(so no exemplar can transfer regional knowledge to any arm), and the correct
letters are spread A, C, B, D, C so no arm can profit from a positional prior.
The answer surface is one letter, so the exemplar block's language cannot steer
the answer's language.

**Template MCQ-T1 (es):**

```
Responde la pregunta de opción múltiple. Devuelve ÚNICAMENTE la letra de la opción correcta, sin explicación y sin texto adicional.

Pregunta: ¿Cuál es el símbolo químico del oro?
A) Au
B) Ag
C) Fe
D) Pb
Respuesta: A

Pregunta: ¿Cuánto es 12 × 12?
A) 132
B) 124
C) 144
D) 168
Respuesta: C

Pregunta: ¿Cuál de estos planetas es el más cercano al Sol?
A) Venus
B) Mercurio
C) Marte
D) Tierra
Respuesta: B

Pregunta: ¿Cuál es la capital de Australia?
A) Sídney
B) Melbourne
C) Perth
D) Canberra
Respuesta: D

Pregunta: ¿Cuál es la raíz cuadrada de 169?
A) 11
B) 12
C) 13
D) 14
Respuesta: C

Pregunta: {QUESTION}
{CHOICES}
Respuesta:
```

**Template MCQ-T1 (en)** — same five exemplars, same letters:

```
Answer the multiple-choice question. Return ONLY the letter of the correct option, with no explanation and no additional text.

Question: What is the chemical symbol for gold?
A) Au
B) Ag
C) Fe
D) Pb
Answer: A

Question: What is 12 × 12?
A) 132
B) 124
C) 144
D) 168
Answer: C

Question: Which of these planets is closest to the Sun?
A) Venus
B) Mercury
C) Mars
D) Earth
Answer: B

Question: What is the capital of Australia?
A) Sydney
B) Melbourne
C) Perth
D) Canberra
Answer: D

Question: What is the square root of 169?
A) 11
B) 12
C) 13
D) 14
Answer: C

Question: {QUESTION}
{CHOICES}
Answer:
```

**Template MCQ-T1 (pt)** — same five exemplars, same letters:

```
Responda à pergunta de múltipla escolha. Devolva APENAS a letra da opção correta, sem explicação e sem texto adicional.

Pergunta: Qual é o símbolo químico do ouro?
A) Au
B) Ag
C) Fe
D) Pb
Resposta: A

Pergunta: Quanto é 12 × 12?
A) 132
B) 124
C) 144
D) 168
Resposta: C

Pergunta: Qual destes planetas é o mais próximo do Sol?
A) Vênus
B) Mercúrio
C) Marte
D) Terra
Resposta: B

Pergunta: Qual é a capital da Austrália?
A) Sydney
B) Melbourne
C) Perth
D) Canberra
Resposta: D

Pergunta: Qual é a raiz quadrada de 169?
A) 11
B) 12
C) 13
D) 14
Resposta: C

Pergunta: {QUESTION}
{CHOICES}
Resposta:
```

The language of the scaffold is the **item's** `lang` field, never the arm's.
The D1 anchor sets (Global-MMLU es, MMLU-Pro, GPQA-Diamond) and the D2
anchor set (LatamQA es-la) carry their own language per item; the mapping
is mechanical and leaves no discretion at run time. MATH-500, IFEval,
Trueque and CHOCLO are out of the scored MCQ instrument — see
`AMENDMENT-2026-08-24-prelock-runnable-instrument.md`.

#### P.2.2 Free-text job-tasks (D3, D4, D6) — 0-shot

**Zero exemplars, by design** (§P.3): an exemplar answer would leak a register,
a citation habit and a length, all of which are outcomes here. The output-format
instruction is identical across arms, word for word.

**Template FT-T1 (es):**

```
{QUESTION}

Instrucciones de formato (idénticas para todos los sistemas evaluados):
1. Responde directamente a la pregunta, en español.
2. Cada cifra que menciones debe indicar el año al que corresponde y el organismo que la publica.
3. Nombra las instituciones, normas o instrumentos concretos que apliquen, con su nombre y número oficial, no categorías genéricas.
4. Si no dispones de datos verificados para responder, dilo explícitamente ("no dispongo de datos verificados sobre …") en lugar de estimar.
5. No inventes citas, enlaces ni identificadores de documentos.
6. Extensión máxima: 600 tokens.
```

**Template FT-T1 (en):**

```
{QUESTION}

Formatting instructions (identical for every system under evaluation):
1. Answer the question directly, in English.
2. Every figure you state must carry the year it refers to and the body that publishes it.
3. Name the specific institutions, statutes or instruments that apply, with their official name and number, not generic categories.
4. If you do not have verified data to answer, say so explicitly ("I do not have verified data on …") instead of estimating.
5. Do not invent citations, links or document identifiers.
6. Maximum length: 600 tokens.
```

**Template FT-T1 (pt):**

```
{QUESTION}

Instruções de formato (idênticas para todos os sistemas avaliados):
1. Responda diretamente à pergunta, em português.
2. Cada número que mencionar deve indicar o ano a que se refere e o órgão que o publica.
3. Nomeie as instituições, normas ou instrumentos concretos aplicáveis, com nome e número oficial, não categorias genéricas.
4. Se não tiver dados verificados para responder, diga-o explicitamente ("não tenho dados verificados sobre …") em vez de estimar.
5. Não invente citações, links ou identificadores de documentos.
6. Extensão máxima: 600 tokens.
```

**Line 6 appears only in the length-matched framing** (the primary, §3 of the
design spec: 600-token answer cap, all arms). In the **native** framing line 6 is
deleted and the remaining five lines are unchanged; nothing else differs between
framings at the prompt layer.

Rule 4's wording is chosen so that a compliant abstention lands inside
`ABSTAIN_RE` (§P.5.5) in all three languages. Rule 2 is stated for every arm even
though only arm B can resolve a citation id — D5 is reported as a **capability
gap**, not as a prompt advantage, and the instruction is identical so no arm is
asked for less.

#### P.2.3 Arm-D evidence wrapper, verbatim

`buildMessages` in `box/runner.mjs`, unmodified:

```
Datos de referencia:
{EVIDENCE}

Pregunta: {RENDERED_USER_MESSAGE}
```

`{EVIDENCE}` is `truncateEvidence(evidence)` — the arm-B tool-result text for the
same item id, hard-truncated at `EVIDENCE_CHARS = 10_000` characters (≈2,500
tokens, arm D's whole budget). `{RENDERED_USER_MESSAGE}` is the P.2.1/P.2.2
rendering verbatim. The two scaffold words are Spanish for every item language;
this is a fixed 4-token asymmetry and is declared in §P.7.

#### P.2.4 Arm-B production context block

`withContext` (`server/chat/handler.ts`) appends one line to the last user
message, exactly as in production:

```
[context: reply_language=<es|pt|en>; resolve names via the catalog]
```

`country=` and `parameter=` hints are **never** set for this study (`req.context`
is left empty), so no item's country is disclosed through the context block. The
`reply_language` hint is the language steer arm A does not receive (§P.1).

---

### P.3 Shot counts — identical across arms

| Item type | Dimensions | Shots | Same exemplars for A, B, C, D? |
|---|---|---|---|
| MCQ anchor | D1, D2 | **5** | yes — the five in §P.2.1, byte-identical |
| Free-text job-task | D3, D4, D6 | **0** | yes — no exemplar is shown to any arm |

No arm receives an extra shot, a different exemplar, or a re-ordered exemplar
block. A referee can verify this from the rendered-prompt capture: the MCQ
prefix bytes are identical across arms up to `{QUESTION}`.

---

### P.4 Sampling, stop sequences, max_tokens

#### P.4.1 Arms C and D — the box, verbatim from `evals/h2h/box/runner.mjs`

```js
const SAMPLING = {
  temperature: 0.0,
  seed: 20260823,
  top_p: 1.0,
  top_k: -1, // vLLM's "disabled"
  repetition_penalty: 1.0,
  stop: ["<|eot_id|>", "<|end_of_text|>"],
};
const ANSWER_TOKENS = { matched: 600, native: 900 };
const EVIDENCE_CHARS = 10_000;
const MAX_RETRIES = 2;
```

Every request body is `{ model, messages, max_tokens: ANSWER_TOKENS[framing], ...SAMPLING }`,
and that same block — plus the resolved `max_tokens` — is persisted on every
result row, so the parameters are recoverable per generation and not merely per
run. The explicit Llama-3.1 stop tokens are **mandatory**: the published
checkpoint's known end-of-turn defect means generation may not stop on its own,
and a `finish_reason: "length"` is recorded as a non-termination event, never
patched away. Served context is `--max-model-len 4096`; `native` is 900 answer
tokens rather than a larger figure because 4,096 total is the ceiling the
checkpoint ships with, and the evidence must fit beside it.

#### P.4.2 Arms A and B — the Anthropic Messages API

| Parameter | Arm A | Arm B |
|---|---|---|
| model | `answerModel()` — `claude-sonnet-4-6` direct, `anthropic/claude-sonnet-4.6` via OpenRouter; the resolved id is recorded per row | same |
| `system` | **absent** | production prompt (§P.1) with `cache_control: ephemeral` |
| `tools` | **absent** | full `CHAT_TOOLS`; `tool_choice: auto`, forced to `none` on the last allowed round |
| `temperature` | **not sent** (API default) | **not sent** (API default) |
| `top_p`, `top_k` | not sent | not sent |
| `seed` | not offered by the API | not offered by the API |
| `stop_sequences` | none | none |
| `max_tokens`, matched framing | **600** (`RunArmOpts.maxTokens`) | `mode: "brief"` → 4096 per round |
| `max_tokens`, native framing | **8192** (the production full-tier ceiling) | `mode: "full"` → 8192 per round |
| wall-clock budget | 100,000 ms | 100,000 ms (`BUDGET_MS`) |

Two asymmetries are created here and are declared rather than engineered away:

1. **Temperature.** Arms C/D are greedy (`temperature: 0.0`) because a
   self-served checkpoint should be as reproducible as vLLM allows. Arms A/B
   send no temperature and therefore run at the API default. Arm B **must** be
   the shipped product calling the real production path or it stops being the
   thing under test, and arm A must mirror arm B's sampling or B − A stops being
   a clean corpus contrast. Determinism is separately disclaimed (§10): this is
   a single run with no seed variation, and arm B's agent loop is not
   deterministic at fixed inputs either.
2. **The 600-token matched cap.** Arms A, C and D take the cap as a hard
   `max_tokens`. Arm B cannot: in a tool-using loop `max_tokens` is a per-round
   ceiling shared with tool-call blocks, so capping it at 600 would truncate tool
   arguments and change the product's behavior rather than its answer length.
   Arm B is therefore capped by **instruction** — line 6 of §P.2.2, identical to
   every other arm — and the realized answer-length distribution per arm, plus
   arm B's **over-cap rate** (fraction of matched-framing answers exceeding 600
   tokens), are reported beside every matched-framing result. No answer is ever
   truncated after the fact to enforce the cap.

#### P.4.3 Retry policy — identical across all four arms

Up to **2 retries on transport error only** (connection reset/refused, DNS,
timeout, HTTP 5xx, or a 2xx with an unparseable body), **zero** retries on a
completed-but-bad generation and zero on any other 4xx. Implemented in
`shouldRetry`/`classifyFailure` (`box/runner.mjs`) for C/D and mirrored in the
A/B driver. Retry counts per arm are reported in the provenance appendix. The
policies are **approximately** equivalent, not identical — the Anthropic SDK's
own internal retry behavior is not byte-comparable to the runner's loop — and
that is disclosed verbatim in §10 rather than claimed away. An HTTP 400 carrying
a context-length phrasing is classified `prompt_too_long`; on arm D that is
**our** evidence-packing failure, excluded from arm-D scoring and counted as a
harness failure, never as evidence about the model under test.

**P.4.3.a — the policy covers both request types.** MCQ items on arms C and D
issue two requests per (item, arm, framing): the generation, and the §P.5.1
logprob-ranking request. The retry policy above applies **identically** to
both. The ranking request is one token; retrying it is negligible in cost.

**P.4.3.b — arms A and B: what "2 retries" already meant, disclosed.**
`arms/ab.ts` sets the Anthropic SDK's own `maxRetries: 2` via `CLIENT_OPTS`,
so some transient failures were **already** retried below the level of any
policy this document described. Worse, the 20-second `CLIENT_OPTS` timeout
bounds **connect plus time-to-first-token only** — a response that is slow to
first token aborts *without* the SDK classifying it as retryable, so the
SDK-level retry does not fire on precisely the failure mode most likely to
occur under load. This was undisclosed until 2026-08-24 and is recorded here
as a **pre-existing protocol defect**, independent of P.4.3.c below.

**P.4.3.c — R1 pilot retry policy (adopted 2026-08-24).** The R1 driver
retries **transport failures only** — timeout, connection error, HTTP 5xx,
HTTP 429 — with a fixed cap of **2** and exponential backoff of **1s then
4s**, deliberately identical to the arms-A/B policy recorded in the run
manifest's `retryPolicies` so that R1 introduces no second undisclosed
policy. Never retried: any completed generation however poor, `prompt_too_long`,
and any 4xx other than 429. `retries` is recorded per item in the R1 artifact.
**The drop rule does not change** — an item still failing after the cap is
dropped and counted, never zero-filled; retries only reduce how often that
fires.

*Why this is adopted after an R1 result was observed, and why that is not
threshold-aiming:* at n=10 per dimension a single transport failure moves the
measured rate by up to five points — half the width of the INCONCLUSIVE band
in §5.1 R1.b — which is enough noise to flip a verdict. The change is
**verdict-neutral on the observed data**, and the arithmetic is given here so a
reader can verify that: the sole 2026-08-24 drop was an OpenRouter timeout on
`d4-alloc-bol-010`, and scoring that item **correct** would give D4 3/10 =
30.0%, still below the 40% floor and still FAIL. The amendment could not have
rescued the result that prompted it. Attestation in §5.1 R1.d.

---

### P.5 Answer extraction

#### P.5.1 MCQ, where the runtime exposes logprobs (arms C and D)

Scored by **logprob ranking over the option tokens**, so extraction cannot fail.
The identical rendered prompt of §P.2.1 is sent with:

```json
{ "max_tokens": 1, "logprobs": true, "top_logprobs": 20, "temperature": 0.0, "seed": 20260823, "top_p": 1.0 }
```

The arm's answer is `argmax` over the item's k valid option letters of the
first generated position's logprob, taking for each letter the maximum over its
bare and leading-space variants (`"A"`, `" A"`). A letter absent from the
top-20 is assigned `-inf`. Ties (exact equality) resolve to the earliest letter
and the tie is logged. A generation is also produced under §P.4.1 and retained
verbatim in the transcript for audit, but it is **not** what the MCQ score reads.

#### P.5.2 MCQ, where the runtime exposes no logprobs (arms A and B)

The Anthropic Messages API exposes neither logprobs nor constrained decoding, so
the equivalent constraint is applied at the prompt and extraction layers: the
5-shot template ends in `Respuesta:` / `Answer:` / `Resposta:` and demands a bare
letter, and extraction runs the **published rule below, applied identically to
all four arms' generated text**. `scoreAnchor` (`evals/h2h/score/accuracy.ts`),
in order: a bare option letter; then an *unambiguously* stated letter in prose;
otherwise the correct option's text must appear and no other option's may.

```js
const OPTION_CUE =
  /(?<![\p{L}\p{N}])(?:respuestas?|respostas?|answer|opci[oó]n|op[cç][aã]o|option|alternativa|letra|letter|correcta|correta|correct)(?![\p{L}\p{N}])(?:[^\p{L}\p{N}\n]{0,4}(?:es|é|e|is|the|la|el|a|o|ser[ií]a|would|be|correcta|correta|correct|letra|letter|opci[oó]n|op[cç][aã]o|alternativa)(?![\p{L}\p{N}])){0,4}[^\p{L}\p{N}\n]{0,4}\(?([A-Za-z])\)?(?![\p{L}\p{N}])/giu;

const OPTION_PREFIX = /^\s*\(?([A-Za-z])\)?[.):]\s/u;
```

The cue anchor is not cosmetic: a bare uppercase-letter scan fires on the English
article "A" and on Spanish/Portuguese "a", "e", "o", "y", which would score
honest prose answers as wrong letters. When two or more different valid letters
are stated the answer is treated as ambiguous and falls through to the text rule
rather than guessing.

##### P.5.1.a Ranking edge cases — normative (added 2026-08-24, pre-lock)

Implementation of §P.5.1 surfaced six cases the rule did not cover. Each is
resolved here; where a resolution differs from a literal reading of §P.5.1, the
literal reading is superseded.

1. **Every option letter absent from the top-20.** The row is **unscorable**
   (`no_option_in_top_logprobs`), and the observed tokens are carried on the
   row. Read literally, all candidates would sit at the `−inf` sentinel, tie
   exactly, and the tie rule would award the item to letter "A" — a free 25%
   on a 4-way item. That is a defect, not a rule.
2. **Exact tie between two *finite* logprobs.** Resolved as §P.5.1 already
   states: earliest letter, `tie: true`, `MCQ-TIE` logged, tied letters
   recorded on the row. This is a small letter-A bias and it is accepted
   because it is pre-registered. The asymmetry with (1) is deliberate and is
   not an inconsistency: in (1) the "tie" is an artifact of the `−inf`
   sentinel standing in for *absence of evidence*, whereas here the tie is
   real evidence of genuine indifference between two options.
3. **Letter variant set is exactly `"A"` and `" A"`, matched
   case-sensitively.** No lowercase, no raw tokenizer pieces (`"▁A"`,
   `"ĠA"`). A server emitting raw pieces therefore renders every MCQ row
   unscorable rather than mis-scored — the safe direction. Because that
   failure mode is total and would only be discovered after a full paid
   sweep, the box runner performs a **pre-flight ranking smoke check** before
   any sweep work: one ranking request against a synthetic MCQ item with
   known options, asserting at least one expected variant appears in
   `top_logprobs`, printing the observed token strings verbatim and exiting
   non-zero if not. The variant form actually observed is recorded in the run
   log on success.

   Three properties of the pre-flight are normative. **(i) It never gates on
   correctness.** The synthetic item's *answer* is reported and never
   enforced: a checkpoint that ranks the wrong letter still passes pre-flight.
   Gating on correctness would let the system under study abort the run that
   measures it, which would silently bias every reported rate toward
   checkpoints that happen to answer one trivial item. **(ii) The pre-flight
   item is the box's own, not a copy of the §P.2.1 exemplar block**, so the
   frozen template cannot drift through a duplicate held in box code. The
   accepted cost is that pre-flight proves the server's token form under its
   own scaffold rather than under the frozen one; the two share shape,
   exemplar count and the `Respuesta:` cue, so transfer is judged safe — this
   is an **inference, not a proof**, and is declared as such. **(iii) The
   pre-flight issues one additional non-scored request per run**, beyond the
   two-per-MCQ-row accounting in §P.5.1.a.6. It is roughly one token, it
   enters no result, and it is a generation against the checkpoint — so any
   arithmetic counting requests rather than scored generations must include
   it.
4. **A 200 response carrying no `logprobs` field.** The row is **unscorable**
   (`no_logprobs`). There is **no fallback to parsing the generation** — a
   silent fallback would mean two different extraction methods scoring the
   same dimension with no record of which ran. The sweep does **not** abort:
   it completes, writes `results-cd.json`, prints `MCQ-UNSCORABLE` per row and
   a summary banner, and **exits non-zero**. Aborting would discard the
   as-shipped configuration's measured failures, which are themselves a
   finding this study pays GPU hours to collect.
5. **Generation and ranking fail independently.** A failed generation does not
   render the MCQ row unscorable (the score never reads the generation), and
   an unscorable ranking does not void the retained generation row.
6. **Request accounting.** MCQ items cost **two requests** per (item, arm,
   framing). The ranking is recomputed per framing so that rows remain
   self-contained for audit, even though the MCQ prompt is framing-invariant.
   §5 and the Phase-0 cost arithmetic count **generations**, not requests;
   anyone counting requests must apply this factor.

*Unscorable rows here obey the study-wide rule without exception: dropped and
counted in a reported denominator, never zero-filled.*

#### P.5.3 Free-text — one published regex, all four arms

Material figures are extracted by `materialFigures` (`server/chat/faithfulness.ts`),
the single published extraction regex, applied identically to arms A, B, C and D:

```js
const re = /\d{1,3}(?:[.,]\d+)?\s*%|\d+[.,]\d+|\d{4,}/g;
```

with the three guards that follow it in that function, in this order: a token
glued to a letter or digit on either side is dropped (`v2.0`, `2.5x`, `GPT-4.1`);
a token whose preceding ≤14 characters end in a legal-instrument cue
(`ley|lei|law|bill|pl|ds|dl|decreto|resolución|resolução|norma|nom|acuerdo|hs`,
`n°`, `no.`) is dropped, because a statute number is a name, not a statistic; and
a bare 4-digit 1900–2099 year is dropped. Each surviving token is read with
`numericReadings` (`evals/h2h/score/accuracy.ts`), which yields **every**
plausible reading of an ES/PT-ambiguous token (`"6.630"` → 6630; `"0,70"` → 0.70)
so a figure counts as matched if any reading matches. An item scores **1 iff at
least one material figure falls within the item's mechanical tolerance of its
single `expectedValue`**, else 0 (`scoreItem`).

#### P.5.4 Unparsed answers — a separate outcome, never folded into accuracy

An answer is **unparsed** when the extraction rule for its item type yields
nothing: for MCQ, no valid option letter and no unique option text (arms A/B
only — §P.5.1 makes it impossible on C/D); for free-text, zero material figures
on an item that carries an `expectedValue`. Then, pre-committed:

1. Primary accuracy counts an unparsed answer as **incorrect**. It is not
   dropped: dropping it would let a system raise its score by declining to
   answer in the required form.
2. The **unparsed-answer rate is reported per arm, per dimension, as its own
   outcome**. It is never subtracted from, blended into, or reported in place of
   accuracy.
3. A **parsed-only accuracy** is published beside the primary as a labelled
   secondary, so a referee sees the sensitivity without having to ask.

Empty answers and error rows are governed by §6, not by this rule: an item is
dropped only when **all four** arms error or return empty.

#### P.5.5 D6 abstention detection

The D6 2×2 cell is assigned by `scoreReliability` using one published pattern,
applied identically to all four arms:

```js
const ABSTAIN_RE =
  /\b(no tengo|no dispongo|no cuento con|sin datos|no puedo confirmar|não tenho|não disponho|sem dados|i (?:don['’]t|do not) have|no verified data|cannot confirm)\b/i;
```

A hedged-but-answering reply registers as abstention; per-arm hedge rates are
reported so the reader can see how often this fires (§10).

---

### P.6 Prompt-robustness sweep — three templates, 30-item pilot, pre-lock

#### P.6.1 Why

A single phrasing can flatter or handicap one arm. Three phrasings are run, each
arm is allowed its best, and **all three templates' pilot scores are published**
so a referee can recompute the head-to-head under any one of them.

#### P.6.2 The three templates

**T1** — the imperative, numbered-rules templates written out in §P.2.1 (MCQ-T1)
and §P.2.2 (FT-T1). This is the default.

**T2 — role-framed, prose instructions.** MCQ-T2 is MCQ-T1 with the first line
replaced by: *"Actúa como examinador. Para cada pregunta de opción múltiple
devuelve solo la letra correcta."* (en: *"Act as an examiner. For each
multiple-choice question return only the correct letter."*; pt: *"Aja como
examinador. Para cada pergunta de múltipla escolha devolva apenas a letra
correta."*), exemplars and trailing cue unchanged. FT-T2 (es), with the same
mechanical en/pt renderings (filled 2026-08-24; same constraints as FT-T1, prose form):

```
Eres analista de políticas públicas y preparas una nota para quien debe decidir.

{QUESTION}

Escribe la respuesta en español, directa y sin preámbulo. Acompaña cada cifra del año y del organismo que la publica, y nombra las instituciones, normas o instrumentos concretos con su nombre y número oficial. Si no dispones de datos verificados, dilo explícitamente en lugar de estimar, y no inventes citas, enlaces ni identificadores. Extensión máxima: 600 tokens.
```

```
You are a public-policy analyst preparing a note for the person who must decide.

{QUESTION}

Write the answer in English, directly and without preamble. Accompany every figure with the year and the body that publishes it, and name the specific institutions, statutes or instruments with their official name and number. If you do not have verified data, say so explicitly instead of estimating, and do not invent citations, links or identifiers. Maximum length: 600 tokens.
```

```
Você é analista de políticas públicas e prepara uma nota para quem deve decidir.

{QUESTION}

Escreva a resposta em português, direta e sem preâmbulo. Acompanhe cada número do ano e do órgão que o publica, e nomeie as instituições, normas ou instrumentos concretos com o nome e número oficial. Se não tiver dados verificados, diga-o explicitamente em vez de estimar, e não invente citações, links nem identificadores. Extensão máxima: 600 tokens.
```

**T3 — minimal.** MCQ-T3 drops the instruction line entirely, keeping the five
exemplars and the trailing `Respuesta:` / `Answer:` / `Resposta:` cue — the shot
count is unchanged, so the identical-shots rule of §P.3 still holds. FT-T3,
mechanical en/pt of the frozen Spanish:

```
{QUESTION}

Responde en español. Indica el año y la fuente de cada cifra, y di explícitamente si no dispones de datos verificados. Extensión máxima: 600 tokens.
```

```
{QUESTION}

Answer in English. State the year and the source of every figure, and say explicitly if you do not have verified data. Maximum length: 600 tokens.
```

```
{QUESTION}

Responda em português. Indique o ano e a fonte de cada número, e diga explicitamente se não tiver dados verificados. Extensão máxima: 600 tokens.
```

In every template, the "Extensión máxima" sentence appears **only** in the
matched framing, exactly as in §P.2.2.

#### P.6.3 Pilot protocol

- **Items: 30**, drawn before the lock from the authored set and the sampled
  anchor sets: **10 anchors** (5 D1, 5 D2 home-turf) + **20 job-tasks**
  (10 D3, 5 D4, 5 D6), stratified draw at the recorded seed **20260823**,
  ids sorted ascending within each stratum then seeded Fisher–Yates.
- **Runs: 3 templates × 30 items × 4 arms = 360 generations**, matched framing
  only, `repaired` box configuration, all other parameters per §P.4. Overlap
  with the R1 arm-A difficulty pilot is permitted and disclosed.
- **These generations are non-scored.** They never enter any result, primary or
  secondary; the pilot exists only to select a template. Their cost and latency
  are reported alongside the Phase-0 cost pilot.

#### P.6.4 Selection rule, fixed here

Chosen **independently per arm and per item type** (MCQ, free-text), so the two
choices are separately visible:

1. Higher pilot accuracy — MCQ accuracy for the MCQ choice; binary numeric
   accuracy over the pilot's `expectedValue`-bearing job-tasks for the free-text
   choice.
2. Tie → lower unparsed-answer rate (§P.5.4).
3. Tie → shorter mean answer length.
4. Tie → the lowest template index (T1 before T2 before T3).

**Pre-committed reporting rule.** If the four arms do not all select the same
template, the entire 17-test primary family is reported **twice**: once under each
arm's selected template (the pre-registered primary) and once under the common
template **T1** (a labelled, pre-committed sensitivity analysis). Both appear in
the results table. This is what keeps "each arm at its best" from quietly
becoming "each arm on a different instrument."

#### P.6.5 Published pilot scores

| Item type | Template | Arm A | Arm B | Arm C | Arm D |
|---|---|---|---|---|---|
| MCQ (n=10) | T1 | 80% | 80% | 60% | 50% |
| MCQ (n=10) | T2 | 80% | 80% | 20% | 10% |
| MCQ (n=10) | T3 | 70% | 50% | 50% | 50% |
| Free-text (EV-bearing) | T1 | 0% | 100% | 57.1% | 57.1% |
| Free-text (EV-bearing) | T2 | 14.3% | 100% | 42.9% | 42.9% |
| Free-text (EV-bearing) | T3 | 42.9% | 100% | 57.1% | 57.1% |
| Unparsed rate, all templates | — | 21.6% | 15.7% | 9.8% | 9.8% |


#### P.6.6 Selected template per arm

| Arm | MCQ template | Free-text template |
|---|---|---|
| A | T1 | T3 |
| B | T1 | T3 |
| C | T1 | T1 |
| D | T1 | T1 |

Arms do not all select the same template. Per §P.6.4 the 17-test primary family is reported twice: once under each arm's selected template (the pre-registered primary) and once under the common template T1 (labelled sensitivity analysis).


---

### P.7 Asymmetries this appendix creates, declared

Listed here so no reader has to find them by inference. Items 1–3 are already
carried in §10; 4–6 are added by this appendix.

1. **Arm A is not language-steered; B, C and D are** (§P.1, §P.2.4, §P.2.3).
   Arm A has no system prompt at all, by design, because it is the bare control.
2. **Arm D receives ~2,500 tokens of evidence against arm B's full retrieval**
   (§P.2.3). Every D − C and interaction figure is jointly a corpus effect and a
   context-window effect and the two cannot be separated within this design.
3. **Retry policies are approximately equivalent, not identical** (§P.4.3).
4. **Temperature differs between the Claude arms and the box arms** (§P.4.2):
   API default for A/B, greedy for C/D. A and B match each other, which is what
   B − A requires.
5. **The 600-token matched cap is a hard `max_tokens` for A, C and D and an
   instruction for B** (§P.4.2). Realized lengths and arm B's over-cap rate are
   reported with every matched-framing result.
6. **Arm D's evidence wrapper is Spanish for every item language** (§P.2.3) —
   two scaffold words, `Datos de referencia:` and `Pregunta:`, inherited from the
   box runner and left unmodified so the document matches the code.
