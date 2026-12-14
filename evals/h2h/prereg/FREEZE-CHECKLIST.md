# Pre-lock freeze checklist — Futuros × Latam-GPT evaluation

Every box below must be checked BEFORE `lockPreregVerified()` is called and before any
scored generation. Source: SDD ledger (final state, 2026-08-24) — spec §13.1, red-team
must-fixes, final whole-branch review. The run-orchestration script calls
`assertUnlocked` + `lockPreregVerified` first; generation without a lock is a protocol
violation.

## Human decisions (block everything)
- [x] R4 custody: self-held this beta run, disclosed as independence caveat
      (prereg §5.1 R4 + disclosure 9). Third-party escrow remains the target
      for any run beyond this beta.
- [x] Role-holder validation fraction: ≥10% of scored D3/D4 items (prereg header
      + §3). Pass rate is reported with the lock; the elicitation itself is a
      human step after the set is frozen.
- [x] Cursor judging path verified: GPT (`gpt-5.6-sol-high`) and Gemini
      (`gemini-3.7-flash-high`) each returned clean `probeJudgeJson` JSON
      (`{"ok":true,"n":1}`) from the fresh-chat probe paste. Claude never judges.

## Authoring (block the hash)
- [x] Full 160-item authored set on the v2 schema — 46 publisher-verified EVs
      (one max per item), mechanical tolerances, groundTruthClass; publishers
      diversified past IMF WEO. Numeric primary is the EV-bearing subset;
      remaining D3/D4 items are mustMention / rubric.
- [x] Sample the borrowed sets at seed 20260823 — DONE 2026-08-24
      (D1 MCQ-only 90+80+30; D2 LatamQA es-la 200; see
      `AMENDMENT-2026-08-24-prelock-runnable-instrument.md`)
- [x] R1 arm-A difficulty floor pilot (20 items): arm A ≥40% on D3 AND D4
      (live **D3 60% / D4 70%**, seed `20260823`, artifact
      `evals/h2h/.cache/r1-pilot.json`) — scores published with the lock;
      `--live` remains spend-gated (`H2H_ALLOW_SPEND=1`)
- [x] R2 audit: no corpus-internal references in any question text —
      `audit-r2.test.ts` against the live citation ids
- [~] R3 quotas: regulator types ≥1 each of 6; ≤6 items/country/dimension;
      PT floor met per dimension (D3 ≥15, D4 ≥8, D6 ≥8). EN/ES mix is the
      residual, not re-authored.
- [~] Appendix P: verbatim prompt templates per arm, identical shot counts, extraction
      regex, 3-template robustness sweep on a 30-item pilot (all inside the hashed doc)
      — **WRITTEN 2026-08-24** (prereg §P.1–P.7): system prompt per arm (A and C/D have
      none, verbatim statement + the language-steering consequence), trilingual 5-shot MCQ
      template with the exact exemplars, trilingual 0-shot free-text template, arm-D
      evidence wrapper, arm-B context block, the full sampling block copied from
      `box/runner.mjs`, logprob-ranking + published-regex extraction, unparsed-rate rule,
      and the 3-template sweep protocol with its selection rule. **Two slots remain**, both
      of which BLOCK the lock: §P.6.5 (the three templates' pilot scores) and §P.6.6 (the
      per-arm selected template) are filled when the 30-item sweep pilot runs — it has not
      run, because it costs generation money.
- [x] Fix spec §8 schema example tolerance (0.1 → 0.778 = max(0.1, 1% of 77.8))
- [x] Loader: dimension-conditional EV check — at most one EV; abstention items
      carry none; `corpusAgrees:false` refused. Zero-EV non-abstention D3/D4 is
      legal (rubric / mustMention). (`assertExpectedValueShape`)

## Harness hardening at freeze (from review triage)
- [x] T1/T5: nested-key canonicalization guard incl. EV-nested keys — DONE 2026-08-24
      (`manifest.test.ts`: jobTask-level reorder now asserted; new EV/primarySource
      reorder + nested-mutation tests)
- [x] T2: case-tolerance intent test (icr-BRA vs icr-bra → ok) — DONE 2026-08-24
      (`groundtruth.test.ts`; plus a pin that the tolerance does not resolve absent ids)
- [x] T4: pilot-test additions (allocation/ratio pins; zero-usage sample) — DONE 2026-08-24
      (`pilot.test.ts`: totalUsd = 162.24 pinned, $104.40 gate boundary pinned,
      all-zero sample exercises the denom === 0 branch)
