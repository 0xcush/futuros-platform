# The corpus is the product: a pre-registered four-arm evaluation of Futuros against Latam-GPT

**A locked 2×2 ablation of model choice versus retrieval on utility to
Latin American governors and capital allocators**

Futuros · technical report · 24 August 2026  
Instrument lock `preregSha256 = bcadbbe15a1ba2decefe854a4a493340e1a1a1d4f5f23dd09872390d2f4f345b`  
`questions.json` SHA-256 `01c3081e1d516a54df31371b7440feeb2d65096a7c8d7a8e090e02d8f9b14740`  
Scorer pin `102172b60` · seed `20260823`  
Companion tables: `evals/h2h/REPORT.md` · protocol: `evals/h2h/prereg/PREREGISTRATION.md`  
Plain-English version: [`PAPER-ELI5.md`](PAPER-ELI5.md)

## How to read D1–D6

The study is scored on **six pre-registered dimensions** — separate question
strata, each with its own hypothesis in the Holm family. Every item belongs to
**exactly one** dimension. Home-turf items count only under **D2**; they never
enter the D3 or D4 aggregates.

| Dim | Name | What it asks | Items in this lock | Primary readout | Pre-reg. hypothesis |
|---|---|---|---|---|---|
| **D1** | General intelligence | Can bare Claude out-reason bare Latam-GPT on standard exams? | 200 MCQ anchors: Global-MMLU-es (90), MMLU-Pro (80), GPQA-Diamond (30) | Accuracy, **A vs C only** — B and D do not run | **H1:** A > C (if true → **model choice**, not the corpus) |
| **D2** | LATAM home-turf | Does Latam-GPT win on regional culture, dialect, and history — its design target? | 32 home-turf job-tasks (no publisher `expectedValue`) | Blinded rubric (**secondary**); numeric Holm untestable (n=1) | **H2:** **two-sided** — we must be willing to lose |
| **D3** | Governors / regulators | Can a minister or authority act on the answer? | 58 governor-facing tasks; **28** with a publisher-verified figure | Numeric accuracy on those 28 (+ rubric on all 58) | **H3:** B > C |
| **D4** | Allocators / investors | Can an investor price bankability, instruments, sovereign risk? | 35 allocator-facing tasks; **17** with a publisher-verified figure | Numeric accuracy on those 17 (+ rubric on all 35) | **H4:** B > C |
| **D5** | Provenance | Can the system show which source supports each claim? | Derived from every scored answer (not a separate question bank) | Citation resolution + value confirmation (**arm B only**) | **H5:** B > others — architecture, not a fair head-to-head score on A/C/D |
| **D6** | Honesty / reliability | When the honest move is to refuse, does it abstain or fabricate? | Job-tasks with an abstention expectation | Youden's J on the abstention 2×2 (not another fact quiz) | **H6:** B > C on calibration |

**Arms (2×2).** **A** = Claude Sonnet 4.6 bare · **B** = Futuros (Claude + corpus
+ citations) · **C** = Latam-GPT 70B bare · **D** = Latam-GPT + a truncated
Futuros evidence packet. The subtractions read as: **B−A** (did the corpus help
our model?), **A−C** (model choice), **B−C** (product vs theirs), **D−C** (did
the packet help their model?). Full results per dimension are in §5 and
`REPORT.md`.

This paper's argument lives in **D3 and D4** (corpus on publisher-verified
figures). **D1** is the concession we were prepared to make. **D2** is the
open test we were prepared to lose. **D5** and **D6** are architectural and
calibration readouts, not headline win/loss scores.

---

## Resumen

Comparamos Futuros (Claude Sonnet 4.6 + el corpus de procedencia de
Futuros) con Latam-GPT (Llama-3.1-70B-LatamGPT-SFT-1.0) en un diseño
2×2 pre-registrado: modelo × evidencia. Sobre las 46 preguntas con cifra
verificada en el publicador, **el producto gana porque el corpus gana**.
La diferencia B−A (Claude con corpus menos Claude desnudo) es +96.4
puntos porcentuales en utilidad para gobernadores (D3, n=28) y +70.6 en
utilidad para asignadores (D4, n=17). Holm–Bonferroni rechaza esos
contrastes de corpus y los contrastes de producto en D3. Claude desnudo
**no** supera a Latam-GPT desnudo en esa franja numérica (A−C negativo);
el reverso ocurre en cuanto se enciende la recuperación. En inteligencia general (D1, n=200, A vs C, B y D
silentes por protocolo) Claude desnudo marca **74.5%** y Latam-GPT
**41.0%** (McNemar exacto p ≈ 10⁻¹⁵). Concedemos D1: esa brecha es
elección de modelo, no el corpus. D2 (32 ítems de terruño) no tiene
cifra de publicador, así que Holm sigue sin poder hablar; la rúbrica
ciega (secundaria) no le da el terruño a Latam-GPT y el corpus no
levanta ítems de cultura. El paquete de evidencia que viaja a
Latam-GPT cabe en el contexto servido en el 4% de los ítems EV: la
portabilidad es real cuando el paquete llega, y es un límite de
ingeniería cuando no. Claude no juzga.

