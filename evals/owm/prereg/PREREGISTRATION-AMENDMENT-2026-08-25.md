# Amendment — h2h-aligned analysis plan (2026-08-25)

**Amends:** `PREREGISTRATION.md` §8 (analysis plan) and §4 (composite framing)  
**Status:** pre-generation amendment — analysis code only; no change to model slate, battery, or composite weights.

## Change

Align OWM primary readouts with the Futuros × Latam-GPT head-to-head (`evals/h2h/`) §3/§4 analysis plan:

| OWM arm | h2h analogue | Primary metrics mirrored |
|---|---|---|
| **bare** | arm A | bare EV accuracy (control) |
| **corpus** | arm B | corpus EV accuracy (product) |

Cross-model selection uses the **same columns h2h reports for B vs C**:

1. **D3/D4 numeric accuracy** on the publisher-verified EV slice (binary per item).
2. **Corpus lift** (corpus − bare) = h2h **B−A**, with exact paired McNemar, bootstrap risk difference, and discordance reporting (`b₀₁`, `b₁₀`).
3. **Provenance (D5 analogue):** citation resolution (`traceable/claims`) and `confirmValues` match rate on the corpus arm only.
4. **Hallucination (secondary):** unmatched material figures per 100 emitted, with material-figure counts reported alongside.

## EV slice (unchanged rule, now enforced in code)

- Items with exactly one `expectedValue`.
- Exclude `groundTruthClass` ∈ {`staff-estimate`, `contested`} from the EV primary (h2h §3).
- Unscorable rows (`correct: null`, errors) are **dropped**, never zero-filled (h2h §4, §6).

## Inferential family (adapted for selection)

The h2h study applies Holm–Bonferroni across **17** cross-arm contrasts. OWM is a **five-model selection study**, not a four-arm superiority trial. The adapted family:

- **5 pooled corpus-lift tests** (one per model: corpus vs bare on the EV slice, D3+D4 pooled).
- Holm–Bonferroni at α = 0.05 across these 5 tests.
- **Cross-model corpus accuracy ranking** is reported as the primary descriptive readout (h2h B-vs-C point estimate analogue); pairwise model-versus-model McNemar contrasts are **exploratory, not corrected**.

## Composite score

The weighted composite in `evals/owm/score/composite.ts` remains the **selection summary** (secondary for inferential claims). The h2h-aligned table in `evals/owm/REPORT.md` is the **primary** stakeholder readout.

## Judges

Not added. OWM continues the h2h deterministic path only (~60% mechanical scoring). Judge-scored rubric v2 remains h2h-only.

## Implementation

- `evals/owm/report.ts` — decomposition, paired stats, provenance, hallucination.
- `evals/owm/analyze.ts` — loads cache, writes `analysis.json` + `REPORT.md`.

**Unchanged:** model slate, battery size, composite weights, OpenRouter-only execution (amendment 2026-08-24).