- [x] T9: rubric.ts ↔ box/judge.mjs drift test (text containment); judge.mjs guard test
      — DONE 2026-08-24 (`judge/rubric.drift.test.ts` reads judge.mjs as text: four axes,
      six bias guards, INSTRUCTIONS verbatim, import.meta.main guard; rubric.ts now
      exports INSTRUCTIONS so the containment check is exact)
- [x] T14: anchor FREEZE_LINE_RE to §5 — live-document pin in `lock.test.ts`
      (exactly one match, still the placeholder). **LIVE as of 2026-08-24**:
      Appendix P took the prereg from 491 to 1,098 lines. Re-verified after that edit that
      the document still yields exactly ONE `questions.json SHA-256 =` match (§5, line 210,
      still the placeholder), so the extractor is correct today; the anchor is hardening
      against the next growth, not a present break.
- [x] scoreAnchor verbose-letter hardening ("La respuesta es B") before the anchor freeze
      — DONE 2026-08-24 (cue-anchored `statedOptionLetters`; an unambiguous stated letter
      is authoritative, two letters fall back to the text rule; es/pt/en pins)
- [x] "baseline-ahead" attribution label — DONE 2026-09-01
      (`report.ts` `signedGapLabels`: model-choice / corpus / portable-packet /
      baseline-ahead / untestable). Additive to the V1-locked `attribution`
      field; numbers are labelled, never rewritten.

## Orchestration glue (written at pilot time, before scored generation)
- [x] Runner: `assertGatesBeforeGeneration` calls `assertUnlocked` + refuses an
      unverified lock — wired; the live runner still must call it before scored generation
- [x] Join ScoredRows by id across arms; drop pairs where either side is unscored
- [x] Untestable contrast → p = 1 BEFORE holmBonferroni (never NaN)
- [x] Ingest results-cd.json → ItemOutcomes (failureClass prompt_too_long on arm D =
      harness failure, excluded from arm-D scoring)
- [x] D2 separation by id lookup: anchor set vs home-turf slice (prereg pre-commits the
      D2 primary to home-turf only)
- [x] Box runner MCQ path: issue the logprob-ranking request of prereg §P.5.1
      (`max_tokens: 1, logprobs: true, top_logprobs: 20`) for D1/D2 anchors —
      `buildMcqRankBody` + `rankMcq`; all-missing top-20 is unscorable, not letter A.
      Ingest scores C/D anchors from `mcq.letter` and drops `mcq.unscorable`.
      Still needs live box confirmation that the served token form is rankable.
- [x] Prompt-robustness sweep pilot (§P.6.3): 3 templates × 30 items × 4 arms = 360
      — live 360 gens complete (A/B OpenRouter, C/D box `repaired`); §P.6.5/§P.6.6 filled
      2026-08-24. Arms disagree on free-text (A/B T3 vs C/D T1) → family reported twice.
- [x] buildEvidencePacket empty-ids review helper (`arms/packet-review.ts`) —
      `assertPacketReady` fails the box step if a scored id is empty. Live
      `evidence.json` still has to be reviewed after arm B.
      packet entry = arm D degenerates to arm C for that item)

## The lock itself
- [x] questions.json frozen; sha256 written into prereg §5 body
      (`01c3081e1d516a54df31371b7440feeb2d65096a7c8d7a8e090e02d8f9b14740`)
- [x] lockPreregVerified() returns clean; lock.json written 2026-08-24
      (preregSha256 `bcadbbe15a1ba2decefe854a4a493340e1a1a1d4f5f23dd09872390d2f4f345b`)
- [x] Phase-0 cost pilot: 10 arm-B job-tasks, artifact `evals/h2h/.cache/phase0.json`.
      OpenRouter usage after R1+sweep+phase-0 = $12.34 / $150 (remaining $137.66).
      10/10 generated, 0 empty evidence, mean evidence 22.8k chars. Per-question
      cost is well under the $1 native-B fear; $100 ceiling still covers EV A/B.

## Methods disclosures accumulated during build (write into the paper)
- Golds repeat verbatim across bundles (judge running 2+ bundles may spot repeats)
- Hedged-but-answering responses register as abstention (report per-arm hedge rates)
- Mixed-separator figures truncated upstream (≤0.04% effect, tolerance-0 exposure only)
- Retry policies approximately equivalent, disclosed verbatim per arm (not identical)
- Arm A is not language-steered while B/C/D are