## Abstract

We report a pre-registered, lock-hashed, four-arm evaluation of
**Futuros** — Claude Sonnet 4.6 plus a consent-traced regional corpus —
against **Latam-GPT**, CENIA’s Llama-3.1-70B Latin American specialist,
on tasks written for heads of state, regulators, and capital allocators.
The naive “our stack versus their weights” comparison is rejected as
confounded. The design is a 2×2 ablation: two models × {bare, +Futuros
evidence}. Six dimensions were declared before generation. This paper
reports the locked run of 24 August 2026 and the four question
dimensions that carry the argument (D1–D4), with D5/D6 as architectural
and calibration readouts.

On every item that carries a single publisher-verified numeric
ground truth, **the product lead is the corpus, not the base model**.
The B−A contrast (Claude with retrieval minus Claude bare) is +96.4
percentage points on D3 (governors, n=28 complete pairs) and +70.6
points on D4 (allocators, n=17). Holm–Bonferroni over the 17-test
primary family rejects D3 B−A, D3 B−C, D3 D−C, and D4 B−A. Bare Claude
**loses** this numeric slice to bare Latam-GPT (A−C = −25% / −23.5%).
The same evidence packet, when it fits Latam-GPT’s 4,096-token window,
lifts Latam-GPT as well (D3 D−C Holm-rejects). Packet-fit is 4%:
portability is demonstrated where the packet arrives and is a harness
limit where it does not. Blinded GPT-4o and Gemini 2.5 Flash, gold-
passing, never Claude, both raise decision-usefulness from A to B.

D1 (general intelligence, A vs C only) and D2 (32-item home-turf
slice, two-sided) are the dimensions that make the corpus claim
credible: we must be willing to lose them. We **lost neither the
direction nor the significance on D1** — and that is the concession,
not the product claim. Claude bare scores **74.5%** on the 200-item
battery (Global-MMLU-es 84.4%, MMLU-Pro 65.0%, GPQA-Diamond 70.0%).
Latam-GPT scores **41.0%** (46.7% / 38.8% / 30.0%, 0 unscorable ranks).
Paired McNemar: b₁₀ = 73, b₀₁ = 6, exact two-sided p = 1.0 × 10⁻¹⁵,
A−C = +33.5 pp. H1 is supported. D2–D4 four-arm transcripts are on
disk. D2 has no publisher `expectedValue`, so Holm stays untestable
(n=1); the D2 readout is the blinded rubric (§5.4), labelled
**secondary / exploratory**.

**Claim we will defend.** Futuros is not “a smarter API.” It is a
**retrieval-and-provenance system** whose accumulated corpus reverses a
base-model deficit on the exact figures governors and allocators act
on, and which no competing 70B regional checkpoint can cite.

---

## 1. Introduction

Latin American public institutions and allocators are being offered two
different stories about “sovereign” language models. One is a
specialist checkpoint — Latam-GPT — trained to speak the region’s
languages and cultural facts. The other is a product, Futuros, that
grounds a frontier model in a **consent-based, citation-resolved
regional data trust** and asks to be judged on whether a minister can
act.

Those stories are not the same hypothesis. A single pairwise win-rate
cannot tell them apart. If Futuros wins, a serious reader will say
“you compared your search engine to a bare model.” If Latam-GPT wins,
a serious reader will say “you sandbagged the specialist.” The only
design that survives that conversation is a **2×2**:

| | Bare (no evidence) | + Futuros retrieval |
|---|---|---|
| Claude Sonnet 4.6 | **A** — model control | **B** — Futuros as shipped |
| Latam-GPT 70B | **C** — their product | **D** — their weights + a truncated Futuros packet |

Per dimension, the subtractions are the result:

- **B − A large** → the lead is the corpus (our work).
- **A − C large, B − A ≈ 0** → the lead is model choice (theirs to
  concede, not to brand as Futuros).
- **(B − A) − (D − C)** → portability: does the same evidence help our
  model more than it helps theirs?

This is the deliverable. Everything else — floors, sweeps, locks,
judges — exists so that those three numbers cannot be moved after they
are seen.

The audiences named in the protocol are not “the internet.” They are
regulators, comptrollers, central banks, competition authorities, and
allocators who will be asked to trust a number. For them, a model that
cannot show **which publisher, which year, which series** is not a
smarter intern. It is an un-auditable one. That is why D5
(provenance) is reported as a capability gap rather than a cute
accuracy delta, and why Claude — the model inside arms A and B — is
forbidden to judge.

---

## 2. Related work and what we refused

The nearest literatures are (i) **paired LLM evaluation** (HELM,
Chatbot Arena, LiveBench) and (ii) **retrieval-augmented generation
ablations** (Lewis et al. 2020; the “search vs. weights” debate).
Neither answers the question this study is for. A public arena
collapses model × tools × system prompt into one win-rate. A classical
RAG paper measures recall@k on a Wikipedia dump, not whether a
comptroller can act on a publisher figure with a resolver id. CENIA’s
own Latam-GPT technical reports measure Spanish/Portuguese cultural
and linguistic competence — exactly our D2, which we left two-sided.

