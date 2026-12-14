# Futuros × Latam-GPT — study brief

_24 August 2026. Companion to `evals/h2h/REPORT.md` (mechanical tables) and
`evals/h2h/prereg/lock.json` (freeze record). Draft PR #677; not merged to
`main`._

This note does three things: it recounts what was actually run, it says what
those numbers mean (and what they do not), and it proposes the next hardening
steps at a high level. It does not replace the pre-registration.

---

## 1. What we set out to do

The study is a **2×2 ablation**, not a single leaderboard.

| | Bare (no evidence) | + Futuros retrieval |
|---|---|---|
| **Claude Sonnet 4.6** | **A** — control | **B** — the shipped product |
| **Latam-GPT 70B** | **C** — their product | **D** — their model + a truncated evidence packet |

The question is not “who is smarter.” It is **why** a gap appears:

- If **B − A ≈ 0** and **A − C** is large, the lead is **model choice**.
- If **B − A** is large, the lead is **the corpus** — the thing Futuros
  actually owns.
- **(B − A) − (D − C)** is the portability secondary: does the same evidence
  help our model more than it helps theirs?

Six dimensions were pre-registered. The ones that can change a reader’s mind
are **D3 (governors)** and **D4 (allocators)**. D1 (general intelligence) is
the concession we were prepared to make. D2 (home-turf LATAM culture) is the
open, two-sided test. D5 (citations) is a capability gap by construction. D6
is honesty / abstention, not another fact quiz.

---

## 2. What was actually run

This was a locked beta run, not a kitchen-sink of 560 × 4 generations. The
instrument was frozen, then spend was allocated to the cells that can support
or kill the thesis.

| Gate | Outcome |
|---|---|
| R1 difficulty floor (arm A, 20 items, seed `20260823`) | **Pass** — D3 60% / D4 70% (need ≥40% each) |
| §P.6 robustness sweep | **360 / 360** generations, matched framing, box `repaired` |
| Template selection (§P.6.6) | A/B: MCQ **T1**, free-text **T3**. C/D: **T1 / T1** |
| Prereg lock | `questions.json` `01c3081e…` written into §5; lock `bcadbbe1…` at 2026-08-24T18:36Z |
| Phase-0 cost pilot | 10 / 10 arm-B job-tasks; evidence present on all ten |
| Scored A/B | All **46** EV-bearing items (D3 28, D4 17, D6 1) plus the D6 job-task set. **178** rows |
| Scored C/D (Vast 48581428, 2× H100, `repaired`) | **179** kept rows. 10 arm-D `prompt_too_long` counted as harness failures. 3 empty-D packets dropped so D does not silently become C |
| Judges | GPT-4o and Gemini 2.5 Flash, blinded, golds passed on the EV set (187) and the D2/D3/D4 fill (311). Claude never judges |
| Spend | OpenRouter **$40.18 / $150** after the judge fill |

**D1 is now complete** (A vs C only; B/D silent by protocol): Claude bare
**74.5%** vs Latam-GPT **41.0%** on 200 MCQ (McNemar b₁₀=73, b₀₁=6,
OR 12.17, p ≈ 10⁻¹⁵). Holm rejects H1. Attribution: **model-choice**.
That is the concession, not the product claim.

Four-arm generation for D1 (A vs C), D2 home-turf, D3, and D4 is
**complete**. The empty home-turf B cell (`ht-d4-dom-143`) was
regenerated. Figure-first packets produced **0** `prompt_too_long` on
68 new D cells. D2’s Holm cells stay untestable because those 32 items
have no publisher expected value; the **secondary** D2 readout is now
the blinded rubric (all 32 × 4 cells). Latam-GPT did not take
home-turf on that rubric.

What is **still** not a result:

- D2 numeric / Holm claim (would need a publisher-grounded home-turf rewrite; judges are not Holm)
- The **per-arm-template** family that §P.6.4 also requires (A/B free-text on T3)
- Role-holder review of ≥10% of scored D3/D4 items
- Third-party custody of the lock (this beta is self-held, and the prereg says so)
- The 200-item D2 LatamQA secondary

Unscorable rows were **dropped and counted**, never zero-filled. Empty D2
cells still read `p = 1` (untestable), not “we tied.”

---

## 3. How to read the results

### 3.1 The thesis holds where we could test it — and it is the corpus

On the items that carry a publisher-verified figure:

| | D3 (governors, n=28) | D4 (allocators, n=17) |
|---|---|---|
| **B − A** (corpus on our model) | **+96.4%** | **+70.6%** |
| **B − C** (product vs their product) | **+71.4%** | **+47.1%** |
| **D − C** (packet on their model) | **+58.4%** | +17.6% |
| Attribution | **corpus** | **corpus** |
| Holm reject | B−A, D−C, B−C | **B−A only** |

Holm–Bonferroni over the 17-test family now rejects **five** contrasts:
D1 A−C, D3 B−A, D3 D−C, D3 B−C, and D4 B−A. D1 is model choice. The
load-bearing *product* claim remains:

