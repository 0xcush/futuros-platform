# Futuros vs Latam-GPT — the plain-English version

**Explain it like I'm briefing a minister, not a machine-learning engineer.**

24 August 2026 · locked study · full technical paper:
[`PAPER.md`](PAPER.md) · numbers: [`REPORT.md`](../REPORT.md)

---

## The one-sentence version

**Futuros is not “a smarter chatbot.”** On the kinds of questions a governor or
investor actually asks — with a real official number you can check — **the win
comes from Futuros’s regional data and citations**, not from picking Claude over
Latam-GPT. Latam-GPT is still a serious model; on general exams Claude wins,
and on raw recall of regional stats Latam-GPT sometimes beat Claude *until* we
turned the corpus on.

---

## What did we actually compare?

Not “our AI vs their AI” in one click. That would be unfair and meaningless.

We ran a **2×2 test** — four versions of the answer, on purpose:

| | **No extra data** | **+ Futuros evidence** |
|---|---|---|
| **Claude (frontier model)** | **A** — “smart model, no files” | **B** — **Futuros as shipped** (model + regional corpus + citations) |
| **Latam-GPT (regional 70B)** | **C** — their specialist model alone | **D** — their model given a **short copy** of Futuros’s evidence |

Then we ask: *where did the gap come from?*

- If **B beats A** → the **corpus** (our product) did the work.
- If **A beats C** → **model choice** did the work (bigger model wins).
- If **B beats C** → **Futuros the product** beats **Latam-GPT the product**.
- If **D beats C** → the **evidence packet** helps their model too (portability).

We wrote the questions **before** anyone saw the answers, locked the test, and
had **outside judges** (GPT and Gemini — never Claude) score quality blind.

---

## What are D1–D6? (six kinds of test)

Think of six different job interviews. Each item is only one interview type.

| Code | Plain name | In one line |
|---|---|---|
| **D1** | **General exams** | Standard multiple-choice tests (200 questions). **Only A vs C** — we’re asking “who’s the better raw reasoner?” |
| **D2** | **Regional culture** | Latin American history, dialect, local context — Latam-GPT’s home turf. **No official number to grade**; judges read answers instead. |
| **D3** | **Governors / regulators** | “Can a minister act on this?” — laws, authorities, figures. **28 questions** have a checkable official number. |
| **D4** | **Investors / allocators** | “Can you price this deal?” — banks, bonds, sovereign risk. **17 questions** have a checkable official number. |
| **D5** | **Show your work** | Can the answer **cite a source**? Only Futuros (arm B) can do this by design. |
| **D6** | **Honesty** | When the right move is “I don’t know,” does it refuse or make things up? |

**Where the business story lives:** **D3 and D4** (official figures).  
**What we were willing to lose:** **D1** (smarter base model) and **D2** (their regional specialty).  
**Architecture, not a fair fight:** **D5** (citations). **D6** (calibration).

---

## What happened? (results in plain English)

### 1. On official figures (D3 + D4) — **the corpus wins**

For questions where we know the right number from the publisher (World Bank,
IMF, etc.):

- **Bare Claude often got the number wrong.**
- **Futuros (Claude + corpus) usually got it right.**
- The jump is huge: roughly **+96 points** on governor items and **+71 points**
  on investor items (percent correct, matched pairs).
- **Bare Latam-GPT was actually better than bare Claude** at recalling some of
  these regional stats. That’s important: it means Futuros’s lead is **not**
  “we bought a bigger API.” It’s “we attached a corpus and the answer changed.”

**Bottom line for a stakeholder:** If the question has a publisher, a year, and
a series ID, **Futuros is the system that can put that on the table.** Latam-GPT
without the packet doesn’t cite; Latam-GPT **with** a truncated packet improves
(D3) but still isn’t the full product.

### 2. On general exams (D1) — **Claude wins; we say so openly**

200 standard questions, A vs C only:

| | Score |
|---|---|
| Claude bare | **74.5%** |
| Latam-GPT bare | **41.0%** |

That gap is **real and statistically solid**. We **concede** it: on general
reasoning tests, the frontier model wins. **That is not the Futuros product
claim.** Futuros is Claude *plus* the trust-grown corpus. D1 is the honesty
tax we pay so D3/D4 are believable.