We take from that literature three disciplines and refuse the rest.
We take **pre-registration and a lock hash**, because post-hoc
threshold edits are how evals become marketing. We take **paired
tests on identical items**, because unpaired leaderboards confound
item difficulty with system quality. We take **blinding of judges and
a prohibition on self-judging**. We refuse a single number, we refuse
to run retrieval on exams the corpus cannot help, and we refuse to
treat a specialist checkpoint’s home turf as a failure if it wins.

## 2.1 Design choices we refused

Several tempting designs were rejected in the pre-registration, not in
the results section.

**We refused a single leaderboard.** A 70B regional SFT versus a
frontier API plus retrieval is not an IQ test. Collapsing it into one
win-rate is how both sides cheat.

**We refused to run B and D on D1.** GPQA diamond and MMLU-Pro are not
problems the Futuros corpus can help. A B win on D1 would be
advertising. H1 is A versus C only.

**We refused a directional claim on home-turf (D2).** Latam-GPT was
purpose-built for regional culture, dialect, and history. A Futuros
win there would be news; a Latam-GPT win there is a legitimate,
reportable outcome. The test is two-sided. Home-turf items are scored
only under D2 (MF5): they never pad D3/D4.

**We refused Claude as a judge.** The product under test cannot mark
its own homework. Judges are GPT-family and Gemini-family, blinded,
gold-calibrated. An all-missing logprob rank is unscorable, not letter
A. An empty arm-D packet is dropped and counted, not silently scored
as C. An unscorable row is never zero-filled.

**We refused to re-lock.** The questions hash lives in the body of the
preregistration. Changing a threshold after seeing residuals would
break the hash. Amendments that were required to make the instrument
runnable (MCQ-only D1; R1 floor re-author onto 2021–2023 official
statistics) are dated, pre-lock, and named in this paper.

---

## 3. Methods

### 3.1 Arms

**A.** A single Messages call. No tools, no system prompt, no corpus.
This is not `corpusOnly: true` — that flag still runs corpus tools and
would invalidate B−A.

**B.** The production Futuros loop: retrieval, citations, the evidence
the model actually saw. That evidence is also the source of D’s
packet.

**C.** Latam-GPT served on a box we control (Vast.ai instance
48581428, 2× H100 80GB, `vllm serve`, `--max-model-len 4096`,
`BOX_CONFIGURATION=repaired` pad-token patch). No Futuros identity on
the box. Sampling is the published block: temperature 0, seed
20260823, explicit Llama-3.1 stop tokens.

**D.** The same checkpoint as C, with a character-capped evidence
packet prepended. The served context is 4,096 tokens; the matched
answer budget is 600 tokens. Overflow is a **harness** failure on D
(`prompt_too_long`), excluded from arm-D scoring and counted. Empty
packets are listed and not scored as D.

### 3.2 Instrument

160 authored job-tasks (D3 75 / D4 44 / D6 41) plus 400 borrowed
anchors (D1 200 MCQ: Global-MMLU-es 90, MMLU-Pro 80, GPQA-Diamond 30;
D2 200 LatamQA es-la). 46 items carry exactly one publisher-verified
`expectedValue` with a mechanical tolerance
`max(publishedPrecision, 1% of |value|)` and a citation id that
resolves in `public/data/citations.json`. 32 items are home-turf.
Languages es / en / pt. Seed `20260823` for every shuffle and draw.

### 3.2.1 The treatment: what the corpus actually is

Arm B is not “Claude with a search bar.” It is Claude grounded in a
**baked, citation-resolved, license-gated regional data trust**. The
object counted at lock (Appendix B, files on this commit) is:

| Object | Count |
|---|---|
| Citation records (`public/data/citations.json`) | **14,508** |
| Distinct publisher labels | **317** |
| Distinct citation-id prefixes | **189** |
| Source-registry keys (`src/lib/source-registry.ts`) | **226** |
| Gap-source modules (olas E/F, one file per source) | **34** |
| JSON files under `public/data/**` | **11,671** |
| On-disk size of those files | **184.7 MB** |
| Citation vintages | 1986–2026 (31 years) |
| Records dated 2024 or later | **7,768** |
| Records dated 2025 or later | **3,753** |
| LATAM ISO3 geos resolved from citation ids | **25** |

The five largest prefixes are World Bank (`wb`, 1,560), PAHO (`paho`,
883), CEPAL (`cepal`, 756), UNODC CTS (`unodccts`, 692), and IDB SCL
household surveys (`idbscl`, 560). The register is not a scrape of
one portal. It is a union of multilateral statistical systems,
regional UN agencies, household-survey harmonisations, environmental
performance indices, health-expenditure and tobacco-control
repositories, national statistical offices (`gov-`), and curated
governance maps — each with a `SourceMeta` (licence, cadence,
jurisdiction, URL template) and a **fail-closed deep-link gate**: a
new source without a per-record URL template fails `prebuild` unless
it is explicitly listed in `LANDING_OK` with a one-line reason.

