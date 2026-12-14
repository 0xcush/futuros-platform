# Futuros

Futuros is an open, cited data layer for 25 Latin American countries across 10 sectors, with an assistant that will not state a number without a source.

Every figure in the corpus carries a citation id. The build fails if a number in a claim surface (country blocks and the overview) is rendered without one. The assistant checks its own answer against the same citations before it replies.

## What it does

- **Static single-page app** (Vite, React, TanStack Router). Country pages, an atlas, and a methodology page.
- **Public API**, versioned at `/api/v1/` and described by OpenAPI 3.1 (`public/api/v1/openapi.json`). JSON, CSV, SDMX-CSV, and XLSX. See [docs/dev/public-api.md](docs/dev/public-api.md).
- **MCP server** at `/api/mcp`, so an external agent can read the same cited corpus and run the same deterministic compute tools. See [docs/dev/mcp.md](docs/dev/mcp.md).
- **Grounded chat** at `/api/chat`: a model loop with corpus tools, citation checks, and a quarantine for web text.

All four read the same baked indicator files in `public/data/parameter-cache/` (260 files at the time of writing). There is no query database behind the data. The functions in `api/` handle chat, MCP, authentication, alerts, and similar server work.

## Architecture

```mermaid
flowchart LR
  S["Source adapters<br/>scripts/sources/"] --> P["Parameter cache + citations<br/>public/data/"]
  P --> G["Prebuild gates<br/>scripts/check-*.ts"]
  G --> A["Static API<br/>public/api/v1/"]
  G --> W["Web app<br/>src/"]
  P --> C["Chat tool loop<br/>server/chat/"]
  A --> M["MCP server<br/>api/mcp.ts"]
  C --> V["Citation check<br/>one correction round"]
```

The chat loop in `server/chat/` has these parts:

- **Provider seam** (`provider.ts`): OpenRouter, Anthropic direct, or a self-hosted gateway behind the same Messages-style call.
- **Tool rounds** (`handler.ts`, `tools*.ts`): the model calls corpus tools. It stops on `end_turn` or after a fixed number of rounds.
- **Citation check** (`faithfulness.ts`): quoted values are compared with the tool results. A hallucinated citation triggers one correction round.
- **Quarantine** (`quarantine.ts`): text from web search or fetched pages is sanitized and fenced. It cannot carry a corpus citation or a protocol block.
- **Compute with provenance** (`compute.ts`): derived numbers (growth, ranking, correlation, gaps) come from a fixed set of operations. Each result lists its input cells, their citation ids, and the formula.

## The provenance contract

The build enforces three rules.

1. Every rendered number is wrapped in `<Traced/>`. `scripts/check-traced.ts` fails the build on a raw numeric formatter in the claim surfaces. Run it alone with `bun run check:traced`.
2. Every citation id resolves to a record. `scripts/check-parameter-cache-citations.ts` and `scripts/check-citations.ts` check this.
3. No value comes from a source that may not be redistributed. A source whose registry entry sets `license.redistribute` to `false` is cite-only. `scripts/check-frontier-provenance.ts` fails the build if a baked value names such a source, if a value has no citation, or if it is marked synthesised, simulated, or modelled. The schema is in `scripts/sources/registry/schema.ts`.

The API bake has its own gate: `scripts/check-api.ts` fails the build if the served files drift from the corpus.

## Evaluation

`evals/h2h` holds a pre-registered head-to-head study. It is a 2x2 design:

| | No evidence | With Futuros evidence |
|---|---|---|
| Claude Sonnet 4.6 | A | B (the shipped product) |
| Latam-GPT 70B | C | D (truncated evidence packet) |

- Six dimensions (D1 to D6), declared before the run. The freeze record is `evals/h2h/prereg/lock.json` (prereg SHA-256 `bcadbbe1...f345b`).
- Holm-Bonferroni correction over a 17-test primary family (`evals/h2h/paper/PAPER.md`).
- Blinded judges are GPT-4o and Gemini 2.5 Flash. Claude never judges (`evals/h2h/REPORT.md`).
- Rows that cannot be scored are dropped and counted, never filled with zero. 707 rows were scored and 10 were dropped (`evals/h2h/REPORT.md`).

Results, as stated in `evals/h2h/REPORT.md`:

- **Corpus lift.** Claude with the corpus beats Claude without it by 96.4 points on D3 (n=28) and 70.6 points on D4 (n=17). Holm rejects D3 B-A, D3 B-C, D3 D-C, and D4 B-A.
- **Model choice.** On D1 (200 general-knowledge items, A vs C), bare Claude leads bare Latam-GPT. The study attributes that gap to the model, not the corpus.
- **Bare Claude loses D3 and D4.** A-C is -25 and -23.5 percentage points on D3 and D4. This is direction only: neither contrast passes Holm (`evals/h2h/paper/PAPER.md` §5.2).
- **Traceability.** Of 1,059 claims in arm B, 1,051 are traceable to a citation.

Limits you should know:

- **Packet-fit is low.** Arm D gets a truncated evidence packet. It fit Latam-GPT's 4,096-token window for 4% of items in the locked evidence window. Across all 118 D3 and D4 items considered after the figure-first fix, it is 9.3%. The D-C results hold where the packet fit and say little where it did not.
- **Raw generations are not shipped.** The tables in `REPORT.md` rebuild only from a paid re-run of the models. The scorer, questions, and lock file are in the repo.
- Read `evals/h2h/paper/PAPER.md` for scope, accounting, and what would falsify the result.

## Quick start

```
bun install
bun run dev        # http://localhost:5173
```

The site and its data are static. An empty `.env.local` is a valid setup. Copy `env.example` to `.env.local` to turn on server features. All are optional and fail closed when unset:

- `OPENROUTER_API_KEY` or `ANTHROPIC_API_KEY`, plus `CHAT_ENABLED=true`, for the chat.
- `MCP_ENABLED=true` for the MCP endpoint.
- `VOYAGE_API_KEY` for semantic search and rerank. Without it, search is keyword-only.
- `EXA_API_KEY` for the chat's last-resort web fallback.
- `KV_REST_API_URL` and `KV_REST_API_TOKEN` (or the `UPSTASH_REDIS_REST_*` pair) for rate limits and stores.
- `DATABASE_URL` and `BETTER_AUTH_SECRET` for accounts.

Useful commands:

```
bun run build            # tsc, prebuild gates, vite build
bun run check:traced     # the <Traced/> gate alone
bun run check:api        # API bake vs corpus
bun test                 # unit tests
```

Self-hosting notes are in [docs/dev/self-hosting.md](docs/dev/self-hosting.md).

## Repository layout

| Path | Contents |
|---|---|
| `src/` | The web app: routes, components, i18n |
| `server/` | Server logic: chat, MCP, auth, alerts, rate limits |
| `api/` | Serverless function entry points (one file per route) |
| `scripts/` | Source adapters, bakes, and the prebuild gates |
| `public/data/` | The baked corpus, including `parameter-cache/` |
| `public/api/v1/` | The static public API |
| `evals/` | The head-to-head study (`evals/h2h`) |
| `docs/` | The documentation site (Spanish, with English and Portuguese copies) |

## Data licences

Each source has a registry entry with its licence and a `redistribute` flag (`scripts/sources/registry/`). Values from sources that may not be redistributed are never baked. Source pages and licence notes are in `docs/plataforma/fuentes.md`.

## Contributing

Open an issue before a large change. A change must pass `bun run build`, which runs the gates above. Do not add a number to the interface without a citation. Do not commit secrets or `.env` files.

The code is licensed under Apache-2.0 (see `LICENSE`). Data keeps the licence of its source.
