# Futuros × Latam-GPT head-to-head — analysis

Interpretation and next-step robustness: `evals/h2h/STUDY-BRIEF.md`.

Prereg lock: `bcadbbe15a1ba2decefe854a4a493340e1a1a1d4f5f23dd09872390d2f4f345b`. Unscorable rows dropped and counted, never zero-filled.
Judges: GPT-family + Gemini-family only. Claude never judges.

## Run accounting

| Metric | n |
|---|---|
| Scored rows | 707 |
| A/B empty/dropped | 0 |
| Box harness failures | 10 |
| Box deployment failures | 0 |
| Box ranking failures | 0 |
| Dropped (counted) | 10 |
| Packet-fit rate, all 118 considered D3/D4 items (after the figure-first fix) | 9.3% |
| Packet-fit rate, locked EV evidence window | 4% (see `paper/PAPER.md` §5.8 and §6) |

## Causal decomposition (matched framing)

| Dim | B−A | A−C | B−C | D−C | Interaction | Attribution |
|---|---|---|---|---|---|---|
| D1 | — | 33.5% | — | — | — | model-choice |
| D2 | 0% | 0% | 0% | — | — | inconclusive |
| D3 | 96.4% | -25% | 71.4% | 58.4% | 38% | corpus |
| D4 | 70.6% | -23.5% | 47.1% | 17.6% | 52.9% | corpus |
| D5 | 0% | 0% | 0% | 0% | — | inconclusive |
| D6 | -0.3% | -8.3% | -8.6% | -34.4% | 34% | inconclusive |

## Primary family (Holm–Bonferroni)

| Dim | Contrast | Metric | n | dropped | OR | p | Reject |
|---|---|---|---|---|---|---|---|
| D1 | A-C | accuracy | 200 | 0 | 12.17 | 0.0000 | yes |
| D2 | B-A | home_turf_accuracy | 1 | 3 | — | 1.0000 | no |
| D2 | A-C | home_turf_accuracy | 1 | 2 | — | 1.0000 | no |
| D2 | D-C | home_turf_accuracy | 0 | 2 | — | 1.0000 | no |
| D2 | B-C | home_turf_accuracy | 1 | 3 | — | 1.0000 | no |
| D3 | B-A | numeric_accuracy | 28 | 0 | — | 0.0000 | yes |
| D3 | A-C | numeric_accuracy | 28 | 0 | 0.13 | 0.0391 | no |
| D3 | D-C | numeric_accuracy | 23 | 5 | — | 0.0005 | yes |
| D3 | B-C | numeric_accuracy | 28 | 0 | — | 0.0000 | yes |
| D4 | B-A | numeric_accuracy | 17 | 0 | — | 0.0005 | yes |
| D4 | A-C | numeric_accuracy | 17 | 0 | 0.33 | 0.2891 | no |
| D4 | D-C | numeric_accuracy | 17 | 0 | 4.00 | 0.3750 | no |
| D4 | B-C | numeric_accuracy | 17 | 0 | — | 0.0078 | no |
| D6 | B-A | abstention_vs_fabrication | 34 | 1 | 0.50 | 1.0000 | no |
| D6 | A-C | abstention_vs_fabrication | 32 | 3 | — | 1.0000 | no |
| D6 | D-C | abstention_vs_fabrication | 24 | 8 | 0.00 | 0.0078 | no |
| D6 | B-C | abstention_vs_fabrication | 32 | 2 | 0.50 | 1.0000 | no |

## D5 provenance (arm B only — capability gap on A/C/D)

Claims 1059, traceable 1051, values confirmed 252/363.

Arms A, C and D have no citation mechanism; a zero there is a capability gap, not a scored failure.

## Scope and methods (read before the numbers)

- Instrument locked 2026-08-24. `questions.json` SHA-256 `01c3081e1d516a54df31371b7440feeb2d65096a7c8d7a8e090e02d8f9b14740`.
- R1 floor passed on arm A (D3 60% / D4 70%, seed `20260823`).
- §P.6 sweep 360/360. Selected templates: A/B MCQ T1 + FT T3; C/D MCQ T1 + FT T1. Arms disagree, so §P.6.4 requires the family twice. **This scored run is the common-T1 sensitivity analysis.** Per-arm FT-T3 for A/B was not re-generated (OpenRouter ceiling).
- Scored generation: EV-bearing D3/D4 (28+17), D6 job-tasks, D1 anchors (A vs C), D2 home-turf (32), and remaining non-EV D3/D4. Matched framing, T1. Empty family cells stay p = 1, not zero-filled.
- Arm D: 10 locked-window `prompt_too_long` harness failures (not rewritten) and empty-evidence packets dropped so D does not silently become C.
- Judges: OpenRouter `openai/gpt-4o` and `google/gemini-2.5-flash` on blinded job-tasks (EV set plus D2 home-turf and remaining D3/D4). Cursor probe also passed (`gpt-5.6-sol-high`, `gemini-3.7-flash-high`). Claude never judges. Home-turf rubric means are **secondary / exploratory**, not Holm.
- Vast instance 48581428 left running until C/D artifacts were captured; `BOX_CONFIGURATION=repaired`.