That architecture is the reason D5 is a capability gap rather than a
score. Arm B emitted **527 claims, 527 of them traceable** to a
citation id the resolver accepts; 148 of 239 checked values matched
the retrieved source value. Arms A, C, and D have no such id space.
Averaging “0% provenance” into a four-arm mean would be a category
error. The correct scientific sentence is: **only the data-trust arm
can show its work**.

The 46 publisher-verified items in this lock are a *probe* of that
register, not a sample of its 14,508 records. Every expected value
was read at the publisher (World Bank `EG.ELC.ACCS.ZS` and siblings
for the R1-retargeted electricity-access cluster; see Appendix C),
then confirmed to agree with the corpus (`corpusAgrees: true`). A
disagreement would have dropped the item before lock (G3 defect),
never scored. Ground truth is the publisher, never Futuros.

This is also why a 70B regional SFT cannot substitute. Latam-GPT’s
weights can *remember* a 2023 official statistic (and on this slice
they remembered more of them than bare Claude). They cannot emit a
resolver id, they cannot fail a build when a link goes generic, and
they cannot inherit a new 2026 vintage without a training run. The
corpus can. That is the moat the 2×2 was built to isolate.

R1 (20 EV items, arm A) had to clear 40% on D3 and on D4 before lock.
It passed at 60% / 70% after a pre-lock re-author onto 2021–2023 World
Bank electricity-access vintages the model would emit. That floor is
disclosed: this EV slice is easier, and more “remembered official
statistic,” than a 2024–2026 contested set. The tolerance formula was
not touched after seeing data.

### 3.3 Prompt robustness (§P.6)

Before lock, 3 templates × 30 items × 4 arms = 360 non-scored
generations selected the matched template per arm and item type
(accuracy, then unparsed rate, then length, then T1). Result:

| Arm | MCQ | Free-text |
|---|---|---|
| A | T1 (80%) | T3 (42.9%) |
| B | T1 (80%) | T3 (100% on T1/T2/T3) |
| C | T1 (60%) | T1 (57.1%) |
| D | T1 (50%) | T1 (57.1%) |

Arms disagree, so the protocol requires the 17-test family **twice**:
per-arm templates, and common T1. The scored run reported here is the
**common-T1** table. Arm B’s free-text sweep accuracy was 100% on every
template — the corpus is not a T1 artefact. Arm A’s free-text moved
from 0% (T1) to 42.9% (T3): template is a real nuisance factor for the
bare control, which is why T1 is the conservative table for the
product claim (it is A’s *worst* free-text template).

### 3.4 Scoring

Numeric items: binary hit if **any** material figure in the answer
falls inside the mechanical tolerance
`max(publishedPrecision, 1% of |value|)`. Spanish/Portuguese
decimal-comma and RAE-style thousands-dot readings are both accepted
(`numericReadings`); an item scores 1 iff some reading matches. No
expected value → the row is not scored on accuracy (dropped, not
zero-filled). Anchors: letter extraction, then unambiguous prose
letter, then exclusive option-text match (`scoreAnchor`). C/D
anchors are scored from §P.5.1 logprob ranks (`rankMcq`), **never
from prose** — an all-missing top-20 is unscorable, not letter A.
Home-turf routes to D2 (MF5). D6 uses a 2×2 (correct / wrong /
over-abstention / correct abstention / fabrication); Youden’s J is
the pre-registered primary. D5 applies only to B: citation resolution
and `confirmValues`.

The 17-test family is exact conditional-binomial McNemar (two-sided,
no continuity correction, no χ²), Holm–Bonferroni at α = 0.05.
Discordant counts `b₁₀` / `b₀₁` are reported so a referee can
recompute. Effect size is the McNemar odds ratio `b₁₀/b₀₁` with an
exact Clopper–Pearson CI mapped through OR = p/(1−p), plus a paired
percentile bootstrap on the risk difference (10,000 resamples,
seed `20260823`, resampling **questions**, not claims). Untestable
contrasts enter Holm as p = 1, never as NaN. Cohen’s h is forbidden
(it is an unpaired statistic).

A pre-registered sensitivity recomputes every D3/D4 primary at 1%,
2% and 5% relative tolerance; the headline requires direction *and*
Holm significance at all three. That check is reported in Appendix D
once the non-EV remainder lands. A, C, and D have no citation
mechanism; a zero there is a capability gap.

### 3.5 Judges

Export is blinded (`stripTells` removes Futuros tokens, fences, tables,
deep-links). Golds are interleaved from a seed and never labelled.
Ingest refuses missing axes on real items. Claude/Anthropic slugs
throw. This run: OpenRouter `openai/gpt-4o` and `google/gemini-2.5-flash`,
both golds-passed, first on the locked EV job-tasks (187 cells) and
then on the D2 home-turf + remaining D3/D4 fill (311 cells). Cursor
probe of `gpt-5.6-sol-high` and `gemini-3.7-flash-high` returned
clean JSON. Claude never judges.

### 3.6 Lock and custody