> Giving Claude the Futuros corpus turns a model that **misses** these figures
> into one that **hits** them. The same packet also helps Latam-GPT (D3 D−C
> rejects). The product lead on governors is therefore not “we picked a
> smarter API.”

D4 B−C is large (+47.1%, raw p = 0.0078) but **does not reject after Holm**.
Treat it as directional, not as a family-wise win. More allocator items, or
the rest of the D4 set, are what would make H4 as firm as H3.

### 3.2 Bare Claude lost to bare Latam-GPT on these numbers

**A − C is negative** on both D3 (−25%) and D4 (−23.5%). On this EV-bearing
slice, Latam-GPT without any packet out-recalled Claude without any packet.

That is not a problem for the thesis. It is the **stronger** form of it:

- If A already beat C, B beating C could be dismissed as “you brought a
  frontier model.”
- A **losing** to C, and B then reversing the gap, is the corpus doing the
  work in public.

Two caveats sit next to that sentence. First, the R1 items were re-authored
pre-lock onto 2021–2023 World Bank electricity-access vintages after arm A
refused later years — so this slice is easier, and more “remembered official
statistic,” than a 2024–2026 IMF/WEO set would have been. Second, A−C itself
did not Holm-reject (D3 p = 0.039; D4 p = 0.29). Report the sign; do not
over-claim a Latam-GPT general-intelligence win. That claim is D1, and D1
is the concession we now make: model-choice, +33.5 pp, Holm reject.

### 3.3 The evidence packet is portable — and it does not fit

D3 **D − C = +58.4%** (Holm reject). Latam-GPT uses the packet when the
packet arrives. The interaction **(B − A) − (D − C)** is still +38% on D3
and +53% on D4: the same evidence helps Claude more. That is the
pre-registered portability secondary, and it survived this slice.

The operational limit is ugly. **Packet-fit is 4%.** Arm B’s harvested
evidence averages ~23k characters; the box serves 4,096 tokens and arm D
gets a 10k-character cap. Ten D rows died as `prompt_too_long` (our harness,
excluded from arm-D scoring). Three more had empty B retrieval and were
dropped so D would not be scored as a clone of C. A “Futuros-lite” arm that
only fits 4% of packets is not yet a fair portability test. It is a
measurement of the ceiling.

### 3.4 Judges: corpus on the EV slice; not a Holm substitute

Blinded, gold-passing, non-Anthropic judges.

On the **locked EV job-tasks**, usefulness A → B is 1.76 → **2.76** (GPT)
and 2.52 → **2.85** (Gemini). That is the corpus on the items with
publisher figures.

On **all judged D2/D3/D4 cells** (498 paired), the A→B jump compresses
(GPT 2.51 → 2.71; Gemini 2.77 → 2.79) because arm A is already strong
on culture / non-EV tasks. Gemini still puts C last (1.93). GPT
compresses all four arms (~2.5). Agreement: usefulness exact 56.8%,
within-1 93.6%, MAE 0.51.

**D2 home-turf (secondary).** Usefulness means: GPT A 2.94 / B 2.84 /
C 2.66; Gemini A 2.97 / B 2.84 / C 1.75. Pairwise B>A is essentially
zero (GPT 0/2/30, Gemini 0/3/29). The corpus does not lift dialect
items. Gemini’s B vs C is 24 / 1 / 7 — Latam-GPT did not take
home-turf. This is **not** a Holm cell.

Neither judge thinks any arm is highly actionable. The answers name
figures; they rarely name an owner, a deadline, or a next instrument.

### 3.5 What we cannot claim yet

- **H1** is now a result: A beats C on D1 (+33.5 pp, Holm reject).
  Attribution is **model-choice**. Do not brand it as Futuros intelligence.
- **H2 as Holm.** Still untestable (no publisher EV). The rubric is
  secondary and does not give home-turf to Latam-GPT.
- **H4 at family-wise α.** Directional only. Need more D4 pairs or the
  unused D4 items.
- **H5 as a head-to-head score.** 527 / 527 B claims were traceable; 148 /
  239 values confirmed. A, C, and D have no citation mechanism. Report it
  as a capability gap, not as “B scored 100% vs 0%.”
- **H6 (honesty).** Decomposition is inconclusive (B − A ≈ 0). D − C is
  **−34%**: a half-fitting packet may push Latam-GPT toward confident
  wrong answers rather than abstention. That is a hypothesis for a
  dedicated D6 pass, not a finding to bury or to headline.
- **“Each arm at its best template.”** A/B’s selected free-text template
  was T3 (sweep: A 0% → 43% from T1 to T3; B 100% on every template). The
  scored run is the **common-T1 sensitivity analysis** §P.6.4 already
  promised as the second table. The first table does not exist yet.