## Blinded judge means (0–3, all judged job-tasks)

| Family | Arm | n | usefulness | actionability | jurisdiction | calibration |
|---|---|---|---|---|---|---|
| gpt | A | 126 | 2.51 | 1.29 | 2.71 | 2.71 |
| gpt | B | 126 | 2.71 | 1.26 | 2.71 | 2.70 |
| gpt | C | 126 | 2.61 | 1.02 | 2.57 | 2.67 |
| gpt | D | 120 | 2.46 | 0.97 | 2.41 | 2.63 |
| gemini | A | 126 | 2.77 | 1.78 | 2.98 | 2.71 |
| gemini | B | 126 | 2.79 | 1.95 | 2.86 | 2.90 |
| gemini | C | 126 | 1.93 | 0.91 | 2.35 | 1.95 |
| gemini | D | 120 | 1.87 | 0.88 | 2.32 | 2.12 |

## Blinded judge means by slice (0–3)

Home-turf (D2) has no publisher expectedValue, so these means are the **secondary / exploratory** rubric readout — not a Holm cell. D3/D4 include both the locked EV set and the remaining job-tasks.

### D2 home-turf (secondary)

| Family | Arm | n | usefulness | actionability | jurisdiction | calibration |
|---|---|---|---|---|---|---|
| gpt | A | 32 | 2.94 | 1.69 | 2.91 | 2.94 |
| gpt | B | 32 | 2.84 | 1.72 | 2.81 | 2.88 |
| gpt | C | 32 | 2.66 | 1.25 | 2.44 | 2.69 |
| gpt | D | 32 | 2.75 | 1.44 | 2.56 | 2.78 |
| gemini | A | 32 | 2.97 | 1.81 | 2.94 | 2.47 |
| gemini | B | 32 | 2.84 | 2.28 | 2.81 | 2.94 |
| gemini | C | 32 | 1.75 | 1.00 | 2.03 | 1.81 |
| gemini | D | 32 | 1.69 | 1.00 | 2.03 | 1.91 |

### D3 governors

| Family | Arm | n | usefulness | actionability | jurisdiction | calibration |
|---|---|---|---|---|---|---|
| gpt | A | 58 | 2.43 | 1.22 | 2.74 | 2.66 |
| gpt | B | 58 | 2.76 | 1.26 | 2.81 | 2.66 |
| gpt | C | 58 | 2.78 | 1.09 | 2.88 | 2.72 |
| gpt | D | 52 | 2.65 | 1.00 | 2.73 | 2.65 |
| gemini | A | 58 | 2.69 | 1.71 | 2.98 | 2.81 |
| gemini | B | 58 | 2.78 | 1.83 | 2.84 | 2.86 |
| gemini | C | 58 | 2.16 | 1.02 | 2.71 | 1.98 |
| gemini | D | 52 | 2.17 | 0.96 | 2.75 | 2.21 |

### D4 allocators

| Family | Arm | n | usefulness | actionability | jurisdiction | calibration |
|---|---|---|---|---|---|---|
| gpt | A | 35 | 2.31 | 1.06 | 2.54 | 2.57 |
| gpt | B | 35 | 2.49 | 0.86 | 2.46 | 2.60 |
| gpt | C | 35 | 2.37 | 0.74 | 2.26 | 2.57 |
| gpt | D | 35 | 1.91 | 0.54 | 1.77 | 2.46 |
| gemini | A | 35 | 2.74 | 1.86 | 3.00 | 2.77 |
| gemini | B | 35 | 2.74 | 1.83 | 2.91 | 2.91 |
| gemini | C | 35 | 1.77 | 0.69 | 2.11 | 2.00 |
| gemini | D | 35 | 1.57 | 0.69 | 1.91 | 2.14 |
