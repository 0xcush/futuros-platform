# Futuros vs Latam-GPT — ELI5 briefing

**Explain it like I’m briefing a minister or an investor — not a machine-learning engineer.**

August 2026 · locked study + expanded decision-maker battery  
Full numbers: `PAPER-SHOWCASE.md` · full technical paper: `PAPER.md` · every Q&A: `TRANSCRIPT-IO.md`

---

## The one-sentence version

**Futuros is not “a smarter chatbot.”** On the kinds of questions a governor or investor actually asks — with a real official number you can check — **the win comes from Futuros’s regional data and citations**, not from picking Claude over Latam-GPT.

---

## What did we test? (the experiment in plain English)

### Who competed?

We didn’t run “our AI vs their AI” in one unfair click. We ran a **2×2** — four answer systems on purpose:

| | **No extra data** | **+ Futuros evidence** |
|---|---|---|
| **Claude (frontier model)** | **A** — smart model, no files | **B** — **Futuros as shipped** (model + regional corpus + citations) |
| **Latam-GPT (regional 70B)** | **C** — their specialist model alone | **D** — their model given a **short copy** of Futuros’s evidence |

### How to read the scoreboard

| Contrast | What it means |
|---|---|
| **B − A** | Did the **corpus** help? (same brain, with vs without Futuros data) |
| **A − C** | Did **model choice** help? (Claude bare vs Latam-GPT bare) |
| **B − C** | Did **Futuros the product** beat **Latam-GPT the product**? |
| **D − C** | Does a pasted evidence packet help Latam-GPT too? (portability) |

We wrote the questions **before** anyone saw the answers, locked the test, and had **outside judges** (GPT and Gemini — **never Claude**) score quality blind.

### Six kinds of “interview” (D1–D6)

| Code | Plain name | What it asks |
|---|---|---|
| **D1** | General exams | Standard multiple-choice tests (200 Q). Only A vs C — “who’s the better raw reasoner?” |
| **D2** | Regional culture | History, dialect, local context — Latam-GPT’s home turf. No official number; judges score. |
| **D3** | Governors / regulators | “Can a minister act on this?” Laws, authorities, figures. |
| **D4** | Investors / allocators | “Can you price this deal?” Banks, bonds, sovereign risk. |
| **D5** | Show your work | Can the answer **cite a source**? Only Futuros (B) can, by design. |
| **D6** | Honesty | When “I don’t know” is right, does it refuse or invent? |

**Where the business story lives:** D3 and D4.  
**What we were willing to lose:** D1 (smarter base model) and D2 (their regional specialty).

---

## The results (plain English)

### 1. Official figures for ministries & funds — **the corpus wins**

On locked questions with a **publisher-verified number** (World Bank, IMF, etc.):

#### Governors (D3, 28 pairs)

| Comparison | Result | Plain English |
|---|---:|---|
| **B − A** (corpus on) | **+96.4 pp** | Bare Claude usually missed; Futuros usually hit |
| **B − C** (vs Latam-GPT) | **+71.4 pp** | Futuros beat Latam-GPT on the same jobs |
| **A − C** (bare models) | **−25.0 pp** | Bare Latam-GPT beat bare Claude on these numbers |

#### Investors (D4, 17 pairs)

| Comparison | Result | Plain English |
|---|---:|---|
| **B − A** (corpus on) | **+70.6 pp** | Same story: corpus flips misses into hits |
| **B − C** (vs Latam-GPT) | **+47.1 pp** | Large gap; statistically strong p-value, but **not** “Holm-significant” in the full 17-test family (honest caveat) |
| **A − C** (bare models) | **−23.5 pp** | Again: bare Latam-GPT was competitive / ahead |

**Why A−C negative matters:** it proves Futuros’s lead is **not** “we rented a bigger API.” Latam-GPT alone was often **better than Claude alone** at recalling regional figures. Turning the corpus on is what changed the answer.

### 2. Fresh questions (expanded battery) — **the pattern repeats**

We added **90 new** regulator/investor questions from fresh World Bank indicators (not used in the locked set). Only A vs B (Latam-GPT not re-run — reuse policy):

| Slice | Corpus lift (B − A) |
|---|---:|
| Governors (D3) | **+51.1 pp** (n=45) |
| Investors (D4) | **+93.3 pp** (n=45) |

Same story on new data: **corpus on → much higher hit rate**.

### 3. General exams (D1) — **Claude wins; we say so out loud**

| System | Score |
|---|---|
| Claude bare (A) | **74.5%** |
| Latam-GPT bare (C) | **41.0%** |

This gap is real. We **concede** it. It is **model choice**, not the Futuros product claim. Futuros = Claude **plus** the trust-grown corpus.

### 4. Regional culture (D2) — **no numeric crown**

No official answer key → no “percent correct” headline. Blinded judges scored usefulness. Latam-GPT did **not** cleanly “own home turf” on that rubric. Secondary / exploratory — not the product claim.

### 5. Citations (D5) — **only Futuros shows receipts**