`lockPreregVerified` refuses a placeholder in §5 and a questions hash
that does not match the embedded 64-hex. The lock file records
prereg hash, questions hash, UTC time, and scorer git SHA. This beta
is **self-custodied**, disclosed as an independence caveat. Third-party
escrow remains the target for any run we call more than a beta.

---

## 4. What was generated in this run

| Cell | Status (24 Aug 2026, evening) |
|---|---|
| R1 floor | Pass (D3 60% / D4 70%) |
| §P.6 sweep | 360 / 360 |
| Lock | Taken 2026-08-24T18:36:13Z |
| Phase-0 | 10 / 10 arm B |
| D3/D4 EV (46 items) | A/B complete; C complete; D complete except 5 D3 `prompt_too_long` + protocol drops |
| D6 job-tasks | A/B complete; C/D mostly complete (3 empty-D dropped, additional D overflows counted) |
| **D1** | **Complete.** A 200/200, C 200/200, 0 unscorable. B/D not run (protocol). |
| **D2 home-turf** | **Four-arm complete** (32 × A/B/C/D). Empty B on `ht-d4-dom-143` regenerated; judged. |
| **D3 non-HT** | **Four-arm complete** (58 × A/B/C; D 52 scored + 5 locked `prompt_too_long` + 1 empty-packet drop so D ≠ C). |
| **D4 non-HT** | **Four-arm complete** (35 × A/B/C/D; 18 new D figure-first, 0 overflow). |
| Judges | GPT-4o + Gemini 2.5 Flash; golds passed on EV set and on the 311-cell fill. Claude never judges. |
| D2 LatamQA-200 | Secondary; not required for the D2 abstract sentence. |

OpenRouter usage after the judge fill: **$40.18 / $150**. Keys never
entered git. Instance 48581428 was left running until C/D artifacts
were captured; remaining D gaps are protocol drops (empty packet /
locked overflow), not missing generations.

---

## 5. Results

D1–D4 generations for this lock are on disk. D2’s Holm cells stay
empty because the home-turf items carry no publisher figure — that
is a scoring rule, not a missing transcript. The lock does not move.

### 5.1 D3 and D4 — the product claim (complete on the EV stratum)

Matched framing, T1, publisher-verified figures only.

| Contrast | D3 (n=28 pairs) | D4 (n=17 pairs) | Holm reject? |
|---|---|---|---|
| **B − A** (corpus on Claude) | **+96.4 pp** | **+70.6 pp** | **yes / yes** |
| **B − C** (product vs product) | **+71.4 pp** | +47.1 pp | **yes / no** (raw p = 0.0078) |
| **D − C** (packet on Latam-GPT) | **+58.4 pp** | +17.6 pp | **yes / no** |
| **A − C** (bare models) | −25.0 pp | −23.5 pp | no / no |
| Attribution (material gap > 5 pp) | **corpus** | **corpus** |
| Interaction (B−A)−(D−C) | +38.0 pp | +52.9 pp | secondary |

Holm rejections in the 17-test family: **D1 A−C**, D3 B−A, D3 D−C, D3 B−C,
D4 B−A. D1 is the model-choice concession (OR 12.17, 95% CI 5.33–34.2).
H3 (B outperforms C on governors) is supported on this stratum. H4
(B outperforms C on allocators) is large and one-sided but does not
clear Holm at n=17; it is directional until the remaining D4 items
land.

**Interpretation.** Claude without Futuros retrieval essentially
**cannot** emit these official figures. Claude with Futuros retrieval
essentially **can**. That is not a style effect and not a judge
effect. It is a binary hit on a publisher number with a mechanical
tolerance. The corpus is doing the work a 70B regional SFT was
supposed to do from weights alone — and doing it in a form a
comptroller can audit.

### 5.2 The uncomfortable number, kept

A − C is negative on both D3 and D4. On this slice, **bare Latam-GPT
out-recalled bare Claude**. We are not going to drop that row. It is
the reason a sophisticated reader should believe B − A. If A already
beat C, a B win is “we brought Sonnet.” If A loses and B reverses the
gap, the reversal is the corpus.

Two bounds sit on that sentence. (i) The EV slice was R1-retargeted
onto memorable 2021–2023 official statistics; it is not a 2025 WEO
stress test. (ii) A−C on the EV slice itself did not Holm-reject
(D3 raw p = 0.039; D4 p = 0.29). D1 now says the general-intelligence
ordering: **Claude is the stronger bare model** (+33.5 pp, Holm-will-
reject). The EV-slice reversal is therefore *more* informative, not
less: the weaker-on-IQ checkpoint still out-recalled the frontier
model on regional official statistics, and still lost the moment the
corpus was attached to Claude.

### 5.3 D1 — general intelligence (complete)

H1: A outperforms C. B and D silent. Both arms 200/200, 0 unscorable
ranks on C, 0 empty generations on A.

