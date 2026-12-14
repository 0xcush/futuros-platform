# Data assistant — `/api/chat`

"Ask the data" — a grounded, cited chat over the entire Futuros corpus. One box,
no persona gate: the question reveals the stakeholder frame (a CAF analyst asks
about financing instruments, a journalist asks for a deserción figure with a
source, a vice-minister's advisor asks Chile's position on AI governance), and
each gets an answer in their own register, **every figure traced to its source**.

## Why tool-use over RAG

The corpus is structured JSON where every figure already carries a `citation_id`
(`public/data/**`). So instead of embedding-and-paraphrasing, the model runs
**tools over the structured data** and a hard rule binds every number in the
answer to a tool result + its `[[cite:id]]` token — the same citation format the
parameter-cache narratives use, so the SPA renders chips with the existing
`CitationChip` → `SourceTrace` drawer. That traceability is the differentiator
over "just ask ChatGPT": answers you can forward to a minister's office.

## Architecture

```
Browser (src/components/chat, src/store/chatStore)
   │  POST /api/chat  (messages + lang + page context)
   ▼
Serverless function (api/chat.ts)      ← prod: Vercel Node.js runtime
Vite dev middleware (server/chat/dev-middleware.ts)  ← dev: `bun run dev`
   │  both call →
   ▼
runChat() (server/chat/handler.ts)     ← agent loop, SSE out
   ├─ buildSystemPrompt()  (prompt.ts)   cached prefix + catalog
   ├─ CHAT_TOOLS           (tools*.ts)   core + catalog + action + external tools
   └─ DataSource           (data.ts)     Fetch (prod) | Fs (dev)
        └─ public/data/**.json           SAME static files the SPA ships
```

The agent loop: stream a turn → if the model called tools, execute them against
the static corpus, append results, stream the next turn → repeat until
`end_turn` (max 6 rounds; 9 in Deep Briefing mode). Citations gathered across
tool calls are flushed to the client over the SSE `citations` event *before* the
answer text, so chips resolve as the answer renders.

### Request contract

