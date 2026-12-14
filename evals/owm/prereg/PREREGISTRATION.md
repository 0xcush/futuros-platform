# Pre-registration — Open-weight sovereign model selection (OWM)

**Status:** locked — 2026-08-24  
**Date:** 2026-08-24  
**Branch:** `cursor/open-weight-model-select-d076`  
**Parent context:** Separate prereg from Futuros × Latam-GPT h2h (`evals/h2h/`). Reuses the **same frozen question instrument** (`evals/h2h/questions/seed.json`) but scores a different decision: which frontier open-weight base model should anchor Pillar 2 (Modelo Soberano).

This document is written and committed before the first question is answered by any model. Its SHA-256 is computed by `evals/h2h/prereg/lock.ts` (shared lock machinery) and recorded alongside the frozen questions hash.

---

## 1. Objective (locked: D — full stack)

Select a sovereign inference base model by measuring:

1. **Corpus-grounded job accuracy** on the D3/D4 battery (governors + allocators).
2. **Corpus lift** (full Futuros loop minus bare completion).
3. **Provenance** (traceable citations on the corpus arm).
4. **Fine-tune readiness** (static rubric — weights, license, recipes, 2×H100 fit).
5. **Deployability** (static rubric — context, ops, hosting cost envelope).

The deliverable is a **single composite score** per model, ranked for a recommendation memo.

---

## 2. Tier-1 eligibility (locked: strict open-weight)

Models must be **self-hostable open-weight** in principle. API-only models may be screened on OpenRouter but are scored honestly on the fine-tune rubric (Kimi K3 is disclosed as tier-1-unverified at lock).

---

## 3. Arms (locked: full Futuros loop)

| Arm | Description |
|---|---|
| **bare** | Single Messages completion — no tools, no system prompt (h2h arm A analogue). |
| **corpus** | Production `runChat` — full toolset + retrieval (h2h arm B analogue). |

Both arms run per model per item. Routing: OpenRouter Anthropic-native endpoint for screening; Vast sovereign gateway (`SOVEREIGN_INFERENCE_*`) for self-host verification on top candidates.

---

## 4. Composite score (locked formula)

All components are normalised to \([0, 1]\). Corpus lift maps \([-1, 1] \rightarrow [0, 1]\) via \((\text{lift} + 1) / 2\) clipped.

| Component | Weight | Source |
|---|---|---|
| Corpus accuracy (EV slice) | **0.45** | D3/D4 items with exactly one `expectedValue` |
| Corpus lift (EV) | **0.20** | corpus EV acc − bare EV acc |
| Provenance rate | **0.15** | traceable / claims on corpus arm |
| Fine-tune readiness | **0.12** | Static rubric in `evals/owm/models/manifest.ts` |
| Deployability | **0.08** | Static rubric in manifest |

Implementation: `evals/owm/score/composite.ts` — weights are immutable after lock.

**Primary readout:** `rankModels()` descending composite.  
**Secondary:** per-dimension D3 vs D4 breakdown, hallucination rate (per 100 material figures), non-termination rate.

---

## 5. Question battery (locked: full D3/D4)

- **Instrument:** `evals/h2h/questions/seed.json` (same hash as h2h lock when frozen).
- **Filter:** authored `dimension ∈ {D3, D4}`, `homeTurfSlice: false` → **93 items**.
- **EV slice (composite primary):** items with exactly one `expectedValue` → **45 items** (28 D3 + 17 D4 at lock).
- **Pilot (pre-full):** 3 stratified items per model (`evals/owm/battery.ts::pilotItems`) before spend commit.

`questions.json` SHA-256 = `4e62caab734ef7f91029c9e57e9fda6b546e5a4551cd171eb385d891d5b2aea7`

---

## 6. Model slate (locked: five frontier open-weight)

| id | Display | HF id | OR slug (screening) |
|---|---|---|---|
| `llama-3.3-70b` | Meta Llama 3.3 70B Instruct | `meta-llama/Llama-3.3-70B-Instruct` | `meta-llama/llama-3.3-70b-instruct` |
| `nemotron-70b` | NVIDIA Nemotron 70B | `nvidia/Llama-3.1-Nemotron-70B-Instruct` | `nvidia/nemotron-3-super-120b-a12b` (proxy) |
| `kimi-k3` | Moonshot Kimi K3 | API-only at lock | `moonshotai/kimi-k3` |
| `qwen-2.5-72b` | Qwen 2.5 72B Instruct | `Qwen/Qwen2.5-72B-Instruct` | `qwen/qwen-2.5-72b-instruct` |
| `deepseek-v3` | DeepSeek V3 | `deepseek-ai/DeepSeek-V3` | `deepseek/deepseek-chat-v3-0324` |

Fine-tune readiness and deployability scores are frozen in `evals/owm/models/manifest.ts` before generation.

---

## 7. Budget (locked)

1. **Vast (~$185)** — self-host top models on 2×H100; sovereign path first.
2. **OpenRouter (~$112 remainder)** — screening all five + any items Vast cannot serve.

Spend gate: `OWM_ALLOW_SPEND=1` required (mirrors `H2H_ALLOW_SPEND`).

---

## 8. Analysis plan

- Paired comparisons per model (bare vs corpus on identical items).
- Composite ranking is descriptive — no multi-model hypothesis family; this is a selection study, not an superiority trial.
- Items with `groundTruthClass` ∈ {`staff-estimate`, `contested`} excluded from EV primary (same rule as h2h).
- Errors / non-termination: scored as unscorable (`correct: null`); never zero-filled.
- Judges: **not used** — accuracy is mechanical (publisher-verified figures); provenance is mechanical (`verifyGrounding`).

---

## 9. Amendments

Bounded amendments only via a new dated file (`PREREGISTRATION-AMENDMENT-YYYY-MM-DD.md`) with its own hash. Never rewrite this document after lock.