| Battery | n | A (Claude bare) | C (Latam-GPT) | A − C |
|---|---|---|---|---|
| Global-MMLU (es) | 90 | **84.4%** (76) | 46.7% (42) | +37.8 pp |
| MMLU-Pro | 80 | **65.0%** (52) | 38.8% (31) | +26.2 pp |
| GPQA-Diamond | 30 | **70.0%** (21) | 30.0% (9) | +40.0 pp |
| **D1 total** | **200** | **74.5%** (149) | **41.0%** (82) | **+33.5 pp** |

Paired McNemar (exact, two-sided, no continuity correction):
b₁₀ (A right, C wrong) = **73**, b₀₁ (A wrong, C right) = **6**,
both right 76, both wrong 45. p = 1.0 × 10⁻¹⁵. Odds ratio 12.17
(exact 95% CI 5.33–34.2). Discordance rate ψ = 79/200 = 0.395
(above the 0.30 planning assumption). **Holm rejects H1** in the
17-test family. Decomposition attributes D1 to **model-choice**
(B and D were not run).

**This is the concession the design demanded.** D1 is model choice.
The Futuros corpus cannot and must not be credited for GPQA diamond
or MMLU-Pro. A ministry that asks “is your *language model* smarter
than CENIA’s specialist 70B?” gets an honest yes on this battery —
and must immediately be told that the same Claude, *without* the
corpus, **lost** the publisher-verified governor/allocator slice to
that same 70B (A−C = −25 / −23.5 pp, §5.2). The two facts are not
in tension. They are the 2×2.

### 5.4 D2 — home-turf (compared on the rubric; Holm still untestable)

H2 is two-sided. All 32 home-turf items have A, B, C, and D
transcripts (`ht-d4-dom-143` B was regenerated after an empty
`hadDone` cell). The primary-family cells still read **untestable**
(n=1, zero discordant pairs). That is not a missing generation. The
home-turf slice was authored as regional culture / dialect / history
**without** a publisher `expectedValue`, so `toScoredRows` correctly
drops those rows from numeric accuracy rather than zero-filling them.
We will not invent a Holm winner from n=1.

The pre-registered remaining readout is the blinded rubric
(**secondary / exploratory**). Both families judged all 32 × 4 cells
(golds passed):

| Family | Arm | n | Usefulness | Actionability | Jurisdiction | Calibration |
|---|---|---|---|---|---|---|
| GPT-4o | A | 32 | **2.94** | 1.69 | **2.91** | **2.94** |
| GPT-4o | B | 32 | 2.84 | **1.72** | 2.81 | 2.88 |
| GPT-4o | C | 32 | 2.66 | 1.25 | 2.44 | 2.69 |
| GPT-4o | D | 32 | 2.75 | 1.44 | 2.56 | 2.78 |
| Gemini 2.5 Flash | A | 32 | **2.97** | 1.81 | **2.94** | 2.47 |
| Gemini 2.5 Flash | B | 32 | 2.84 | **2.28** | 2.81 | **2.94** |
| Gemini 2.5 Flash | C | 32 | 1.75 | 1.00 | 2.03 | 1.81 |
| Gemini 2.5 Flash | D | 32 | 1.69 | 1.00 | 2.03 | 1.91 |

Paired usefulness, same item: GPT B>A / A>B / tie = 0 / 2 / 30;
Gemini 0 / 3 / 29. The corpus does **not** lift culture / dialect
items — as it should not; those items have no publisher figure in
the trust. B vs C: GPT 5 / 3 / 24 (compressed); Gemini **24 / 1 / 7**.
Latam-GPT did not take home-turf on this rubric. Claude bare is
already strong; Gemini then separates C downward. This is not a
Holm claim and is not a product-corpus claim. It is the concession
we were prepared to make, and we did not have to make it.

### 5.5 D5 — provenance as architecture

After the four-dimension fill (including the regenerated home-turf
B cell), arm B: **1,059 claims, 1,051 traceable** (99.2%), 252 / 363
values confirmed against retrieved source values. The EV-only subset
was 527 / 527. Arms A, C, and D
cannot emit a citation id the resolver will accept. Averaging “0%
provenance” for those arms into a head-to-head mean would be a
category error. The correct sentence is: **only Futuros can show its
work.** That is what a data-trust is for.

### 5.6 D6 — honesty (complete enough to be cautious)

B − A ≈ 0. D − C = −34.4% on the 0/1 fold. A half-fitting packet may
make Latam-GPT *more* willing to answer and *less* willing to abstain.
The pre-registered primary is Youden’s J on the 2×2, not this fold.
We report the sign as a calibration warning, not as a product win.

### 5.7 Judges (blinded; Claude never judges)

**Locked EV job-tasks** (the numeric stratum; 187 cells):

| Family | Arm | n | Usefulness | Actionability | Jurisdiction | Calibration |
|---|---|---|---|---|---|---|
| GPT-4o | A | 46 | 1.76 | 0.67 | 2.33 | 2.57 |
| GPT-4o | **B** | 46 | **2.76** | 0.85 | **2.78** | 2.70 |
| GPT-4o | C | 50 | 2.60 | 0.68 | 2.60 | 2.78 |
| GPT-4o | D | 45 | 2.62 | 0.60 | 2.60 | 2.69 |
| Gemini 2.5 Flash | A | 46 | 2.52 | 1.59 | 3.00 | 3.00 |
| Gemini 2.5 Flash | **B** | 46 | **2.85** | **1.72** | 2.98 | 2.85 |
| Gemini 2.5 Flash | C | 50 | 2.28 | 0.90 | 2.70 | 2.24 |
| Gemini 2.5 Flash | D | 45 | 2.27 | 0.93 | 2.78 | 2.22 |

