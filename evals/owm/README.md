# Open-weight model selection (OWM)

Pre-registered study to rank five frontier open-weight models for Pillar 2 (Modelo Soberano). Separate from the Futuros × Latam-GPT h2h (`evals/h2h/`).

## Locked design (2026-08-24)

| Choice | Value |
|---|---|
| Objective | Full stack (corpus + product + deployability) |
| Tier | Strict open-weight / self-hostable |
| Corpus mode | Full Futuros `runChat` loop |
| Battery | Full D3/D4 (93 items; 38 official EV primary after h2h exclusion) |
| Models | Llama 3.3 70B, Nemotron 70B, Kimi K3, Qwen 2.5 72B, DeepSeek V3 |
| Budget | **OpenRouter only** (amendment 2026-08-24: see `prereg/PREREGISTRATION-AMENDMENT-2026-08-24.md`) |
| Output | Single composite score (`evals/owm/score/composite.ts`) |

## Quick start

```bash
# Unit tests
bun test evals/owm

# Pilot (3 items × 5 models × 2 arms) via OpenRouter
OWM_ALLOW_SPEND=1 bun evals/owm/run.ts --pilot --route openrouter

# Full battery — all five models via OpenRouter
OWM_ALLOW_SPEND=1 bun evals/owm/run.ts --route openrouter

# One model (parallel workers: pass --model per process; cache is file-locked)
OWM_ALLOW_SPEND=1 bun evals/owm/run.ts --model llama-3.3-70b --route openrouter

# Recompute ranking from cache
bun evals/owm/run.ts --score-only

# Detailed breakdown for REPORT.md
bun evals/owm/analyze.ts
```

## Files

| Path | Role |
|---|---|
| `prereg/PREREGISTRATION.md` | Frozen study design |
| `prereg/PREREGISTRATION-AMENDMENT-2026-08-24.md` | OpenRouter-only execution |
| `prereg/PREREGISTRATION-AMENDMENT-2026-08-25.md` | h2h-aligned analysis plan |
| `models/manifest.ts` | Five-model slate + static rubrics |
| `arms/run.ts` | bare + corpus drivers per model |
| `battery.ts` | D3/D4 filter + pilot stratification |
| `score/composite.ts` | Weighted composite + ranking (secondary selection summary) |
| `report.ts` | h2h-aligned primary metrics + REPORT.md formatter |
| `analyze.ts` | Detailed breakdown → `analysis.json` + `REPORT.md` |
| `.cache/runs.json` | Generation artifacts (gitignored) |
| `historical/REPORT-2026-08-25.md` | August 2026 screening memo (historical; not a current recommendation) |

A re-run requires `OWM_ALLOW_SPEND=1` and is an orchestrator decision.

## Execution note (2026-08-24)

This study ran **OpenRouter-only** per user decision. Deployability and fine-tune readiness use static rubrics from `manifest.ts`; no live sovereign gateway runs were performed for OWM.