### 3. On regional culture (D2) — **no numeric winner; judges didn’t crown Latam-GPT**

32 home-turf questions, all four arms. There’s no single official answer key,
so we don’t run the same “percent correct” test. Independent judges scored
answers 0–3 on usefulness, etc.

- **Latam-GPT did not “take home turf”** on this rubric (especially Gemini
  scores C well below A/B).
- **Turning on the corpus did not magically fix culture questions** — and it
  shouldn’t; that’s not what the corpus is for.

We label this **secondary / exploratory**, not a formal “we beat them on D2”
headline.

### 4. Citations (D5) — **only Futuros can show receipts**

Arm B: **99%+ of claims traceable** to a source in the corpus. Arms A, C, and D
**cannot** emit Futuros citation IDs — that’s a product design choice, not a
cheating score. The fair sentence is: **only Futuros can show its work.**

### 5. Honesty (D6) — **inconclusive; one warning sign**

We don’t oversell this slice. One pattern worth watching: giving Latam-GPT a
**partial** evidence packet may make it **more confident and wrong**, not more
careful. That’s a calibration issue, not a victory lap.

---

## The 2×2 in a picture (words only)

```
                    Latam-GPT alone (C)     Latam-GPT + packet (D)
Claude alone (A)         model vs model              (not run on D1)
Futuros (B)              product vs product          portability test
```

**The story we defend:** B fixes what A misses on minister/investor numbers.
**The story we concede:** A beats C on exams. **The story we don’t tell:** “We’re
smarter on everything.” **The story we don’t tell either:** “Latam-GPT owns
Latin America.”

---

## What we will **not** say (even if a slide deck wants us to)

- “Futuros is a smarter language model than Latam-GPT.” **False** on the EV
  slice in the bare condition; **misleading** as a blanket statement.
- “We won home turf (D2).” **Not supported** as a formal primary; judges don’t
  give Latam-GPT the crown.
- “Latam-GPT is bad.” **False.** ~41% on a hard 200-question battery; strong
  regional recall; serious checkpoint.
- “Arm D proves Futuros-lite beats them.” **Incomplete.** The evidence packet
  only fit Latam-GPT’s window **4% of the time** on the locked official-number
  set — an engineering limit we report, not hide.
- “The AI judged itself.” **False.** Claude never judges; GPT + Gemini did,
  blinded.

---

## FAQ

**Who is Latam-GPT?**  
CENIA’s Llama-3.1-70B fine-tuned for Latin America — a real regional
specialist, not a straw man.

**Who is Futuros?**  
Claude Sonnet 4.6 plus a **consent-traced regional corpus** with citations —
a decision system for people who need provenance, not just fluency.

**What’s the single slide for a ministry?**  
> On checkable official figures for governors and investors, **bare Claude
> missed**; **Futuros hit**; the gap is the **corpus**, not the API invoice.
> On general exams Claude wins — we say that out loud. **Ask us to show the
> citation.**

**Where are the receipts for skeptics?**  
Lock hash, question list, and full tables: [`PREREGISTRATION.md`](../prereg/PREREGISTRATION.md),
[`REPORT.md`](../REPORT.md), [`PAPER.md`](PAPER.md). Draft PR #677; not merged
to production `main`. **Funder roadmap:** [`FUNDER-V2-PLAN.md`](../FUNDER-V2-PLAN.md)
· [`FUNDER-ONEPAGER.md`](../FUNDER-ONEPAGER.md).

**What’s still missing for a “final” study?**  
Human role-holder review on a sample of questions, a held-out harder number
set, per-template robustness, third-party lock custody. The **D1–D4 comparison
for this lock is complete**; what remains is hardening, not filling empty cells.

---

## If you remember only three numbers

1. **+96% / +71%** — corpus lift (B−A) on governor / investor items with
   official answers.  
2. **−25% / −24%** — bare Claude **behind** bare Latam-GPT on those same
   numbers (why B−A is credible).  
3. **74.5% vs 41.0%** — Claude ahead on general exams (D1 concession).

Everything else is nuance. The product claim is **number 1**, honest because of
**number 2**, credible because we admit **number 3**.
