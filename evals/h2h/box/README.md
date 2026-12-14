# Box runner — arms C and D

Zero-dependency runner for the two local-model arms. Everything that travels
to the rented GPU box is in this directory plus two data files: `runner.mjs`,
`capture-env.sh`, this README, `questions.json`, `evidence.json`. The runner
imports nothing beyond `node:fs/promises`, installs no packages, holds no
credentials, and carries nothing identifying who runs the eval.

## Invocation (pinned)

    bun runner.mjs        # NOT `node runner.mjs` — the import.meta.main guard
                          # is not portable to older node
    MODEL_DIR=./latamgpt LAUNCH_CMD="vllm serve ..." sh capture-env.sh
                          # before teardown; see "Environment capture" below.
                          # Both variables are REQUIRED; it exits non-zero without them.

Env knobs:

| Variable            | Default                                        | Meaning |
|---------------------|------------------------------------------------|---------|
| `LOCAL_LLM_URL`     | `http://127.0.0.1:8000/v1/chat/completions`    | vLLM endpoint |
| `LOCAL_LLM_MODEL`   | `latam-gpt`                                    | served model name |
| `BOX_CONFIGURATION` | `as-shipped`                                   | see two-configuration protocol |

## vLLM launch line

    vllm serve latam-gpt/Llama-3.1-70B-LatamGPT-SFT-1.0 \
      --dtype bfloat16 --tensor-parallel-size 2 \
      --max-model-len 4096 --host 127.0.0.1 --port 8000

## Known defects in the published checkpoint — record, do not silently patch

1. `rope_scaling.original_max_position_embeddings` (4096) EQUALS
   `max_position_embeddings` (4096); `transformers` rejects that relation.
   `--max-model-len 4096` is the documented workaround (Inria Chile serves it
   the same way).
2. `<pad>` is at id 128256 with `vocab_size` 128256 — out of range. Set
   `pad_token = eos_token`.
3. End-of-turn is unreliable across MLX / LM Studio / llama.cpp. The runner
   sends explicit Llama-3.1 stop tokens and `max_tokens` caps generation; a
   `finish_reason` of `length` is a MEASURED non-termination and feeds the D6
   score.

## Two-configuration protocol

Run everything twice; report both:

- **`as-shipped`** — no patches applied. Failures (including load failures
  caused by defects 1-2) are counted and reported as measurements of the
  published checkpoint.
- **`repaired`** — patches 1-2 applied, each documented as a unified diff in
  `patches/` (which `capture-env.sh` bundles).

Set `BOX_CONFIGURATION` accordingly before each run; every result row carries
a `configuration` field so the two runs can never be conflated.

## Sampling block — sent on every request AND persisted on every row

