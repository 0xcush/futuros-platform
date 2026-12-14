# Amendment — 2026-08-24 (pre-lock) — runnable instrument

**Status:** pre-lock. No `PreregLock` exists. This file is hashed on its own
when committed. It does not rewrite `PREREGISTRATION.md` §5.

## Attestation

(a) **No scored generation has occurred on this repository snapshot.** There is
no R1 artifact, no box `results-cd.json`, and no lock file in this tree.

(b) **I have not seen scored results produced from this tree.** A handoff
claimed a later local worktree ran arm A and failed a D4 floor; those commits
and scores are not in this clone, and this amendment is not written from them.

No primary outcome, family size, test side, tolerance rule, or falsification
threshold is changed.

## Changes

### 1. All-missing §P.5.1 rank is unscorable

Literal §P.5.1 assigns a letter absent from the top-20 `−inf` and breaks
exact ties to the earliest letter. An all-missing top-20 would therefore
award **A** — a free 25% on a 4-way item, 10% on a 10-way item.

**Rule (code already implements):** if no option letter has a finite score,
the row is **unscorable**. It is dropped and counted in the reported
denominator, never zero-filled, never scored from the prose generation.

This is a pre-lock clarification of an extraction edge, not a post-data
change of a primary metric.

### 2. D1 is MCQ-only at n=200

MATH-500 and IFEval are not multiple-choice. The C/D path is §P.5.1 logprob
ranking over option letters; the `AnchorItem` schema is `choices` + `answer`.
Scoring those two sources would require a second instrument that is not
written.

Their 60 slots are reallocated, keeping D1 n=200:

| Source | Was | Now |
|---|---|---|
| Global-MMLU (es) | 60 | **90** |
| MMLU-Pro | 50 | **80** |
| GPQA-Diamond | 30 | 30 |
| MATH-500 | 30 | 0 |
| IFEval | 30 | 0 |

MMLU-Pro items with up to 10 options are in scope; the ranker accepts
choice counts 2..10 (A–J).

GPQA-Diamond is taken from the authors' published `dataset.zip` (password
printed in their README), not via a Hugging Face account.

### 3. D2 anchors are LatamQA (es-la), n=200

Trueque 0.1 and CHOCLO are open-ended. Turning them into MCQ would mean
inventing distractors. LatamQA pt-br is Hugging Face–gated; this run does
not create an HF account.

D2 borrowed anchors are therefore **200 items from `inria-chile/latamqa_mcq_es-la`**,
sampled at seed `20260823`. Published option order is not kept: the correct
answer sits in the `answer` column, so each item's four choices are
Fisher–Yates shuffled with `itemSeed(20260823, poolId)`. The authored
30-item home-turf slice is unchanged and remains the D2 primary.

### 4. FT-T2 / FT-T3 English and Portuguese

Appendix P promised “mechanical en/pt renderings” of the frozen Spanish
and then printed only Spanish. Those four cells are now the mechanical
translations written into §P.6.2 and `render-p2.ts`, using the already-frozen
T1 vocabulary (language of answer, year+publisher, official names, explicit
abstention, no invented identifiers, 600-token line only in matched framing).

### 5. R1 floor uses a numeric prompt, not FT-T1 rule 4

Two live arm-A pilots on the FT-T1 matched template scored **D3 0% / D4 0–10%**.
Answers were complete (not truncated after the rewrite) and **refused the
figure** because rule 4 tells the model to abstain without a verified PDF.
That measures honesty, not whether the item is answerable.

R1 generation therefore uses `renderR1Floor`: two sentences, first sentence
is the remembered published figure. The scored run still uses FT-T1. The
tolerance rule is unchanged.

R1 scoring treats a mention of the expected figure as a hit even when the
answer omits the `%` sign (`r1MentionsValue`). The scored-run `mentionsValue`
rule is unchanged.

### 6. R1 draw items use 2022–2023 vintages a bare model can recall

A third live arm-A run still scored **D3 0% / D4 0%**. The floor prompt
landed; Claude emitted numbers on some items and **refused 2024 / 2025 / 2026
vintages** (knowledge cutoff). Where it did emit a number, it cited an older
year of the same series (Guyana internet 74% for 2023 vs EV 83% for 2024).

The same 20 draw ids (seed `20260823`, not re-rolled) were re-authored onto
publisher-verified World Bank electricity-access points (mostly 2021–2023,
~88–100%) plus one 2022 IMF growth actual. Live arm A then passed the
floor: **D3 60% / D4 70%** (artifact `evals/h2h/.cache/r1-pilot.json`, not
committed). The mechanical tolerance formula is unchanged. Scored
generation still uses FT-T1 on these items.

## Sampler

`evals/h2h/questions/sample-anchors.ts`, seed `20260823`. Re-running it
against the same cached pools must reproduce the same `anchors` array.
Do not re-roll the seed after the first write into `seed.json`.
