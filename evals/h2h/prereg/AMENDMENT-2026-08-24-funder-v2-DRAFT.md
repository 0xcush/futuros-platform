# Amendment — funder-grade confirmatory evaluation (V2)

**Status:** DRAFT — do not lock until custodian and item bank are ready  
**Effective (planned):** 2026-09-XX · **Supersedes:** nothing in V1 lock  
**V1 lock (frozen):** `bcadbbe15a1ba2decefe854a4a493340e1a1a1d4f5f23dd09872390d2f4f345b`  
**Adds:** new strata, confirmatory primary table, human validation, independence controls

**Companion docs:**

- [`CONFIRMATORY-ITEM-SPEC.md`](CONFIRMATORY-ITEM-SPEC.md) — item authoring rules
- [`WITNESS-LETTER-TEMPLATE.md`](WITNESS-LETTER-TEMPLATE.md) — lock custody
- [`ROLE-HOLDER-PANEL.md`](ROLE-HOLDER-PANEL.md) — construct validity panel
- [`../FUNDER-V2-PLAN.md`](../FUNDER-V2-PLAN.md) — full implementation phases

---

## 1. Purpose

Upgrade the Latam-GPT × Futuros head-to-head from an **internally honest beta**
to a **funder-grade confirmatory study** suitable for IDB, CAF, MDB, and ministry
audiences — without rewriting V1 history.

---

## 2. Strata

| Stratum | Items | Role in report |
|---|---|---|
| `v1-replication` | Existing 46 EV + locked D3/D4 job tasks | Appendix: stability check |
| `confirmatory-holdout` | **100 new** publisher-verified D3/D4 (+ 20 abstention) | **Primary funder table** |
| `d6-full` | 40 honesty items | Calibration readout (secondary family) |
| `d1-anchors` | 200 MCQ (unchanged batteries) | Model-choice concession |
| `d2-latamqa` | 200 LatamQA (secondary) | Disclosed secondary only |

Each scored row carries `stratum` metadata after lock-v2.

---

## 3. Primary family (confirmatory-holdout only)

Holm–Bonferroni family size **m = 9** — enumerated contrasts:

| # | Dimension | Contrast | Metric |
|---:|---|---|---|
| 1 | D1 | A−C | accuracy |
| 2 | D3 | B−A | numeric_accuracy |
| 3 | D3 | A−C | numeric_accuracy |
| 4 | D3 | D−C | numeric_accuracy |
| 5 | D3 | B−C | numeric_accuracy |
| 6 | D4 | B−A | numeric_accuracy |
| 7 | D4 | A−C | numeric_accuracy |
| 8 | D4 | D−C | numeric_accuracy |
| 9 | D4 | B−C | numeric_accuracy |

Implementation: `evals/h2h/stats/v2-family.ts` (`V2_CONFIRMATORY_FAMILY`).

**Funder-ready success:** B−A **and** B−C Holm-reject on **both** D3 and D4
(confirmatory stratum only).

D6 uses a **separate 4-test secondary family** — not mixed into the funder primary.

---

## 4. Sample-size justification (D4 B−C)

V1 allocator EV: n = 17, B−C = +47 pp, p = 0.0078, **Holm does not reject**
(V1 family m = 17).

Planning discordance rate ψ ≈ 0.47 (8/17 discordant pairs, V1 prior):

| n | MDE (ψ = 0.47, 80% power) |
|---:|---:|
| 17 | ~46.5 pp |
| 30 | ~35.0 pp |
| 60 | ~25.4 pp |
| 80 | ~22.0 pp |

**Confirmatory target:** ≥ **30 D4 EV items** (≥60 pairs with optional V1 replication
in appendix). Formal table: `bun evals/h2h/v2-power-calc.ts`.

At n = 60, a +47 pp effect clears both McNemar and Holm step 9 (α/9 ≈ 0.0056)
with margin if ψ holds.

---

## 5. Generation gates (blocked until pass)

| Gate | Threshold | Script / doc |
|---|---|---|
| Lock witness | Third-party SHA-256 receipt before spend | [`WITNESS-LETTER-TEMPLATE.md`](WITNESS-LETTER-TEMPLATE.md) |
| Packet pre-flight | ≥ **85%** fit on confirmatory D3/D4 | `bun evals/h2h/packet-preflight.ts` |
| Arm-A floor pilot | ≥40% on 20-item draw; failures **dropped** | [`CONFIRMATORY-ITEM-SPEC.md`](CONFIRMATORY-ITEM-SPEC.md) §4 |
| Role-holder panel | ≥20 items reviewed (secondary) | [`ROLE-HOLDER-PANEL.md`](ROLE-HOLDER-PANEL.md) |
| Judge κ | ≥0.50 on decision_usefulness or rubric stays appendix | Phase 4 |

---

## 6. Arm D

- **D-primary:** 4,096-token ceiling (comparable to V1)
- **D-sensitivity:** 8k–16k labeled secondary (honest upper bound)
- **Figure-first packet** mandatory on confirmatory stratum before C/D generation

---

## 7. Unchanged from V1

- 2×2 ablation arms A/B/C/D
- Unscorable rows dropped and counted — never zero-filled
- Claude never judges
- Optional **third judge family** (default candidate `deepseek/deepseek-chat`;
  Qwen/Llama listed as alternates). Scaffolding only until this amendment
  names one at lock-v2. A Llama judge shares lineage with Latam-GPT and is
  not the default. Quadratic-weighted κ + Bland–Altman are the instrument;
  κ < 0.60 still discards that family's qualitative scores (F-D).
- Box **as-shipped is primary**; **repaired is a labelled sensitivity**. The
  two configurations must never share a Holm cell.
- Tolerance rule on numeric scoring
- Empty D packets dropped (D ≠ C)
- V1 `lock.json` remains historical record — never rewritten

---

## 8. Deliverables

| Artifact | When |
|---|---|
| `lock-v2.json` + witness letter | Before generation |
| `PAPER-V2.md` + `FUNDER-BRIEF-V2.pdf` | After analysis |
| Confirmatory scored JSON | Private until release policy set |
| V1 replication appendix | Same report, labeled exploratory |

---

## 9. Phase 0 checklist (current)

- [x] Draft amendment (this file)
- [x] Confirmatory item spec
- [x] Witness letter template
- [x] Role-holder panel spec
- [x] Packet pre-flight script (`packet-preflight.ts`)
- [x] Power calculation (`v2-power-calc.ts`)
- [x] Confirmatory sampler + quota audit (`questions/confirmatory-sample.ts`)
- [x] As-shipped vs repaired ingest/Holm guard; D6 Youden wiring; judge κ extras
- [ ] Custodian MOU signed
- [ ] Funder alignment call / budget sign-off
- [ ] 120 candidates authored → 100 locked

---

## 10. Sign-off (fill at lock)

| Role | Name | Date |
|---|---|---|
| Methods lead | | |
| Witness org | | |
| Funder partner (optional) | | |

---

*Do not merge to `main` without amendment sign-off. V1 artifacts remain the honest beta record.*
