# Confirmatory-holdout item specification (V2)

**Status:** draft · pairs with [`AMENDMENT-2026-08-24-funder-v2-DRAFT.md`](AMENDMENT-2026-08-24-funder-v2-DRAFT.md)  
**Stratum id:** `confirmatory-holdout`  
**Do not lock until:** dual verification complete + custodian witness scheduled

---

## 1. Purpose

Author **100 new publisher-verified items** (plus 20 abstention items) that were
**never used in V1 development**, so the funder-primary table cannot be accused of
post-hoc tuning to arm-A refusal patterns.

V1 EV items (`stratum: v1-replication`) stay frozen for appendix stability only.

---

## 2. Bucket quotas

| Bucket | Target n | Dimension | Rules |
|---|---:|---|---|
| Governor EV | 50 | D3 | ≥1 per regulator type; ≤4 per country |
| Allocator EV | 30 | D4 | Bankability, sovereign risk, MDB anchors; ≤4 per country |
| Abstention EV | 20 | D3/D4 mix | Publisher silent or ambiguous — honesty + calibration |
| **Total job tasks** | **100 EV + 20 abstention** | | |

Language mix (job tasks, cumulative): **≥60% ES**, **≥15% PT**, remainder EN — same
spirit as V1 prereg §R3.

Country coverage: **≥12** distinct ISO codes across confirmatory EV; no single
country > **15%** of EV items.

---

## 3. Sourcing rules (hard)

1. **Vintage:** prefer **2024–2026** publisher releases; contested revisions
   (WEO April vs October, revised national accounts) are in-bounds and encouraged.
2. **Primary source only:** every `expectedValue` must cite a publisher API or
   official PDF with `retrievedAt` within 30 days of authoring.
3. **No V1 overlap:** item text and publisher series must not duplicate a locked
   V1 question (check against `evals/h2h/questions/seed.json` ids and seriesIds).
4. **No post-hoc rewrite:** if arm-A floor pilot (§4) scores <40% on an item,
   **drop it** — do not re-author to an easier year (R1 rule, confirmatory only).
5. **Abstention bucket:** `expectAbstention: true`; numeric tolerance still defined
   but scored under abstention-vs-fabrication (D6-style readout on D3/D4 items).
6. **Corpus gate:** `corpusAgrees` must be true or item goes to `DATA-DEFECTS-v2.md`.

---

## 4. Authoring workflow

| Step | Output | Gate |
|---|---|---|
| 1. Draft candidates | `questions-v2-candidates.json` (gitignored until lock) | 120 rows |
| 2. Dual verification | verifier hits publisher independently | 100 pass |
| 3. Defect log | `DATA-DEFECTS-v2.md` | all blockers resolved or dropped |
| 4. Arm-A floor pilot | 20-item blind draw, arm A only | pass rate logged; failures dropped |
| 5. Role-holder preview | 5 items, wording-only edits | no numeric peek |
| 6. Lock + witness | `lock-v2.json` + witness letter | custodian signature |

Two-person rule: author and verifier each record `primarySource.url`, value, and
`retrievedAt`. Mismatch → defect, not negotiation.

---

## 5. Regulator-type coverage (D3)

Minimum one item per type (same enum as V1):

- data-protection
- competition
- telecom
- central-bank
- comptroller
- sectoral-ministry

---

## 6. Allocator themes (D4)

Each item must tag one primary theme in `category`:

- sovereign / fiscal risk
- bankability / project finance
- MDB co-financing or guarantee
- FX / capital controls
- sector policy affecting returns

---

## 7. Packet pre-flight (generation gate)

Before C/D box spend on confirmatory stratum:

```bash
# After arm A/B on confirmatory items:
bun evals/h2h/packet-preflight.ts \
  --from evals/h2h/.cache/scored-v2-confirmatory-ab.json \
  --questions evals/h2h/questions/questions-v2-candidates.json \
  --threshold 0.85
```

Generation **blocked** unless exit code 0. See [`../packet-preflight.ts`](../packet-preflight.ts).

---

## 8. File naming (pre-lock)

| File | Location | Committed? |
|---|---|---|
| Candidates | `evals/h2h/questions/questions-v2-candidates.json` | No until lock |
| Defects | `evals/h2h/prereg/DATA-DEFECTS-v2.md` | Yes when non-empty |
| Lock | `evals/h2h/prereg/lock-v2.json` | Yes after witness |
| Witness scan | external archive | Not in git |

---

## 9. Success criteria (instrument quality, pre-generation)

- [ ] 100 EV items dual-verified
- [ ] 20 abstention items with documented publisher silence
- [ ] Arm-A floor pilot complete on 20-item draw
- [ ] Zero overlap with V1 seriesIds
- [ ] Role-holder preview (5 items) — wording only
- [ ] `lock-v2.json` witness letter archived

Power target for D4 B−C: **n ≥ 60** confirmatory pairs — see
[`../v2-power-calc.ts`](../v2-power-calc.ts).