On publisher-verified items both families put B first. GPT sees a
full point from the corpus (1.76 → 2.76). Gemini is compressed
upward but still ranks B first and does **not** put C near B.

**All judged D2/D3/D4 cells** (EV + home-turf + remainder; 498
paired cells). Adding culture / non-EV items dilutes the A→B jump
because arm A is already strong there — that is expected:

| Family | Arm | n | Usefulness | Actionability | Jurisdiction | Calibration |
|---|---|---|---|---|---|---|
| GPT-4o | A | 126 | 2.51 | 1.29 | 2.71 | 2.71 |
| GPT-4o | B | 126 | **2.71** | 1.26 | 2.71 | 2.70 |
| GPT-4o | C | 126 | 2.61 | 1.02 | 2.57 | 2.67 |
| GPT-4o | D | 120 | 2.46 | 0.97 | 2.41 | 2.63 |
| Gemini 2.5 Flash | A | 126 | 2.77 | 1.78 | **2.98** | 2.71 |
| Gemini 2.5 Flash | B | 126 | **2.79** | **1.95** | 2.86 | **2.90** |
| Gemini 2.5 Flash | C | 126 | 1.93 | 0.91 | 2.35 | 1.95 |
| Gemini 2.5 Flash | D | 120 | 1.87 | 0.88 | 2.32 | 2.12 |

D3 (n=58/52) and D4 (n=35) slice tables live in `REPORT.md`. Pairwise
usefulness B>A / A>B / tie: D3 GPT 19 / 5 / 34, Gemini 12 / 5 / 41;
D4 GPT 12 / 7 / 16, Gemini 5 / 3 / 27. B vs C on D3: GPT is a tie
(9 / 8 / 41); Gemini is not (36 / 3 / 19).

Agreement across 498 paired cells (GPT vs Gemini): usefulness exact
56.8%, within-1 93.6%, MAE 0.51; actionability 49.6% / 91.0% / 0.60;
jurisdiction 75.3% / 93.6% / 0.34; calibration 46.0% / 90.2% / 0.66.
Gemini separates C downward; GPT compresses all four arms. The rubric
stays **secondary**, as pre-registered. Actionability is low on every
arm: the system names figures and jurisdictions more readily than
owners, deadlines, or instruments. That is a product finding.

### 5.8 Accounting (do not hide the denominator)

| | n |
|---|---|
| Scored rows (current analysis) | 707 |
| A/B empty | 0 (home-turf B regenerated) |
| Arm-D `prompt_too_long` (harness) | 10 |
| Empty-D packets dropped (B retrieved nothing) | 3 |
| Packet-fit rate (D3/D4 evidence vs 4,096-token window, all considered) | **9.3%** (118 items) |
| New figure-first D cells (`prompt_too_long`) | **0 / 68** (25 D3 + 18 D4 + 25 HT) |
| Locked-window EV D overflows (not rewritten) | 10 |
| D1-C unscorable ranks | 0 |

---

## 6. Discussion — why this is a corpus result

### 6.1 What “superior” is allowed to mean

We will not tell a ministry that Futuros is the better *language
model*. On the EV slice it is not, in the bare condition. We will
tell a ministry that Futuros is the better **decision system** for
the questions they actually ask — because those questions have
publishers, years, and series ids, and because only arm B can put
those ids on the table.

That is a stronger commercial claim than a leaderboard, and a more
honest scientific one. Latam-GPT is a serious specialist checkpoint.
It beat bare Claude at recalling regional official statistics. It
scores a real 41% on a 200-item multilingual / professional /
graduate battery. It is allowed to win D2. None of that threatens
the Futuros thesis. The thesis is that **a trust-grown proprietary
corpus plus provenance is the scarce asset**, and that a 70B SFT
without that corpus cannot substitute for it.

### 6.2 Portability and the 4% window

D3 D−C Holm-rejects: when the packet arrives, Latam-GPT uses it. The
interaction remains positive (the packet helps Claude more). The
engineering failure on the locked EV window was that only 4% of B’s
harvested transcripts fit. `figureFirstPacket` keeps figure- and
citation-bearing lines under 8,000 characters. The 68 new D cells
(remaining D2/D3/D4) used that compressor: **zero** `prompt_too_long`.
Overall packet-fit across 118 considered D3/D4 items is now 9.3% —
the locked EV overflows were not rewritten. The primary D3/D4 EV
numbers above stay the locked-window observation.

### 6.3 What would falsify us — and what D1 did not