The §P.6 sweep already foreshadowed the scored result: arm B free-text
**100%** on T1/T2/T3; arm A free-text 0% / 14% / 43%; C/D free-text ~43–57%
and nearly identical to each other because the sweep D packet was empty by
design. The scored D packet was real, and D then separated from C on D3.
That is the difference between a template pilot and a test.

---

## 4. What would make the study more robust

These are design moves, not a new instrument. The lock stays. New work is
either (a) filling cells the prereg already named, or (b) a dated amendment
if the protocol itself has to change.

### 4.1 Finish the pre-registered family

The cheapest way to stop over-claiming is to stop having empty rows.

1. **D1 and D2 four-arm generation is done.** D1 is the concession
   (model-choice). D2 Holm is still untestable; the rubric is in
   `REPORT.md` and is secondary. LatamQA-200 remains the disclosed
   D2 secondary battery, not required for the abstract sentence.
2. **Remaining D3/D4 job-tasks are generated and judged.** The EV slice
   stays the numeric primary; the rubric on the remainder is secondary.
3. **Run A/B free-text on T3** and publish the 17-test family a second time,
   as §P.6.4 already requires. If B’s lead shrinks on T3, the T1 table was
   the generous one for us and we should say so.

### 4.2 Make arm D a real arm

Portability is the second-most interesting number in the paper, and the
packet currently fails its own window.

- Compress the harvested B evidence to a **figure-first packet** (the
  citation, the number, the year, the publisher URL) instead of dumping
  tool transcripts.
- Measure packet-fit **before** the box run; do not discover a 4% rate in
  the report.
- Keep the rule: empty D = drop and count, never a silent C.
- Optionally serve a longer context for a labelled “repaired-window”
  sensitivity — only if the prereg’s 4,096-token ceiling stays the primary
  and the longer run is named as extra.

### 4.3 Separate “can the model recall 2022 electricity access?” from the job

R1 had to be re-authored so arm A would emit a figure at all. That was a
legitimate pre-lock floor. It also selected for **memorable official
statistics**. A robustness pass should add a **held-out EV stratum** that
was not touched after seeing arm-A refusals: later vintages, contested
series, and items whose honest answer is abstention. Same tolerance rule.
No new authoring after looking at scored residuals.

### 4.4 Close the human gates the prereg already promised

- **Role-holder validation** on ≥10% of scored D3/D4 items (a regulator, an
  allocator, a head-of-state staffer — even a small panel). The numeric
  primary can be right and the question still be the wrong question.
- **Third-party custody** of the lock for any run we call more than a beta.
  Self-hash is checkable; it is not independent.
- A short **expert audit** of the 46 EV items against the publisher APIs
  (already done once in `DATA-DEFECTS.md`) repeated after any further
  authoring.

### 4.5 Treat judges as a measured instrument

We proved two non-Anthropic families return clean JSON and pass golds. That
is the floor, not the paper.

- Publish **agreement** (kappa / Bland–Altman) between GPT and Gemini. They
  already disagree on whether C is close to B.
- Judge the D6 set, not only the EV set.
- Keep Claude off the bench. If a third family is added, add it in an
  amendment, not by swapping a model after seeing residuals.

### 4.6 Read D6 as calibration, not as another accuracy table

The current decomposition folds D6 into 0/1 rows. The pre-registered
primary is **Youden’s J** on the 2×2 (correct / over-abstain / correct
abstention / fabrication), plus the answerable-stratum abstention control.
Report those cells. The negative D−C gap is the reason: a packet that
almost fits may manufacture confidence. That is a different failure from
“wrong number.”

### 4.7 Do not hide the A < C result — test it on D1

The politically uncomfortable number (bare Claude lost this slice to bare
Latam-GPT) is also the number that makes B − A credible. The way to be
robust is not to drop it. It is to **run D1** so we can say, as the design
always intended: they may match or beat us as a raw model; we beat them
where the corpus is the product.

---

## 5. What to say in one paragraph

We locked a 2×2 comparison of Futuros (Claude + corpus) against Latam-GPT
and ran D1–D4 under that lock. On publisher-verified governor/allocator
figures the product lead is the **corpus**: Claude without retrieval
mostly misses them; Claude with retrieval mostly hits them; the same
packet also lifts Latam-GPT when it fits. Holm rejects D1 A−C (model
choice, +33.5 pp) and the D3 corpus/product contrasts plus D4 B−A.
Bare Claude **lost** the EV slice to bare Latam-GPT (A−C negative) and
**won** general intelligence. D2 has no publisher figure, so Holm stays
untestable; the secondary rubric does not give home-turf to Latam-GPT,
and the corpus does not lift culture items. Arm D is still cramped on
the locked EV window (4% packet-fit; figure-first later cells fit).
Judges (GPT + Gemini, never Claude) see the usefulness jump from A to
B on EV items and almost no actionability on any arm. What remains is
role-holder review, the per-arm T3 family, a held-out EV stratum, and
third-party lock custody — not empty D1–D4 cells.