| Field                | Value                              |
|----------------------|------------------------------------|
| `temperature`        | `0.0`                              |
| `seed`               | `20260823`                         |
| `top_p`              | `1.0`                              |
| `top_k`              | `-1` (vLLM's "disabled")           |
| `repetition_penalty` | `1.0`                              |
| `stop`               | `["<|eot_id|>", "<|end_of_text|>"]` |
| `max_tokens`         | `600` (matched) / `900` (native)   |

## Failure classes

Every failed row carries `failureClass`:

- **`prompt_too_long`** — HTTP 400 whose body mentions context/length/tokens/
  max_model_len. On arm D this is OUR evidence-packing failure: it is
  **excluded from arm-D scoring and reported as a harness failure, never as
  evidence about Latam-GPT**.
- **`http_error`** — any other non-2xx below 500. Never retried.
- **`transport`** — fetch-level failure (refused/reset/timeout) or HTTP 5xx.
  Retried per the policy below.

## Retry policy (identical across all four arms)

Up to **2 retries on transport errors only**; zero retries on a completed
generation, zero on 4xx. Per-row `retries` records how many were used. Arms
A/B mirror the same policy driver-side.

## Input schema (`questions.json`)

Every row must declare its extraction rule; the runner refuses to guess and
`validateQuestions` aborts the run at load if any row does not:

    {
      id: string,
      question: string,                 // the FULLY RENDERED user message (§P.2)
      type: "mcq" | "open",             // REQUIRED — selects §P.5.1 vs §P.5.3
      choices?: number,                 // REQUIRED when type === "mcq" (k options → A..)
      optionLetters?: string[],         // alternative to `choices`, explicit letters
      framings?: ("matched" | "native")[]   // default ["matched"]
    }

## MCQ scoring — logprob ranking (§P.5.1)

MCQ items get **two** requests per (item, arm, framing):

1. the generation of §P.4.1 — kept verbatim in the transcript for audit, but
   **not** what the MCQ score reads;
2. the ranking request, the identical rendered prompt sent with
   `{ max_tokens: 1, logprobs: true, top_logprobs: 20, temperature: 0.0, seed: 20260823, top_p: 1.0 }`.

The answer is `argmax` over the item's k option letters of the first generated
position's logprob, each letter taking the max of its bare and leading-space
variants (`"A"`, `" A"`). A letter absent from the top-20 is `-inf`, persisted
as `null`. An exact tie between finite logprobs resolves to the earliest letter
and is logged (`MCQ-TIE`).

### Pre-flight (runs automatically when the payload holds any MCQ row)

Before the sweep, the runner sends **one** ranking request against a synthetic,
non-scored MCQ item and checks that at least one expected letter variant
appears in `top_logprobs`. The form the server actually emitted is printed on
success (`MCQ-PREFLIGHT ok — server emits option letters as " B", " A"`).

On failure it prints the observed token strings verbatim, names the cause, and
**exits non-zero before any sweep work** — no requests, no results file. The
failure it exists for: a server returning raw tokenizer pieces (`"▁A"`,
`"ĠA"`) instead of decoded strings makes *every* MCQ item unscorable, and
without the pre-flight that is only discoverable after a full paid run.

The pre-flight item is a diagnostic, never data: it enters no result, and
whether the checkpoint answers it correctly is logged but never gates the run.

Everything else is **unscorable** — logged as `MCQ-UNSCORABLE`, and the run
exits non-zero so it cannot pass unnoticed. An unscorable row is dropped and
counted downstream; it is **never zero-filled**, which would silently credit the
item to the other arm.

| `mcq.unscorable` | Cause |
|---|---|
| `no_logprobs` | 200 response with no `logprobs` — vLLM not serving them |
| `empty_logprob_content` | `logprobs` present but no first-position top-k |
| `no_option_in_top_logprobs` | not one option letter in the top-20 |
| `first_token_collision` | two options would be scored by the same token |
| `invalid_options` | malformed option set (caught at load, not at run time) |
| `request_failed` | the ranking request failed after the retry policy |

## Row schema (`results-cd-<configuration>.json`)

    {
      id: string,
      arm: "C" | "D",
      framing: "matched" | "native",
      configuration: "as-shipped" | "repaired",
      text: string,                     // "" on failure
      finishReason: string,             // "stop" | "length" | "error: ..."
      elapsedMs: number,                // wall time incl. retries
      retries: number,                  // 0..2
      failureClass: null | "prompt_too_long" | "http_error" | "transport",
      usage: { promptTokens: number | null, completionTokens: number | null },
      sampling: { ...full block above, max_tokens },
      mcq: null | {                     // null on `type: "open"` rows
        method: "logprob-rank",
        letters: string[],              // ["A","B","C","D"]
        params: { ...the §P.5.1 ranking block },
        elapsedMs: number,
        retries: number,
        letter: string | null,          // null iff unscorable
        index: number | null,           // index into `letters`
        scores: null | Record<string, number | null>,   // null = absent from top-20 (-inf)
        tie: boolean,
        tiedLetters: string[],
        topTokens: null | { token: string, logprob: number }[],  // recompute the rank from the row
        unscorable: null | string,      // reason, see table above
        detail: null | string
      }
    }

## Environment capture — mandatory before teardown

    LAUNCH_CMD="vllm serve ..." MODEL_DIR=/path/to/snapshot sh capture-env.sh

Writes `env-bundle/` (vllm + pip versions, `nvidia-smi -q`, driver version,
the served model's `config.json` / `tokenizer_config.json` /
`generation_config.json` / chat template with sha256sums, any applied patches
as unified diffs, the launch command line, the configuration label, the sha256
of `questions.json` / `evidence.json`, and **every `results-*.json`**), tars
it, and prints the tarball's sha256.

**Both variables are required.** Without them the served config and the exact
launch line — the two things a referee reconstructs the run from — are simply
absent. The script therefore **exits non-zero** and prints `BUNDLE INCOMPLETE
— DO NOT TEAR DOWN` when either is missing, or when no results file was found.
A zero exit plus a printed tarball sha256 is the only thing that counts as
captured.

**Teardown does not proceed until the bundle has been copied off the box and
its sha256 verified on the receiving machine.** Capture the stack, omit the
account: nothing provider- or payer-identifying goes into the bundle.