`POST /api/chat` — **same-origin** (the SPA's own fetch); there is no CORS on this
endpoint, so it is not a cross-origin public API. JSON body:

| field        | type / clamp                                     | default  |
|--------------|--------------------------------------------------|----------|
| `messages`   | `{role:'user'\|'assistant', content}[]` — last **12** turns kept, **2000** chars/message | required |
| `lang`       | `'es' \| 'en' \| 'pt'`                            | `'es'`   |
| `context`    | `{ route?, country? (ISO3), parameter? (slug) }` | `{}`     |
| `mode`       | `'brief' \| 'full' \| 'briefing'` — see **Answer tiers** | `'full'` |
| `corpusOnly` | `boolean` — withhold the external web tools      | `false`  |
| `model`      | allowlisted OpenRouter answer slug (see `models.ts`) — forces OpenRouter, overrides sovereign | provider default |
| `generation_id` | opaque join key for the private question/turn logs ↔ PostHog `chat_query` | minted client-side |

**Answer tiers (`mode`).** The thorough answer is the **default**: the first
response already carries the regulatory frame, the money read and the
improvement close. There is no Expand control in the product UI.

| mode | what it is | output cap | enforced ingredients |
|------|-----------|-----------|----------------------|
| `full` *(default)* | thorough first-shot answer, ~350-600 words | 8192 tok | regulation + money read + pilots |
| `brief` | explicit short tier, ~120-220 words (API-only in the product) | 4096 tok | the pilots closing only |
| `briefing` | Deep Briefing, board-ready long-form deliverable (9 rounds). **API-only** in the product UI — the composer Briefing button was replaced by the model selector. | 16384 tok | regulation + money read + pilots |

The brief deliberately drops the regulatory frame and the money read: enforcing
them is what inflates a brief, and the investment enforcement is also what used
to push an off-topic markets-screener figure into every substantive answer.
**Grading is unaffected by mode** — `done.enrichment` still reports the true
status of every ingredient, so telemetry stays comparable across tiers; only the
enforceable `missing` list narrows (`ENFORCED_BY_MODE`, `completeness.ts`).

Wire compatibility: the retired `'normal'` value is accepted and normalized to
`'full'` (full IS the product default), and `'expand'` is accepted as an alias of
`'full'`. Explicit `'brief'` stays on the wire.

Guards: request body is size-capped (**128 KB** → `bad_request`); **20 requests /
min / IP** (`clientIp`, trusted headers only), briefing charged ~3×; over the
limit → a `rate_limited` error event **with a `Retry-After` header**. Errors are
delivered as SSE `error` events on **HTTP 200** (a curl client must parse the
event stream, not the status code).

### SSE wire format

Named events, JSON payloads (see `types.ts`). Emitted in order; `text` streams
incrementally; the stream always ends with `done` (or a terminal `error`):

| event        | payload                     | meaning                                        |
|--------------|-----------------------------|------------------------------------------------|
| `provider`   | `{ name, sovereign }`       | active inference provider (badged before text) |
| `text`       | `{ d }`                     | answer text delta                              |
| `reset_text` | `{}`                        | discard text streamed this round (was preamble)|
| `tool`       | `{ name, detail, found }`   | a tool ran (UI trail; `found` = what it returned) |
| `citations`  | `{ items: ChatCitation[] }` | register these for chip resolve                |
| `revising`   | `{ unverified_ids }`        | discarding the live answer to self-correct     |
| `enriching`  | `{ missing }`               | appending missing required ingredient(s) — keep the base answer, additions arrive as `text` |
| `verify`     | `{ claims, traceable, … }`  | per-answer grounding/trust badge               |
| `followups`  | `{ items: string[] }`       | suggested next questions (Haiku)               |
| `gap`        | `{ id, country?, pillar?, empty, persisted }` | the corpus came back empty and a data-gap ticket was filed |
| `done`       | `{ usage, mode, expandable?, truncated?, enrichment? }` | turn complete (+ completeness telemetry) |
| `error`      | `{ code, message }`         | terminal error (see codes below)               |

**Error codes:** `not_configured` (no provider key), `rate_limited` (429-shaped,
carries `Retry-After`), `bad_request` (malformed / oversized body), `upstream`
(provider 4xx/5xx), `declined` (model refusal), `internal`. All arrive as an SSE
`error` event on HTTP 200. There is no `timeout` error code: the loop's ~100 s
budget elapsing finalizes whatever already streamed as a `truncated` answer with
a clean `done`, never an error.

**Client disconnect:** closing the tab cancels the SSE stream, which aborts the
in-flight model turn and every remaining round/tool/follow-up (`AbortController`
threaded through `runChat`) — a closed client stops burning tokens immediately.

### Two models, by design

The **answer** runs on Sonnet (`CHAT_MODEL`, default `claude-sonnet-4-6`) —
citation discipline is where fidelity pays. The **follow-up suggestions** run on
Haiku (`followups.ts`): a throwaway generation task with no grounding
requirement, so the cheap model is the right tool. Expensive model where it
matters, cheap model where it doesn't. Follow-ups are best-effort — any failure
yields none and never blocks the answer.

### Answers are forwardable artifacts (client)

The whole point is that a cited answer propagates inside a ministry or IFI. The
client (`src/components/chat/AnswerActions.tsx`, `src/lib/chat-export.ts`) turns
each answer into:

- a **sources footer** — the distinct citations it used, clickable into the
  SourceTrace drawer;
- **Copy** (clean prose) and **Copy as briefing** (inline numbered refs `[1]` +
  a numbered sources list — the speechwriter / analyst path);
- **Sources CSV** download (spreadsheet appendix; zero-dep, opens in Excel);
- **Share** — encodes the Q&A + its citations into a URL
  (`/atlas#ask=<token>`); opening it rehydrates the exact answer with chips
  resolved (`chat-export.ts` encode/decode, `ChatLauncher` hydration);
- **Feedback** (👍/👎) persisted to `localStorage` to seed the eval set;
- **Follow-up chips** to keep exploring.

`Cmd/Ctrl+K` toggles the panel; the in-progress conversation persists to
`sessionStorage` so a refresh doesn't lose it.

## Tools (`tools.ts`)

| tool                  | returns (compact slice, citation_id on every figure)               |
|-----------------------|--------------------------------------------------------------------|
| `get_parameter_data`  | cited narrative + indicators + governance + correlations           |
| `compare_countries`   | one parameter's indicators across 2–8 countries                    |
| `get_news`            | curated recent news (id doubles as citation_id)                    |
| `get_regional_pulse`  | regional aggregate, leader/laggard, movers, **source contradictions** |
| `find_pilots`         | pilot portfolio search by country/parameter/text                   |
| `get_pilot`           | one pilot's design sheet (economics, bankability, risks)           |

Two assets make this better than generic data-chat: `get_regional_pulse` surfaces
**`contradictions.json`** ("ojo: las fuentes discrepan") instead of smoothing
conflicts, and the trilingual baked narratives answer in es/en/pt for free.

Unknown country/parameter → a structured `is_error` tool result, so the model
self-corrects instead of hallucinating.

### Catalog-driven access — every other dataset (`datasets.ts` + `tools-generic.ts`)

The six tools above are ergonomic shortcuts for the param×country core. The rest
of the corpus (personas, cases, AI-governance, the frontier-technology corpus —
97 cited indicators per country across ten domains, plus its domain map, its
"what does not exist" verdicts and its source/licence cards, elections,
constitutional moments, financing instruments,
positions, signals, the `markets-screener` investment panel — 29 curated
macro/investment indicators per country, the "can they afford it" layer of the
full-picture money read — and the `regulation-icr` composite that ranks all 25
countries by regulatory coverage) is reached through two **generic,
registry-driven** tools so a new dataset needs **zero new tool code**:

| tool            | returns                                                              |
|-----------------|---------------------------------------------------------------------|
| `search_corpus` | cross-dataset discovery → hits with `dataset_id` + `ref` to fetch    |
| `get_dataset`   | compact cited records for any `dataset_id` in the ## Datasets catalog |

The single source of truth is **`datasets.ts`** — one `DatasetSpec` per dataset
declares its addressing (`cell` / `byCountry` / `bySlug` / `index`), a `project`
fn (→ compact slice + citations), an index `match` filter, and the `searchText`
to embed. `prompt.ts` renders the spec list into the system-prompt `## Datasets`
catalog; `scripts/check-catalog.ts` (a prebuild gate) validates every spec
against disk and emits `public/data/catalog.json`.

**To add a dataset:** append one `DatasetSpec` to `DATASETS` and run
`bun run check:catalog`. It is then catalogued, fetchable, and (once
`build:search-index` runs) semantically searchable — no other edits.

**Regulation is addressable by SUBJECT, not just by cell** (ACT-19). Two specs
sit alongside the per-cell `regulation` lookup:

| dataset | what it serves |
|---|---|
| `regulation-instruments` | the flat catalog of all **2,257** instruments (`regulation/_instruments.json`): title, `reference` (the law number), authority, enactment date, status, summary, source URL, `citation_id` — filterable by country / pillar / type / status / id / free-text `query`, and `searchable` so `search_corpus` reaches a law by topic |
| `regulation-provisions` | the **articles themselves** (`regulation/provisions/<ISO>.json`): number, label, text, sliced by pillar. Today that is the 25 constitutions (Constitute Project, CC-BY, 7,225 provisions); every other source publishes title + reference only, so those instruments report `provisions: 0` and the prompt forbids inferring an article number |

Both are classed `regulation` for completeness grading but are deliberately NOT
in `DATA_CORE_DATASETS`: like the per-cell lookup they are lookups, and a bare
legal answer must never be graded "substantive" and fenced with pilots.
`synthetic: true` survives projection so the 169 illustrative tracker scenarios
can never be named as existing law.

> **Bake backlog:** `regulation-instruments` has **zero** entries in the baked
> `search-index.json` until a re-bake (`VOYAGE_API_KEY=... bun run
> build:search-index`). It is index-mode + `searchable`, so the **lexical/BM25
> arm walks it live** and `search_corpus` covers it today; the re-bake only adds
> the semantic arm. `check-search-index --warn` reports the drift.

`search_corpus` is a **hybrid + reranked** pipeline: it merges vector-cosine
recall (over the baked `search-index.json`) with keyword exactness into a wide
candidate pool, then a Voyage **cross-encoder reranker** (`rerank-2.5-lite`,
multilingual) reorders the pool and takes the top-k (`mode: "hybrid+rerank"`).
Every stage degrades gracefully — no index → keyword; no rerank → prior order;
no Voyage key → keyword only — so it works with zero extra config. (Research:
retrieval is the dominant driver of attribution quality; reranking hybrid
candidates is the highest-leverage lever.)

### External fallback — last resort (`tools-external.ts`)

When the corpus genuinely lacks an on-topic answer, two tools reach the open web:

| tool         | returns                                                        |
|--------------|---------------------------------------------------------------|
| `web_search` | Exa neural results (reuses `EXA_API_KEY`) as external sources  |
| `fetch_url`  | readable text from one http(s) URL (SSRF-guarded, size/time-capped) |

**Provenance is firewalled.** External citation ids are namespaced `web-…` and
flagged `external:true`; the prompt forbids using them for corpus facts (or vice
versa), and the SPA renders `web-…` chips with a distinct "external source"
badge (`CitationChip` → `.cite-ref--external`). Without `EXA_API_KEY`,
`web_search` returns an "unavailable" note and the chat declines instead — never
a hard failure.

`fetch_url` is **SSRF-hardened** (`server/http/ssrf.ts`): it RESOLVES the target
host and rejects any loopback/private/link-local/CGNAT/ULA/metadata address —
catching a public name that resolves to an internal IP (DNS rebind) — and follows
redirects **manually**, re-validating every hop's host, so a `302 →
169.254.169.254` cannot reach cloud metadata. Response is content-type-filtered
and size/time-capped.

## Grounding rules (`prompt.ts`)

The system prompt enforces: (1) every figure comes from a tool result; (2) each
figure carries its exact `[[cite:id]]`; (3) no data → say "no tenemos ese dato",
never fill from general knowledge; (4) surface contradictions; (5) mention
vintage years; (6) claims about named people are high-stakes; (7) every figure
shown must be **relevant**, not merely available. Off-corpus questions are
declined in one sentence.

### Reason before retrieving (`## Reason before you retrieve`)

The prompt makes the model stop and think before it fetches: understand the
question, **name the likely binding constraint** (for a capability question the
answer is usually the physical or institutional bottleneck, not the headline
indicator), look at the corpus for exactly that, then reason, then answer.

That thinking has a private space. In any turn that **ends in tool calls** the
model may open with a short ` ```futuros:reasoning ` fence; those turns are
already wiped client-side (`reset_text`), and `stripReasoningFence` (`clarify.ts`)
removes the fence unconditionally from the terminal answer as well, including an
unterminated one left by a `max_tokens` cut. Shaping runs BEFORE grounding
verification, so what is verified, graded and shipped is one string.

### Clarify-back: up to three questions (`## Ask before guessing`)

The model may ask **1-3** questions before answering, and only when the question
is genuinely ambiguous or complex; a simple lookup never gets one. Questions are
clarifying (*which of these?*) or **specifying** (*let the user narrow scope*),
and a specifying question legitimately carries no options.

`normalizeClarifyFence` (`clarify.ts`) canonicalizes every fence before it ships:
`questions[]` always holds the ordered list, `question`/`options` mirror the first
option-bearing question so a client that only understands the legacy single-question
shape still renders chips, and a fence whose questions are ALL free-text becomes
plain numbered markdown (the legacy renderer drops an option-less spec, which
would ship an empty bubble). An unparseable fence is dropped entirely.

### Strict relevance (`## Evidence selection`)

Availability is not relevance. A pillar cell carries up to ~22 indicators and
used to be returned whole and unordered, so answers led with the biggest number
in the cell (GitHub developers, 2.86M, on a question about sovereign compute in
Mexico whose real constraint was the electrical grid).

`get_parameter_data` and `compare_countries` now take **`focus`**: the words
describing what the question is actually about. `rankIndicators` (`tools.ts`)
scores each indicator by accent-folded token overlap over label + id + unit and
returns the top 8 in full, with everything else listed by id and label under
`indicators_set_aside` plus a `relevance_note`. Ranking is advisory and never
destructive: nothing disappears, every id stays discoverable for `compute`, and a
focus phrase that matches nothing leaves the cell in corpus order.

### The pilots answer THEIR problem, not the pillar (`ACT-25`)

`recommend_action` takes **`problem`** (the user's own words) and `find_pilots`
ranks on **`query`** instead of the old bare `includes()` (which returned zero
for any natural-language need). Problem fit outweighs pillar membership, and
`find_pilots` weights terms by IDF over the scoped set so a generic word
("datos") cannot outrank the question. Both tools report the honest half too:
`unmatched_terms` / `problem_unmatched_terms` name the parts of the problem NO
pilot covers, and the prompt requires stating that gap rather than presenting the
least-wrong design as a fit. Measured on the corpus: `recommend_action MEX ×
innovacion-soberania-tecnologica` returns the indigenous-language tutor with no
problem, and the sovereign-cloud design with the minister's.

### The answer contract — full-picture questions

Answer length scales with substance: a lookup or definitional question gets 1-3
sentences; a **full-picture question** (how a country or the region is doing on
a topic, in ANY language) gets the structured answer below. The **default
first-shot** (`mode:'full'`) is ~350-600 words and carries every MANDATORY
ingredient; an explicit `brief` is ~120-220 words (verdict, the 2-4 indicators
that settle it, the constraint read and the closing). Thorough stays inside the
live footprint (25 countries + LATAM, 10 ejes, 260 cited cells): GDB, GIRAI and
ILIA scores are not ingested, and the prompt forbids a ~9,000-source claim.
The same contract applies in the Deep Briefing (`## Answer depth` blocks in
`prompt.ts`):

1. **Verdict + indicators** — BLUF sentence, 3–6 cited key figures (table when
   3+), the driver/trend/gap-to-leader read.
2. **Regulatory frame** — 1–2 principal instruments from the `regulation` cell
   (title, year, status, each `[[cite:id]]`'d) + the cell's `framework_status`;
   an empty cell is stated as a finding.
3. **The money read** — the pillar's own spend metric plus 2–3 affordability
   anchors from `markets-screener` (fiscal balance, debt, investment/FDI), cited.
4. **What works** — one precedent from `cases` with outcome + replicability.
5. **Who moves it** — the named office-holder(s) who control the lever, from
   `recommend_action` or the `personas` directory, with their tailored ask. An
   answer to "so what do we do?" with no named human in it is incomplete.
6. **The improvement close** — never skipped (below).

**Retrieval floor, batched in two rounds**: round one fires
`get_parameter_data(focus)` + the cell that measures the constraint the model
named (`frontier-country`, with `domain=`, for compute, energy siting,
nuclear, biotech, quantum, space or patents) + , on the
default thorough tier, `get_dataset regulation` + `markets-screener` + `cases`; round two
`recommend_action(problem)` (for the closing) + any `compute` + at most one
optional-ingredient call. Regional variant:
`get_regional_pulse`/`compare_countries` + `regulation-icr` + screener, then
`find_pilots(query)`. Simple lookups stay at 1–3 calls — never inflated.

**Non-droppable closing (`## Close with action`)**: every full-picture answer
(and any substantive indicator/pillar/country answer) ends with one line on how
to MOVE the number plus a ```` ```futuros:pilots ```` fence naming 1-3 best-fit
pilot slugs taken from `find_pilots`/`recommend_action` results (never
invented). Block order is fixed — prose+cites, optional viz, optional deep-link,
pilots LAST — and if output runs long the model drops the viz and deep-link,
never the cited figures and never the close. The SPA renders the fence as linked
pilot cards (`ChatPilots.tsx`), validating every slug against
`public/data/pilots/_index.json` — a hallucinated slug is silently dropped.
Skipped on clarify turns, declines, no-data answers, and pilot/action questions.

### Output hygiene (server-side)

The prompt's style and citation rules are backed by deterministic cleanup of the
wire text, so a model slip never reaches the client:

- **Dash sanitizer** (`server/chat/sanitize.ts`): strips dash-as-punctuation
  (em/en dashes, spaced double or single hyphens used as clause breaks) from
  answer text, applied to each streamed delta and again at finalization.
  Hyphens inside numeric ranges and negative numbers pass through untouched.
- **Truncation tail-tidy:** an answer cut at the output-token ceiling or the
  wall clock gets its tail cleaned before shipping: a dangling ```` ``` ````
  fence and a partial `[[cite:` fragment are stripped, a partial table row is
  dropped, and a mid-sentence fragment is trimmed back to the last complete
  sentence. The answer then ships flagged `truncated` on `done`.
- **Reasoning + clarify shaping** (`clarify.ts`): the private
  ` ```futuros:reasoning ` fence is stripped from the terminal answer and the
  ` ```futuros:clarify ` fence is canonicalized (or rendered as prose when every
  question is free-text) BEFORE grounding runs, so verification, grading and the
  shipped text are the same string. Both re-stream via `reset_text` when they
  changed what already went out.
- **Grounding-correction wall-clock guard:** the hallucinated-citation rewrite
  round only fires with ~30 s of wall-clock headroom remaining, so a late
  correction can never eat the terminal `done`.
- **Truncated-rewrite salvage:** if that rewrite comes back degenerate (empty,
  a bare acknowledgment, no better grounded, or cut short by the budget), the
  completed prior draft is restored with each invalid `[[cite:id]]` replaced by
  the visible `[?]` marker (viz-JSON `"cite"` fields are removed instead, the
  datapoint keeps its value) and ships un-truncated. A correction can never
  leave the user with less than the draft it replaced, and a silent strip can
  never dress an uncited figure as cleaner than the rejected draft. Ids a prior
  assistant turn already cited are licensed via `collectHistoryCiteIds` and are
  never marked.

## Completeness enforcement (`completeness.ts` + handler)

The contract above is prompt-side; `completeness.ts` makes it ENFORCED —
deterministically, with zero answer-language matching (detection keys on
`[[cite:id]]` tokens, `futuros:*` fences, and server-side provenance: tool
names, dataset ids, registry labels — so it works for a question asked in
Dutch or Kreyòl exactly as for es/en/pt).

- **Detector** — `createTracker()` + `recordToolOutcome()` classify every
  executed tool call and every citation id it returned by tool/dataset of
  origin (never by citation-id prefix); spend-labeled indicator ids count as
  investment evidence wherever they came from. `assessCompleteness()` then
  grades the terminal answer: is it *substantive* (≥2 distinct cited ids, one
  of the four core data tools ran — `get_parameter_data`, `compare_countries`,
  `get_regional_pulse`, `compute`, never a bare entity lookup — a dominant
  pillar derivable from tool inputs, no clarify fence, not refused), and is each
  enforced ingredient — **regulation**, **investment**, **pilots** — `cited`,
  `retrieved_uncited`, `missing`, or genuinely `n/a`. `n/a` means there is no
  retrieval path left (every regulation call came back empty; or the
  `markets-screener` came back empty for this country *and* no financing/spend
  id was returned *and* the pillar has no governed spend metric). A call that
  ERRORED is never recorded, so an outage grades `missing` and gets retried —
  never `n/a`.
- **Correction round** — a substantive answer with enforceable gaps gets ONE
  **append-only** continuation with tools re-enabled: the accepted answer is
  preserved VERBATIM as the base, an `enriching` SSE event tells the client to
  keep it, and the corrective turn asks for ONLY the missing additions (exact
  tool calls named). The delta streams nowhere until validated — an empty,
  acknowledgment-like (`isAckLike`), or base-duplicating (`duplicatesBase`)
  delta is discarded and the base ships untouched. Env-gated by
  `CHAT_COMPLETENESS_CORRECTION` (default **on**; set `off`, `0`, `false` or
  `no` — trimmed, case-insensitive — to disable, any other value leaves it on),
  capped at one per request, and it only fires with ≥2 rounds and ~30 s of
  wall-clock headroom so it can never eat the terminal `done`. An upstream
  failure DURING the continuation never costs the user the answer: the loop
  fails over if another provider is configured, and otherwise restores the base
  answer and finalizes normally.
- **Pilots fallback (always on)** — if the shipped answer is substantive but
  carries no valid pilots close, the handler synthesizes a slugs-only
  ```` ```futuros:pilots ```` block (`synthesizePilotsBlock`) from slugs a
  pilots tool actually returned — running `find_pilots`/`recommend_action`
  server-side against the baked corpus if none did (milliseconds, no model
  call) — and appends it as a normal `text` delta. Slugs-only by design: the
  client renders localized lead/why defaults, so the server never writes
  user-language prose.
- **Telemetry** — the terminal `done` event carries an `enrichment` payload
  (`SseDoneEnrichment`): `substantive`, per-ingredient statuses, `pilots:
  "model" | "synthesized" | "missing" | "n/a"`, `corrected` (the correction
  round ran), and the discretionary ingredient classes (cases, personas,
  elections, …) as cited/retrieved/absent — observability first; clients may
  ignore it.

## The wall-clock budget — ONE decision, all consumers

Wall clock is the scarcest resource in the loop, and three features want it: the
grounding self-correction, the completeness enrichment, and the web-research
round. Left uncoordinated a late web call silently eats the correction floor and
ships an answer that merely LOOKS verified, so the envelope is fixed in one place
(`handler.ts § THE BUDGET DECISION`) and everything derives from it:

| knob | value | why |
|---|---|---|
| `maxDuration` (`api/chat.ts`) | 120 s | platform ceiling |
| `OVERALL_BUDGET_MS` | 100 s | loop stops and finalizes; ~20 s reserved for verify + follow-ups |
| `CORRECTION_FLOOR_MS` | 30 s (35 s briefing) | grounding rewrite AND completeness enrichment both require this much left |
| `WEB_TOOL_FLOOR_MS` | **60 s** | = 20 s max external-tool timeout + ~10 s for the turn that reads it + the 30 s correction floor |

Below `WEB_TOOL_FLOOR_MS` an external tool is **refused** with a structured
result the model routes around ("answer from the corpus you already have, and if
the corpus genuinely lacks it, name the primary source that would close the
gap") — it is never allowed to cannibalise verification. In practice a web round
is requested in round 2 at ~85 s remaining, so the gate passes exactly when it
should: early, once.

**What pays for the new spend:** the brief default. Its answers are ~120-220
words instead of ~600, its output ceiling is 4096 instead of 8192, and it
enforces only the pilots closing, so the two-round regulation + money-read
continuation does not run at all. Net wall clock for a default answer goes DOWN
even with a reasoning pass and a possible web round; `full` and `briefing` keep
exactly the previous envelope.

## Automatic data-gap tickets (`server/backlog/gaps.ts` + `api/backlog.ts`)

"No tenemos ese dato" used to be honest and **ephemeral**: the request ended, the
signal died, and the same hole was rediscovered by the next person. The detection
signal already existed and was thrown away — `tracker.returnedEmpty` is a TRUE
corpus-empty set (the handler never records an `is_error` outcome, so an outage
cannot masquerade as "the corpus has nothing").

- `detectGap()` turns it into a deduplicated ticket: the question, the target
  (country/pillar the tracker derived), the route, and the tool keys that came
  back empty. The dedupe id keys on the **shape** of the gap, not the wording, so
  two people asking the same hole in different languages increment one ticket.
  `search_corpus` / `resolve_metric` / the web tools are excluded: an empty
  search is bad phrasing as often as a real hole.
- **Candidate sources are never invented.** They are only external (`web-…`)
  URLs a tool actually returned in the same turn — the model's own web round IS
  the ingestion shortlist. With no web round the ticket carries no sources.
- `recordGap()` writes to Upstash (`HINCRBY` the counter, `RPUSH` the ticket on
  its first sighting), timeout-raced at 1.5 s and wrapped so a store failure can
  never cost the user an answer. Unconfigured → a bounded in-memory ring and an
  honest `persisted:false`, the `api/intake.ts` pattern.
- The turn also emits a `gap` SSE event before `done`, and `GET /api/backlog`
  (read-only, rate-limited) serves the deduplicated backlog with hit counts for
  the public surface. Env: `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`.

## Provider: sovereign > OpenRouter > Anthropic (`provider.ts`)

The agent loop is written in the **Anthropic Messages API** (system +
`cache_control` + `tool_use`). It runs unchanged against three routes, chosen
by env in `provider.ts` (first match wins):

| env set | route | default answer model |
|---|---|---|
| `SOVEREIGN_INFERENCE_URL` + `SOVEREIGN_INFERENCE_KEY` | a self-hosted / in-region gateway that speaks the Messages API (vLLM, TGI, LiteLLM) | `SOVEREIGN_INFERENCE_MODEL` (else `local-model`) |
| `OPENROUTER_API_KEY` | `https://openrouter.ai/api` (OpenRouter's **Anthropic-native** endpoint) | `anthropic/claude-sonnet-4.6` |
| `ANTHROPIC_API_KEY` | `api.anthropic.com` directly | `claude-sonnet-4-6` |
| none of the three | no route | `not_configured` event |

The **sovereign** branch is the Pillar 2 data-sovereignty path: the SAME SDK,
loop, prompt caching, and tools pointed at an open-weight endpoint the
operator controls, so queries and corpus context never leave that host. Only
the `baseURL` changes. It is a built and tested switch, not the production
default: unless the operator sets the sovereign env pair, inference runs on
OpenRouter or Anthropic. The `provider` SSE event badges the active route
(`activeProviderInfo()`: id, label, `sovereign`, plus `inRegion` when the
operator declares `SOVEREIGN_INFERENCE_REGION`), so the UI always names where
inference ran.

OpenRouter's Anthropic endpoint passes `system` + `cache_control` straight
through, so prompt caching and tool-use work unchanged: we only re-point the
SDK `baseURL`, send the OpenRouter key, add OpenRouter's attribution headers,
and use its `anthropic/<slug>` model namespace. The typed errors
(`Anthropic.RateLimitError`/`APIError`) still fire on HTTP 4xx/5xx on every
route. One known gap: follow-up suggestions use Anthropic structured outputs
(`output_config`), which OpenRouter's passthrough may not honor; follow-ups
are best-effort, so they degrade to none rather than breaking the answer.

### Ordered failover: `providerChain()`

`providerChain()` returns the primary (the same sovereign > OpenRouter >
Anthropic precedence) followed by EVERY other configured provider as a
fallback. With one key set the chain has length 1 and behavior is unchanged;
adding a second provider key turns on transparent failover with no other
edit. This is wired in prod: `api/chat.ts` gates "is chat configured" on the
chain and passes it into `runChat`, and the loop in `handler.ts` consumes it.

### Composer model selector: `providerChainForRequest(model)`

The chat UI can send an allowlisted OpenRouter slug in `model`
(`server/chat/models.ts`). `providerChainForRequest()` then returns a
**single OpenRouter provider** pinned to that answer model — this **overrides
sovereign** for that request and skips Anthropic-direct failover (wrong model
namespace). Follow-ups stay on Haiku. Invalid / missing `model` → normal
`providerChain()`. Without `OPENROUTER_API_KEY` the selection is ignored.
On an upstream failure mid-loop (connect/TTFB timeout, auth error, provider
5xx) the handler swaps to the next provider in the chain, re-emits the
`provider` event so the badge names the host that actually answered, and
retries the current round without consuming retrieval budget. `CHAT_MODEL` /
`CHAT_FOLLOWUP_MODEL` bind to the PRIMARY only: a cross-provider override
would carry the wrong model namespace to a fallback. Covered by
`server/chat/handler-failover.test.ts`.

## Model selection — Sonnet vs Haiku

Default Sonnet (`claude-sonnet-4-6` / `anthropic/claude-sonnet-4.6`). The value
here is grounding discipline — attaching the right `citation_id` to every figure
and surfacing contradictions — which Haiku does less reliably. For cost-sensitive,
high-volume deployments where questions are simple single-country lookups, set
`CHAT_MODEL` to a Haiku id (`claude-haiku-4-5` direct, `anthropic/claude-haiku-4.5`
via OpenRouter) to trade some synthesis quality for ~5× lower cost and latency.
The full agentic loop (tool selection + grounded synthesis) runs on one model; we
don't split models mid-conversation because that invalidates the prompt cache.

## Caching

The system prompt + catalog + tool schemas form the cached prefix
(`cache_control` on the system block caches tools + system together). It's
byte-stable across requests — volatile per-request context (language, current
page) travels in the latest user turn, never in the system prompt. Within one
request, every tool round reuses the round-1 prefix; across requests, the prefix
hits cache within the 5-minute TTL. Verify with `usage.cache_read_input_tokens`.

## Operations

- **Dev:** set `OPENROUTER_API_KEY` (or `ANTHROPIC_API_KEY`) in `.env.local`,
  then `bun run dev` (Bun auto-loads `.env.local` into `process.env`). The Vite
  plugin serves `/api/chat` from `public/data` on disk.
- **Prod:** Vercel runs `api/chat.ts` on the **Node.js runtime** (Edge is
  unsupported — the Anthropic SDK references node:fs/node:path). It uses the
  Web-standard handler shape (`(Request) => Response` with a ReadableStream
  body) so Vercel streams the SSE natively — the classic Node `(req,res)` Lambda
  buffers the response and won't stream. Set `OPENROUTER_API_KEY` (or
  `ANTHROPIC_API_KEY`) as a (non-`VITE_`) environment variable; the corpus is
  fetched from the deployment's own origin (already CDN-cached).
- **Typecheck the backend:** `bun run typecheck:server` (the SPA `tsc -b` only
  covers `src/`).
- **Rate limiting:** shared `rateLimit` (`server/http/rate-limit.ts`) —
  20 req/min/IP, keyed on the trusted `clientIp` (never the forgeable leftmost
  `x-forwarded-for`), briefing charged ~3×. In-memory + self-sweeping by default
  (bounded, never leaks); cross-instance when `KV_REST_API_*` / `UPSTASH_REDIS_REST_*`
  is set, degrading to in-memory on any store error. Over the limit → a
  `rate_limited` event with `Retry-After`.
- **Body cap:** the request body is size-limited (128 KB) via `readJsonLimited`
  before parsing, in both the Vercel function and the dev middleware.
- **Cost guardrails:** ≤6 tool rounds (9 briefing; the grounding-correction
  and completeness-enrichment continuations share this cap, never extend it),
  ≤8192 output tokens (16384 briefing; sized for cited tables + viz + pilots
  blocks), ≤12 history turns, 2000 chars/message, and an overall ~100 s loop
  budget (under the function's 120 s `maxDuration`, ~20 s reserved for
  verify/follow-ups) that finalizes the streamed partial as a `truncated`
  answer with a clean terminal `done` rather than a silent platform kill.
  All enforced server-side in `parseChatRequest` / `runChat`.

## Evals — run before any prompt/model/tool change ships

A single hallucinated figure shown to the wrong stakeholder costs more than the
feature earns. Three complementary harnesses guard this. The first two drive
the **real** agent loop against the **real** corpus; the third grades the
retriever in isolation. All three skip cleanly (exit 0) without their required
key (a chat key for the first two, `VOYAGE_API_KEY` for the third), so none
produces a false CI failure when unconfigured.

- **`bun run eval:chat`** (`scripts/chat-eval.ts`) — *grounding behavior*: the
  right tool was used, the answer carries ≥1 `[[cite:id]]`, every cited id
  actually resolves to a citation a tool returned (no invented ids), off-topic /
  out-of-corpus questions are declined without fabricated cites. Also grades the
  **answer-depth contract**: full-picture questions hit the retrieval floor
  (`usedTools`) and end with a ```` ```futuros:pilots ```` close
  (`emitsPilots`), simple lookups stay lean (`maxToolCalls`), definitional
  answers never get a pilots close (`notEmitsPilots`), and `done.enrichment`
  telemetry matches expectations (`enrichment`).

- **`bun run eval:faithfulness`** (`scripts/chat-faithfulness.ts`) — *claim-level
  faithfulness*: a resolvable id is necessary but not sufficient — the model can
  attach a real id to a claim the source doesn't support ("citation
  hallucination"). This eval captures the **exact** tool outputs the model saw
  (via the eval-only `RunChatDeps.onTool` hook), decomposes each answer into
  cited claims (`server/chat/faithfulness.ts → extractClaims`, unit-tested), and
  grades each one SUPPORTED / PARTIAL / UNSUPPORTED with a **few-shot LLM judge**
  (`judgeClaims`). Reports attribution precision + uncited-figure count; fails
  below `CHAT_FAITH_MIN` (default 0.85) or >1 unsupported claim. Use a stronger
  judge with `CHAT_JUDGE_MODEL=…` (defaults to the cheap follow-up model). This is
  the metric the frontier grounded systems optimize (RAGAS faithfulness /
  attribution precision); the pure extraction + scoring is covered by
  `bun test server/chat`.

- **`bun run eval:retrieval`** (`scripts/eval-retrieval.ts`), *retrieval
  quality*: grades the semantic index (`public/data/search-index.json`) with no
  answer model in the loop. For each labeled case in
  `scripts/retrieval-cases.ts` it embeds the query once, ranks the whole index
  with the same cosine math as the runtime search
  (`server/chat/retrieval-score.ts`), and records the rank of the first hit
  satisfying the case's expectation; the report is **recall@1/3/5/10 and MRR**,
  overall and per category. It also scores **abstention**: out-of-corpus
  negative cases must keep their top score below the runtime floor
  (`search.ts`), and a floor sweep prints the positive-survival vs
  negative-rejection tradeoff so the floor value is justified, not assumed.
  `--compare A.json B.json` A/Bs two indexes (the proof artifact for a
  contextual re-bake); `--rerank` measures the Voyage reranker's delta. Needs
  only `VOYAGE_API_KEY`, so it is fast and cheap enough to run on every index
  re-bake.