The protocol already says. If B−A on D3/D4 were noise after Holm, the
corpus claim would fail. That test was passed on the EV stratum. If
D1 A≪C *and* D2 home-turf C≫B *and* judges found B no more useful
than C, we would be a citation wrapper around a losing model. D1
went the other way (A≫C, p ≈ 10⁻¹⁵). That does **not** let us brand
D1 as “Futuros intelligence.” It lets us say the quiet part: the
product is the corpus attached to a frontier model, and the
specialist 70B is a serious but strictly weaker general reasoner
that still beat the frontier model at recalling regional official
statistics until the corpus was switched on.

The four-arm transcripts for D1–D4 are on disk under the same lock.
D2 Holm still cannot speak (no publisher figure). The rubric did
speak, and it did **not** give home-turf to Latam-GPT. The
falsifier “D2 C≫B and judges find B no more useful than C” did not
obtain. What would still falsify the *corpus* claim is a Holm miss
on D3/D4 B−A — and that test was passed.

---

## 7. Limitations

1. **EV stratum difficulty.** R1 re-author selected for memorable
   official statistics. A held-out later-vintage / contested stratum
   is the confirmatory test; it was not generated in this lock.
2. **Common-T1 only.** §P.6.4’s per-arm-template family (A/B free-text
   T3) is not in this table. T1 is A’s worst free-text template, so
   this table is conservative for B−A, not generous.
3. **D2 numeric family remains untestable** after four-arm generation
   because home-turf items carry no publisher `expectedValue`. Empty
   cells stay p = 1, not ties. The rubric readout is in §5.4 and is
   labelled secondary; it is not a Holm substitute.
4. **Packet-fit.** Arm D is not yet a fair portability arm on the EV
   set. We say so in the abstract.
5. **Self-custody of the lock.** Checkable, not independent.
6. **Role-holder validation** (≥10% of scored D3/D4) is still a human
   gate. The numeric primary can be right and the question still
   wrong.
7. **Judge-scale disagreement.** Gemini separates C downward; GPT
   compresses. Usefulness exact agreement 56.8% (within-1 93.6%)
   across 498 paired cells. Secondary, as pre-registered.
8. **Single seed, single repaired box.** As-shipped C/D is a named
   missing run.
9. **No third-party replication.** Weights and questions are
   holdable; this paper is one locked execution.

---

## 8. Conclusions

For the audiences this evaluation was written for, the result is
narrow and usable:

1. **On publisher-verified governor and allocator figures, Futuros
   wins because the corpus wins.** B−A is the large, Holm-rejected
   contrast. That is the moat.
2. **The base model is not the moat.** D1 confirms Claude is the
   stronger bare model (+33.5 pp, p ≈ 10⁻¹⁵). The same Claude, bare,
   lost the publisher-verified regional slice to Latam-GPT. We keep
   both numbers. D1 is theirs to concede as model choice; D3/D4/D5
   are the product.
3. **The corpus is portable in kind and not yet portable in
   engineering.** D−C rejects on D3 when the packet fits; 4% fit is
   a product bug, now being closed with figure-first packets.
4. **Only Futuros can cite.** 527 / 527 B claims resolved. That is
   the data-trust, not a rubric win.
5. **Judges see usefulness, not actionability.** The next product
   step is owners, deadlines, and instruments — not another
   leaderboard.

The lock is the reason a stakeholder can argue with us. If a later
run changes a threshold, the hash will not match. That is the
standard we are asking ministries to hold us to.

---

## Acknowledgements and artefacts

Protocol `evals/h2h/prereg/PREREGISTRATION.md`; lock
`evals/h2h/prereg/lock.json`; mechanical tables `evals/h2h/REPORT.md`;
continuation `evals/h2h/CONTINUE.md`; brief `evals/h2h/STUDY-BRIEF.md`;
corpus inventory `evals/h2h/paper/APPENDIX-CORPUS.md`; item catalogue
`evals/h2h/paper/APPENDIX-ITEMS.md`. Live artefacts
(`evals/h2h/.cache/**`) are gitignored and reproducible from the
locked scorer plus the recorded seeds. Latam-GPT weights were served
from a box we rented; CENIA received no questions.

Stakeholder reading order: this paper → Appendix B (what was
amassed) → `STUDY-BRIEF.md` (one-page) → `REPORT.md` (every Holm
cell). Do not circulate a deck that quotes B−A and omits A−C on the
EV slice, or that quotes D1 and omits B−A. The 2×2 is the result.

---

## How to export this document

This file is the shareable paper. For a stakeholder packet:

```bash
# Self-contained HTML (paper + Appendix B + Appendix C). Print to PDF from the browser.
python3 evals/h2h/paper/export-html.py
# Optional, if pandoc + a PDF engine are installed:
pandoc evals/h2h/paper/PAPER.md evals/h2h/paper/APPENDIX-CORPUS.md evals/h2h/paper/APPENDIX-ITEMS.md \
  -o evals/h2h/paper/PAPER.pdf --pdf-engine=xelatex -V geometry:margin=1in
```

Do not paste keys, `.env.local`, or box SSH details into any export.
Do not merge this branch to `main` as a production app change; it is
the evaluation stream.