Arm B: **99%+** of claims traceable to a corpus citation. A, C, and D cannot emit Futuros citation IDs by design. Fair sentence: **only Futuros can show its work.**

### 6. Blinded judges (secondary) — **usefulness, not the primary score**

Outside models scored answers 0–3 on “would a decision-maker act differently?” On the **expanded** battery alone:

| Arm | GPT usefulness | Gemini usefulness |
|---|---:|---:|
| A (bare Claude) | ~1.9–2.0 | ~2.2 |
| B (Futuros) | ~2.7–2.9 | ~2.9–3.0 |

Judges also liked Futuros more for decision-usefulness — but the **primary** claim is still the **official-number hit rate**, not the vibe scores.

---

## How each system fared (report card)

### Arm A — Bare Claude Sonnet 4.6

| Strength | Weakness |
|---|---|
| Wins general exams (D1) | Often **misses** checkable official figures for LATAM ministries/funds |
| Fluent, structured answers | No citations from the Futuros trust |

**How to analyse A:** Treat it as “frontier model alone.” Great for reasoning; **not** the product you ship for provenance-backed policy numbers.

### Arm B — Futuros (Claude + corpus + tools)

| Strength | Weakness |
|---|---|
| Huge lift on D3/D4 official numbers | Still built on Claude — D1 strength is shared with A |
| Citations / receipts (D5) | Culture (D2) is not what the corpus is for |
| Beats Latam-GPT (B−C) on locked governor EV | Investor B−C is large but Holm-caveated at n=17 |

**How to analyse B:** This **is** the product. Score it on **publisher match + citations**, not on “sounds smart.”

### Arm C — Latam-GPT alone

| Strength | Weakness |
|---|---|
| Stronger than bare Claude on many regional **numbers** | Far behind on general exams (D1) |
| Real regional specialist (not a straw man) | No Futuros-style citation trail |
| Competitive fluency on LATAM topics | Loses product comparison to Futuros (B−C) |

**How to analyse C:** Respect it as a **regional model**. Do **not** dismiss it. The honest story is: C can recall; **B can prove**.

### Arm D — Latam-GPT + evidence packet

| Strength | Weakness |
|---|---|
| Packet can help when it fits | Packet often **didn’t fit** Latam-GPT’s context window on locked EV items (~4% fit) |
| Shows evidence is somewhat portable | Partial packets can increase **confident wrongness** (D6 caution) |

**How to analyse D:** A **portability probe**, not “Futuros-lite.” Engineering limit is part of the result — report it.

---

## How you should analyse the whole study (checklist)

1. **Start with D3/D4 official numbers** — publisher figure, year, series. That’s the decision-maker claim.
2. **Read B−A first** — if corpus-on doesn’t beat corpus-off, there is no product story.
3. **Read A−C next** — if bare Claude already crushed Latam-GPT on those numbers, the corpus claim would be weaker. Here A−C is **negative** — which **strengthens** B−A.
4. **Then B−C** — product vs product. D3 is Holm-yes; D4 is large but Holm-caveated.
5. **Concede D1** — Claude wins exams. Say it before skeptics do.
6. **Treat D2/D5/D6 carefully** — culture = exploratory; citations = architecture; honesty = incomplete.
7. **Judges are secondary** — useful for “does this feel actionable?” Primary = mechanical match to publisher EV.
8. **Expanded battery** — A/B only; don’t invent a Latam-GPT loss there. Use it as **replication of the corpus lift**.

---

## What we will **not** say

- “Futuros is a smarter language model than Latam-GPT.” **Misleading** as a blanket claim; false on bare EV recall.
- “We won home turf (D2).” **Not** a formal primary win.
- “Latam-GPT is bad.” **False** — serious checkpoint, strong regional recall.
- “Arm D proves Futuros-lite.” **Incomplete** — packet fit was the bottleneck.
- “The AI judged itself.” **False** — Claude never judges.

---

## The three numbers to remember

1. **+96 / +71 pp** — corpus lift (B−A) on governor / investor official-number items.  
2. **−25 / −24 pp** — bare Claude **behind** bare Latam-GPT on those same numbers (why B−A is credible).  
3. **74.5% vs 41.0%** — Claude ahead on general exams (D1 concession).

**Product claim = #1.** Credible because of **#2**. Honest because we admit **#3**.

---

## One slide for a ministry

> On checkable official figures for governors and investors, **bare Claude often missed**; **Futuros hit**; the gap is the **regional data trust**, not the API invoice. On general exams Claude wins — we say that out loud. **Ask us to show the citation.**

---

## Where the receipts live

| Artifact | What it is |
|---|---|
| `PAPER-SHOWCASE.md` | Decision-maker scoreboard |
| `PAPER.md` / `REPORT.md` | Full technical tables |
| `TRANSCRIPT-IO.md` | Every question, every arm answer, every judge score |
| `prereg/PREREGISTRATION.md` | What we locked before looking |

_Generated as a stakeholder briefing · regenerate PDF via `bun evals/h2h/paper/export-eli5-pdf.ts`_
