---
title: The assistant (chat)
description: The Futuros chat assistant — the reasoning pattern, the thorough first-shot answer, up to three specifying questions, grounding rules, the deterministic tool suite, the blue/gold split between corpus and external source, grounded maps and charts, the law-and-articles snapshot, the automatic data-gap ticket, deterministic grounding verification with bounded self-correction, the trust badge, the provider chain with transparent failover and sovereign mode, and badged external search as a last resort.
---

# The assistant (chat)

The Futuros assistant is not a chatbot that "knows things". It is a reasoning layer over the verified corpus: **every figure it states comes from a tool result, tied to its citation**, never from the model's memory. That discipline is what sets it apart from a generic assistant, and what makes it usable by a regulator or an investor. It is available **across the entire platform** (the launcher lives in the root layout, on any page); surfaces like [/sala](https://futuros.xyz/sala?lang=en) pass it questions with context via their "go deeper in chat" cards. It embodies [Pillar 2 — Sovereign Model](../pilares/modelo-soberano): the moat is not the base weights, it is the corpus with provenance and the grounding discipline.

## The reasoning pattern {#el-patron-de-razonamiento}

The assistant does not fire tools at its first reading of the question. The order is explicit: **think about the question → look at the corpus → research online if needed → ask if the question is ambiguous → reason → then answer.** The sentence that drove this design, in the call it came from, was *"it has to stop for a minute and reason"*: the failure it corrects is not answering wrongly, it is answering fast with the first figure retrieval returned.

That order is also what makes the sections below cohere: the specifying question arrives **before** the tool budget is spent, and strict relevance is applied **when choosing** which corpus figure deserves to enter the answer, not when laying it out.

## Answer depth: thorough on the first response {#profundidad-de-la-respuesta-brief-por-defecto-expand-despues}

There are three tiers, and **the one served by default is the complete answer**:

| `mode` | What it is | Tool rounds | Output tokens |
|---|---|---|---|
| `full` | **The default.** The complete first-shot answer: verdict, indicators, regulatory frame, financing read, precedent, who moves the lever, and the improvement close. This used to be what the Expand control bought. | 6 | 8,192 |
| `brief` | The short executive brief. Still available on the API if a client sends `mode:"brief"`; the product UI no longer serves it or offers a control to expand it. | 6 | 4,096 |
| `briefing` | Deep Briefing: a long, board-ready deliverable with seven fixed sections. | 9 | 16,384 |

`full` is the default mode. `expand` and the retired `normal` value are accepted as aliases of `full`. The country selected on the atlas **travels with the visitor**: someone who picks BRA and then opens chat from `/`, `/governance/*` or `/mercados` is still asking about Brazil, unless the path or `?c=` names a different country, or Sala asks for the whole region (`?c=LATAM`). Server-side, the country bias **stands down on its own** when the real subject is elsewhere: when the question (or the search text the model itself generated) names a different country — by name, ISO3 code or demonym: "la banca peruana", "o agro brasileiro" — or when the question is explicitly region-wide ("América Latina", "Latinoamérica", "LATAM", "South America"). Standing down degrades to unfiltered retrieval, never to a wrong filter: forcing BRA onto a question about Uruguay would drop the right record and the answer would claim a false absence. Opening the composer fires `chat_composer_open` (launcher, shortcut, sala, shared link). Every real send fires `chat_submit` and `chat_query` with the same `generation_id` the server uses on `chat_generation`. A visible failure fires `chat_fail` with that key; Stop is not a failure. The tracked default mode is `full`, never the retired `normal` alias. The UI **does not** offer an Expand / Ampliar button: the first response is already the complete version, in all three product languages (ES / EN / PT). An explicit, substantive `brief` may still carry `expandable: true` on the wire so an API client can re-send the same turn with `mode:"full"`. A brief that was cut short is never offered as expandable: it is declared truncated first.

What changes between `brief` and `full` is **not the grounding rules**, which are identical across all three modes. What changes is how many *ingredients* are enforced. The completeness verifier (`server/chat/completeness.ts`) applies `ENFORCED_BY_MODE`: a `brief` enforces only the improvement close, while `full` and `briefing` additionally enforce the regulatory frame and the financing read. **Grading is unaffected by mode**: the report still states the true status of every ingredient, so telemetry stays comparable across modes; only the enforceable list narrows. A brief is shorter, never less cited: the internal rule is that *a brief with no numbers is a failure*, and the "how to improve" close is never dropped, because it is the point. Thorough does not mean inventing rates, tenors, tickets or counts.

### When the brief serves a financing decision {#cuando-el-brief-sirve-una-decision-de-financiamiento}

The `brief` block explicitly told the model to leave out *the financing read*. For a minister skimming a pillar that is right. For an investment officer at IDB or CAF, **the money IS the question**, and dropping it produced a 1,357-character answer with zero indicator values, zero years and zero sources against a prompt asking for exactly those three.

`detectDfiIntent` (`server/chat/dfi-intent.ts`) settles this **deterministically**: no model call, no latency, same question and same verdict every time. It fires on a single signal (a development-bank counterpart (BID/IDB/CAF), capex or opex, *ticket*, *tenor*, bankability, investment committee, financial close, or a currency amount) and returns **which** signals matched, so a failure is diagnosable rather than opaque. The acronyms are matched **case-sensitively** on purpose: a case-insensitive `\bbid\b` would fire on the English verb *bid* and on *bidding* in any procurement question.

On the product default (`full`) the financing read is already a required ingredient, so a DFI question gets it on the first turn. When the detector fires, and **only in `brief`** (`full` and `briefing` already enforce the financing read), one appended block inverts exactly **one** line: the money read stays in. Everything else on the exclusion list stays out. The target rises to 180-260 words, and the block insists that a ticket range is what the issuer *can* lend, never what was committed to this pilot. It costs no extra retrieval round: `recommend_action` already returns capex, opex, ticket-fitted instruments and the ranked decision-makers.


## Up to three specifying questions {#hasta-tres-preguntas-de-especificacion}

Faced with a genuinely ambiguous or complex question, the assistant may return **up to three** questions before answering (`MAX_QUESTIONS = 3`, with at most 4 options each). Never on a simple lookup: asking back for a direct figure is friction, not rigor.

They are *clarifying* and **specifying** questions: they let the asker narrow what they are after. That is why a question may legitimately carry no options: it is free text. When **none** of the questions carries options, the `futuros:clarify` block is replaced by prose, so a legacy client shows the questions as text rather than an empty bubble. The `questions` field always carries the full ordered list; `question`/`options` mirror the first option-bearing question, so a client that only understands the old shape still renders its chips.

That block's JSON is hand-written by the model, and the block is usually the **whole answer** for the turn: a strict reject did not drop an ornament, it dropped the entire turn and the user read "I couldn't complete the answer." So parsing is tolerant, in three steps: strict `JSON.parse`; on failure, a mechanical repair (a trailing comma before `}`/`]`, prose wrapped around the object) that respects commas inside strings; and if that still fails, the `question`/`text` strings are salvaged and shown as numbered prose. **Options are never salvaged** — a half-read option list is worse than prose — and a body from which no question can be recovered is still dropped entirely.

## Grounding rules {#reglas-de-anclaje}

The rules are strict and explicit:

- **Every figure comes from a tool result**, marked with a `[[cite:id]]` token. No tool, no number.
- **No answers from memory.** The model does not fill in figures from its training; if it did not get them from a tool, it says it does not have them.
- **Contradictions are shown.** If two sources disagree, the assistant flags it instead of silently averaging.
- **Vintage is marked.** An old figure is presented with its year, not as if it were current.
- **Answer first (BLUF).** The first sentence carries the verdict and the most important cited figure, not a preamble.
- **Every cite is auditable on first use.** The first time an answer uses a `[[cite:id]]`, the token is accompanied — in the same sentence or table cell — by a readable source label with its year, taken from the citation's own record; later uses of the same id may stand alone. For an external `web-` id the pairing is mandatory on **every** use: a bare `[[cite:web-…]]` is never the only pointer to a claim. The server enforces this deterministically (`server/chat/cite-label-assist.ts`), taking the label only from the record's own `source` field or its URL host — never from `title`, which in an external result is untrusted page text. An id whose record cannot back an honest label is left to the `[?]`/salvage machinery rather than dressed in an invented name.
- **Ask before guessing.** Faced with a genuinely scope-ambiguous question, the assistant emits a `futuros:clarify` block and stops, instead of silently assuming (up to three questions, see above).
- **Strict relevance.** A corpus figure only enters if it answers *this* question. The case that set the rule: asked about compute sovereignty in Mexico, "active GitHub developers" is the largest number in the innovation cell and is a proxy for nothing, the relevant constraint was the electricity grid. Evidence is ranked by pertinence to the question, not by size or by the cell's own order.
- **People are cited.** When the answer touches who decides something, the key-people corpus is cited like any other source, with its `persona-…-src-…` id.
- **It answers in the language of the question**: any language. Not just ES/EN/PT: Dutch for Suriname, French or Kreyòl for Haiti, Caribbean English.
- **It does not invent coverage.** The live product is 25 countries + the LATAM row, 10 pillars, 260 cited cells. GDB (Oxford Insights) and GIRAI are **not** ingested; ILIA is not a live corpus index. It never claims ~9,000 sources. Chile INE.Stat is live only for unemployment and informality. A thorough answer names the hole when the source is not in the catalog.

## Live coverage versus what is promised {#cobertura-viva-frente-a-lo-prometido}

Thorough does not mean a larger product. If a room asks for an index or an office the corpus did not ingest, the first sentence says so, then the nearest cited measure is given and labelled adjacent. Live paths for the recurring questions:

- **CEPAL versus INEC / INDEC / DANE:** both series from the cell, cited, never averaged; `get_discoveries` / `get_regional_pulse` for documented contradictions (curated list, not exhaustive).
- **Ecuador malnutrition:** `cepal_desnutricion` in health and cohesion; vintage cited.
- **Ecuador HE / research owners:** personas + regulation + pilots (CEDIA; SENESCYT absorbed into the viceministry, Decree 100 / 2025). INEC is the statistics office, not the HE owner.
- **AI readiness versus ILIA/GDB, and who has a strategy:** `ai-governance` / `national_ai_strategy.status`. GDB, GIRAI and ILIA are not cited as Futuros data.
- **Training-corpus energy (Ember/IRENA):** live Ember and IRENA series in environment + `frontier-country`.
- **Frontier technology (97 indicators × 25 countries, ten domains):** `frontier-ranking` (observed coverage, not capability; many values are real source zeros), `frontier-country` (with `domain=` for nuclear / biotech / quantum / space / patents), `frontier-domain` (what each domain can and cannot measure), `frontier-gaps` (the measured absences: installed FLOPs, cable Tbps, cloud regions, IFR robot density, public-sector AI deployment registries, deep-tech VC, ITU orbital slots) and `frontier-sources`. A `sourced-zero` is stated as a finding; a `no_source` is never read as a zero.
- **SDG coverage and civic-space gaps:** `get_data_health` (`coverage_gaps`); civic-pulse (GDELT, directional signal); civic-attention (21/25); democratic resilience; V-Dem in the cells. Comparable civic space for all 25 countries, when ingested, is cited as `civicus_monitor_score` (CIVICUS Monitor, country page), a second index is not invented.
- **Argentina fiscal / BOOST:** `boost_spending_*` in ARG cells (2022 vintage, aging) + `markets-screener`.
- **Chile INE.Stat health/innovation:** not ingested; the health or innovation cell is cited from its real sources (WHO, World Bank, ECLAC).

## The tool suite {#la-suite-de-herramientas}

The assistant acts through deterministic tools, with a budget of **6 tool rounds per answer** (9 in briefing mode). In plain language:

| Tool | What it does |
|---|---|
| `resolve_metric` | Translates what the user asks for into a concrete indicator from the corpus, in the user's language: it matches the governed registry's es/en/pt labels equally, so "taxa de desemprego" or "unemployment rate" resolve to the same metric as "tasa de desempleo" instead of producing a false absence. |
| `get_parameter_data` | Retrieves an indicator's value by country, with its citation. |
| `search_corpus` / `get_dataset` | Semantic search over the corpus and direct access to a cataloged dataset. Both tools' optional filters (country, pillar) are normalized against the catalog before searching — "Brasil" or "educación" filter the same as `BRA` / `educacion`, instead of hiding the tagged corpus behind a false absence — and the legal catalog's text search ignores case and accents ("cambio climatico" finds the Ley General de Cambio Climático). |
| `compare_countries` | Compares countries on an indicator. |
| `get_news` / `get_regional_pulse` | Cited news and the regional pulse. |
| `compute` | **Deterministic computation.** Includes forecasts (marked as projection, not fact) and `explain_change` (which declares association, not causation). Multi-country computations (ranking, gap to frontier, correlation) also declare which requested countries were left out for lack of a data point at the requested year (`countries_without_data`, with the series' last available year when the series exists at all): a partial ranking never presents itself as complete. |
| `get_data_health` | Health and freshness status of the data. |
| `get_discoveries` | Baked findings (movements, anomalies). |
| `find_pilots` / `get_pilot` | Bankable pilots by criteria, and a pilot's profile. Search and problem-fit compare the pilot's es/en/pt text alike (name and pitch) — a Portuguese question finds the pilot whose own `name_pt` describes it — and the name and pitch arrive in the question's language. |
| `recommend_action` | Chains pilot → financing instrument → decision-maker: from data to action. Includes `policy_screen` (Bhutan/NZ/Humphrey; rubric in `docs/plataforma/cribado-politicas.md`; human override to export). Ticket matching also declares when the list shown is a shortlist (`buckets_truncated`, carrying what was shown and what actually matched): up to 6 fitting windows and up to 3 of each edge are returned, and across the real portfolio 56 of the 68 pilots cut at least one bucket — one reaches 17 fitting instruments for 6 slots — so a shortlist never presents itself as the complete set of instruments that can finance the pilot. `candidates_considered` is not enough: it counts all three buckets at once. |
| `web_search` / `fetch_url` / `perplexity_search` | External search, **last resort and visibly badged**. |

The design key: adding a dataset (`server/chat/datasets.ts`) automatically makes it cataloged, retrievable and searchable, without writing new tool code. Retrieval combines Voyage embeddings (`voyage-3-lite`, 512-dim) over `search-index.json` with a BM25/keyword fallback and reranking.

**Briefing mode.** With `mode: "briefing"` the assistant produces a long, board-ready deliverable with seven fixed sections (executive summary, current situation, trend, peer comparison, data quality and currency, contradictions and risks, "what to watch") and the larger budget from the table above. The same grounding rules apply inside the briefing.

### Blocks an answer may emit {#componentes-que-la-respuesta-puede-emitir}

Beyond cited prose, an answer may include blocks the UI renders as components. They all share one rule: **they only show values a tool returned, and every datapoint keeps its citation.**

| Block | What it renders |
|---|---|
| `futuros:viz` | Chart or matrix (5 kinds). At most **one** per normal answer; a briefing may use one per section. A brief prefers none. |
| `futuros:map` | **Map** of per-country datapoints. This is the surface where competitors were beating us, and the one that makes a multi-country pilot legible: each mapped datapoint carries its ISO3, its value and its citation, and the citation chips render beneath the map. |
| `futuros:pilots` | Pilots aligned to the asker's real problem (see *strict relevance*). |
| `futuros:personas` | Corpus people cited as the decision counterpart. |
| `futuros:news` | News and social pulse, explicitly marked as **"latest news, not 100% verified data"** — never with an indicator's blue citation. |
| `futuros:laws` | The law-and-articles snapshot (see below). |

### Verified corpus versus external source: blue and gold {#corpus-verificado-frente-a-fuente-externa-azul-y-dorado}

The provenance split is visual and carries a legend:

- **Blue**: inside the Futuros corpus: verified, with provenance and a deep link.
- **Gold**: outside the corpus: an external source a web search returned in that turn. It is not verified by us, and it says so.

Gold additionally carries a `⌖` glyph next to the citation, and the palette keeps three separate tones (`--gold` for text, `--gold-line` for the stroke, `--gold-soft` for the fill) precisely because on a light surface warning amber and provenance gold are neighbours and must not be confused. The wording is softened ("unverified figure") but **the distinction is never removed**: it is what underwrites the provenance promise.

### Regulation: the law and its articles, not "51 instruments" {#regulacion-la-ley-y-sus-articulos-no-51-instrumentos}

Faced with a regulatory question, the answer **names the law and the articles** that govern the topic and offers a pop-up snapshot of the relevant passage, instead of reporting an aggregate ("51 instruments") and sending the reader to an official portal raw. The `futuros:laws` block is built from the instrument's own citation record — a regulation citation id *is* the instrument id and always starts with the country's ISO3 in caps, which makes the partition exact rather than heuristic.

The `regulation-instruments` and `regulation-provisions` datasets count as regulatory **evidence** but not as core data: they are lookups, so a purely legal answer never grades as "substantive" on the strength of having consulted them.

When the model **names a law in prose or in a table** but omits the `[[cite:id]]` token, the renderer underlines the name if it matches an alias of an instrument **already present in that turn's citation payload**: acronyms (`LGPD`), official references (`Ley N° 26.743`), full titles. It never invents links to instruments the answer did not ground: if the law is not in the citation payload, the name stays plain text. System prompt rule 9 requires `[[cite:id]]` on every named law; this fallback is interface honesty for the case where the model grounded the instrument but forgot the inline token.

### Automatic data-gap ticket {#ticket-automatico-de-hueco-de-datos}

When a **corpus** tool comes back empty, the server files a structured ticket rather than letting the signal die with the request, and publishes it at [/vacios](https://futuros.xyz/vacios) via `GET /api/backlog`. This is the mechanism that turns an *unknown unknown* into a *known unknown*, ranked by real demand.

Two things that matter:

- **A network failure or a tool error never files a ticket.** The signal is `returnedEmpty`, which records only true corpus emptiness; an outage is never mistaken for a hole. `search_corpus` does not count either: poor phrasing looks identical to a gap.
- **The ticket does not keep the question.** It carries the country, the axis and the tools that came back empty, all platform vocabulary. The endpoint is public and unauthenticated, so anything the ticket carried would be something the asker published without meaning to. Each row's headline on `/vacios` is **composed** from the country and the axis. (The schema also allows `missing_indicators`, but the handler never passes it, so the field is always absent: documented as what it is rather than what it promises.) The full rule lives at the top of `server/backlog/gaps.ts`; the endpoint is documented in [the public API](../dev/public-api).

### The gap reaches the model, not only the backlog {#el-vacio-llega-al-modelo}

Filing the hole is useless if the answer papers over it. Emptiness reached three places (telemetry, the public backlog and the client chip) and **never the one consumer that decides what gets written**. On the wire, a zero-result query was 68 bytes of `{"dataset":"financing","total_matches":0,"records":[]}`: no prose, no prohibition. An empty array reads as "nothing to add here", not as "you have nothing to write this from". One financing question logged `financing → 0 records` twice, filed its ticket, and printed a six-row table of tenors, rates and concessionality grades anyway.

Every empty result now travels to the model with an explicit note, in three variants, because "empty" means three different things: a **real absence** (`empty: true` + `corpus_empty_note`; a corpus tool asked about a specific cell that does not exist) bans producing any table, row, figure, name, date, rate, tenor, grade or amount for that dataset; an **unproven absence** (same fields; `search_corpus`, `resolve_metric`, the web tools, which can come back empty on phrasing alone) says exactly that instead; and a **failed call** (`call_failed_note`, never `empty: true`) is no corpus verdict at all — the rest of the system already refused to count errored calls as evidence (never recorded as empty, never graded "n/a", never ticketed), but an error result is `{error: …}`, which the shared emptiness predicate counts as empty, so the wire used to stamp the real-absence note on a transient failure and the compliant model opened with "Futuros no tiene ese dato" about data the corpus holds. The failed-call note says to fix the arguments and retry, or to say the data could not be retrieved, without claiming absence and without fabricating. All variants share ONE definition of empty (`isEmptyResult`) and ONE list of which tools mean absence (`NOT_A_GAP`, now in `server/chat/empty-note.ts` and imported by `gaps.ts`) — that they could disagree about the meaning of "empty" was the underlying defect.

And a rule that runs against intuition: **the model may no longer claim the gap was registered.** It cannot observe that (the ticket is written *after* the answer ends, and the client renders the backlog link itself) so asserting it was a false claim about the platform's own behaviour. A production answer promised that Futuros "automatically registers these gaps in the public backlog" while telemetry showed zero tickets. Describe the hole, yes; promise its filing, no.

### A cargo survives a cabinet change; a name does not {#un-cargo-sobrevive}

The corpus's differentiating asset is knowing *who to call*, and it was where the product failed hardest: across ten development-finance questions, wrong office-holders appeared in **six**, load-bearing every time. A minister who had left ten days earlier still carried "readiness 90/100, sentiment favorable", a confidence number that converts a dated record into an assertion about the present.

Three changes, none of which requires re-baking the 1,346 profiles. **`former` is honoured**: 47 index entries mark an ex-holder and no consumer read them; filtering them stops 41 country×pillar cells from offering someone who has left (first-ranked in 18 of them), and it is free, of 278 non-empty cells, none empties and none drops below three candidates. **Every row carries its date**: there is no `verified_as_of` field in the corpus, so the stamp derives from `last_updated` (present on 1,346 of 1,346 profiles, already loaded by the ranking) as `verified_as_of`, `verified_days_ago` and `currency` (`recent` ≤30 days, `aging` ≤90, `unverified` beyond). The median profile is ~66 days old, which is why `recent` cannot mean 90. **The confidence numbers are gated on currency**: when `currency` is not `recent`, `readiness` and `relationship_status` come back `null` with a `readiness_withheld` reason, justified by the data, since `readiness` is exactly 55 on 1,281 of 1,346 rows because that is the stub default, not a measurement.

The prompt closes the loop: when a row is not `recent`, name the **cargo and the institution**, and only then, optionally, the last recorded holder with its date. Pilot-embedded contacts get the same treatment, only 155 of 336 carry a `persona_id`, and 172 of the 297 distinct names are absent from the directory, so a name is emitted only when its id resolves; otherwise the office survives and the person does not.

### The corpus has no prices {#el-corpus-no-tiene-precio}

The financing catalog holds issuer, type, ticket range, eligibility text and application URL. It holds **no rate, spread, tenor, grace period, concessionality grade or credit rating**: verified field by field across all 64 instruments. Those were exactly the figures one answer invented: IDB sovereign money at "1.5-2.5%", CAF described as "AAA-rated", and a mechanism whereby a MIGA wrap compressed 40-60 bp off a board-set spread. They are the figures most likely to end up in a term sheet.

Two defences. A **prompt rule**: name the instrument and its issuer, give its ticket range with a citation, point at `application_url`, and say plainly that Futuros carries no pricing or terms; `concessional-loan` is a **catalog label**, not a verified concessionality grade, and a pilot's `financing[]` is a **design** split, never committed co-financing. And a **deterministic detector**: `detectFinancialTerms` flags the co-occurrence, within one claim unit, of lending vocabulary and a term token (a percentage, basis points, benchmark + margin, a duration, a rating grade). It is **advisory**, not a rewrite: it caps the confidence chip and rides the `verify` event as `fabricated_terms`. Tables are read as column header + row label + cell, because in a terms table the word lives in the header and the number in the cell. What it does **not** flag matters as much: the discount rate (0.07-0.14 on all 67 pilots), the horizon in years, counterpart share, disbursement lag, TRL and the whole affordability panel are real corpus data, and a false positive there would discredit a correct answer.

### Private question log {#registro-privado-de-preguntas}

The ticket describes the *shape* of the gap, not the question, the right constraint for a public surface, but it left the single most useful signal for improving retrieval unrecorded: what people actually ask. Hence a second store, **private and separated by construction**:

- **A different key.** `chat:questions:v1`, never `backlog:gaps:v1`. Nothing that reads the backlog can reach it, even by accident, and the two are flushed independently.
- **The public read path is untouched.** `sanitizeTicket` still rebuilds every published ticket field by field, so a question cannot ride out through `GET /api/backlog` or `/vacios`. This adds a store; it removes no guarantee.
- **The private read is fail-closed.** `GET /api/questions` requires `Authorization: Bearer $QUESTION_LOG_TOKEN` and **refuses every request when the token is unset** (the `api/alerts-digest.ts` posture). A deployment that forgets to set it serves nothing, rather than publishing the log.
- **The client stays shape-only; the server carries the text.** PostHog's `chat_query` (and the funnel event `chat_submit`) carry length, language, route, tier and a `generation_id`: never the text. That id joins those halves to the private question log **and** to the server events `chat_generation` / `$ai_generation`, which do include the question (and a clipped answer) for LLM traces. The words never travel on the client analytics pipeline.

Each row keeps question, timestamp, language, country, axis, route, tier and `generation_id`. The write is best-effort and fires before the stream opens: it never blocks or delays the answer, and a store failure costs a datum, never a turn.

Since the [account history](#historial-de-conversaciones), this log only receives turns without a session or whose Postgres save failed; with `DATABASE_URL`, `GET /api/questions` reads from Postgres and tags each row with `user_hash`. The same applies to `GET /api/chat-turns` (`source: "postgres"`).

## Anatomy of an answer (the SSE protocol) {#anatomia-de-una-respuesta-el-protocolo-sse}

An answer is an SSE stream of named events (`server/chat/handler.ts` produces; `src/lib/chat-client.ts` hand-parses the wire format, because `EventSource` only does GET). The loop: stream one model turn → if it requested tools, execute them against the static corpus, append results, stream the next turn → repeat until `end_turn`. Volatile context (country, parameter, `reply_language`) is appended to the **last user turn**, never to the system prompt, so the cached prefix (`cache_control: ephemeral`) stays byte-stable across requests. The incoming request is trimmed before touching the model: last 12 turns, 2,000 characters per message, and the last turn must be from the user.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant H as Handler
    participant M as Model
    participant T as Tools
    H-->>C: provider — active host, first of all
    loop up to 6 rounds — 9 in briefing
        H->>M: streamed turn, remaining budget
        M-->>C: text — live deltas
        alt the turn requests tools
            H-->>C: reset_text — the narration is not the answer
            H->>T: executeTool for each tool_use
            T-->>H: result + citations + returned ids
            H-->>C: tool and citations
        else terminal turn
            H->>H: verifyGrounding + confirmValues, deterministic
            opt ungrounded ids — once only
                H-->>C: revising, and spends one round correcting
            end
        end
    end
    H-->>C: verify — grounding counts
    H-->>C: followups — Haiku
    H-->>C: title — Haiku, first answer of a conversation only
    H-->>C: done — usage, truncated, conversationId
    H-->>C: persisted — the turn's row is in Postgres
```

Event catalog, with what the interface does with each one (`src/store/chatStore.ts`):

| Event | Payload | What the interface does |
|---|---|---|
| `provider` | `{id, sovereign, inRegion?, model}` | Sets the turn's provider / sovereign-mode badge. First thing emitted; re-emitted on every failover. |
| `text` | `{d}` — incremental delta | Appends the delta. The first token after a wipe discards the "shadow" and starts the fresh text. |
| `reset_text` | `{}` | Never wipes to black: it moves the already-emitted text into a dimmed **shadow** layer — the user never sees answer → dots → answer. |
| `tool` | `{name, detail, found?}` | Adds a step to the "show the work" trace. `found` is derived from the actual result, after execution. |
| `citations` | `{items}` | Registers the new chips (deduped by id) **before** the next text turn, so `[[cite:id]]` resolves while the prose streams. |
| `revising` | `{unverified_ids}` | Shadow + "verifying…" chip + marks the turn as self-corrected; clears any previous verify/followups. |
| `verify` | `{claims, traceable, sources, unverified_ids, uncited_figures, contradictions, values_confirmed, values_checked}` | Feeds the trust badge. Emitted only if there is something to report. |
| `followups` | `{items}` | Shows the 3–4 suggested follow-up questions. |
| `title` | `{conversationId, title}` | First answer of a conversation only: the Haiku-generated title replaces the provisional one (first 60 characters of the question). The `/chat` sidebar shows it. |
| `error` | `{code, message, reason?, status?}` | Attached **inline without wiping the partial**. `reason` (`auth`/`credits`/`unavailable`, derived from the HTTP status plus a scrubbed hint from the provider body — a 403 whose body says "Key limit exceeded" is `credits`, not `auth` — no secrets) decides whether "retry" makes sense. `message` is never shown: it is mapped to a bounded telemetry **cause** (see below). |

One code is not one failure. `internal` is minted by five unrelated conditions: a
`fetch` that failed in the browser before leaving it (`network_error`), a stream
severed mid-answer (`stream_error`), a turn that produced no text at all
(`empty` — an honest empty corpus result, not a crash), an unhandled exception
inside the turn and a failure to open the stream (both `internal`). The
`chat_fail` event therefore carries a `cause` property, mapped from the wire
`message` through a closed **allowlist** (`network` · `stream` · `empty` ·
`server` · `http` · `declined`, and `other` for anything else), so a production
`chat_fail code=internal` can be diagnosed instead of collapsing five distinct
failures into one code. The allowlist is what keeps a free-text `message` (a
rate-limit hint, a validation message) out of an analytics property.
| `done` | `{usage, truncated?, conversationId?}` | Closes the turn. Final floor: if it ended empty but a shadow exists, it is restored — a turn never ends blank if prior text existed. `conversationId` arrives when the turn was recorded in the account: the client adopts it for the following turns. |
| `persisted` | `{conversationId, seq}` | Arrives **after** `done`: the turn's row is in Postgres. The client clears its session cache and does not retry. If it never arrives, the client retries persistence exactly once (see Conversation history). |

The client adds its own sentinel for the **severed stream**, in both of its shapes: an EOF **without** a terminal `done`/`error` event, and a read that **fails** mid-answer. Both are the same fact — the connection died while the answer was streaming — and which one occurs is a transport detail the reader cannot perceive, so both earn the same disclosure: the partial is marked **truncated**, never complete, and never wiped. The failing half also reports `stream_error`, the cause an operator needs in `chat_fail`; the disclosure is what the reader is owed and the report is what the operator is owed, and they are not substitutes. If a terminal event already arrived, a later cut is a connection teardown and is not re-reported: the turn already stated its outcome.

A healthy turn is **always** `200` + SSE: the handler encodes even its own refusals (`rate_limited`, `bad_request`, `not_configured`) as an `error` event on a 200. So a **non-200** HTTP response never reached the model, and the client classifies it by what it actually means instead of calling it `upstream`: `401`/`403`/`404`/`405` → `not_configured` (the deployment does not serve chat, e.g. `CHAT_ENABLED` unset), `429` → `rate_limited`, `413` and other `4xx` → `bad_request`, `408` and `5xx` → `upstream` with `reason: unavailable` (the only case where retrying is honest advice). All of them carry the `status`, so a single `chat_fail` is enough to diagnose.

## Conversation history (account) {#historial-de-conversaciones}

Since accounts arrived, every conversation with the assistant is saved to the asker's account (`conversation` and `message` tables in Postgres, Neon, São Paulo region) and resumed from [/chat](https://futuros.xyz/chat). Three rules govern the design:

1. **The conversation is created lazily.** The client sends `POST /api/chat` with `conversationId: null` the first time; the handler creates the row, stores the user turn and streams the answer exactly as before. The terminal `done` event carries `conversationId`, and the client adopts it for the following turns. A foreign, deleted or invalid `conversationId` never appends to that conversation: the server opens a new one, without interrupting the answer.
2. **Generation stays stateless.** The client still sends the last 12 turns in the body; prompt assembly, faithfulness and completeness do not change. Persistence is a **side effect** (`server/chat/persist.ts`) with its own deadline (2.5 s): if the database does not answer, the answer ships anyway and the turn lands in the usual Redis logs.
3. **One row per turn, idempotent.** The assistant turn is stored in the handler's `finally`, after `done` (text, full citations, follow-ups, `generation_id`, model, `truncated`, verification, provider, tool trace), and the stream emits `persisted`. If that event never arrives, the client retries **exactly once** with `POST /api/conversations/:id/messages` (or `POST /api/conversations` with the turn, if it never received an id); the `generation_id` deduplicates, so a retry never produces two rows. A turn refused before answering (quota, chat not configured) creates nothing.

| What is stored | Where | Notes |
|---|---|---|
| User turn | `message(role=user)` | Text, language, tier and page context (in `meta`). |
| Assistant turn | `message(role=assistant)` | Text with `[[cite:id]]`, the full citations (so the thread re-renders with provenance), follow-ups, model, `truncated`, verification, provider, tools, data-gap ticket and turn status. |
| Title | `conversation.title` | First 60 characters of the first question; after the first answer, a Haiku-generated title (one call, in parallel with the follow-ups; never regenerated). Renamable from `/chat`. |
| Visibility | `conversation.visibility` | `private` by default; `org` shares it with the active organization (read for its members; rename, delete and further writing stay with the author). Unsharing returns the row to the personal scope. |

**What does not change.** The public share link (`/atlas#ask=…`) keeps working for a loose thread and never points at a saved conversation. `sessionStorage` (`futuros_chat_session`) becomes a crash-recovery cache only: it is emptied as soon as the turn is saved and, on reload, the client rehydrates the conversation from `GET /api/conversations/:id`.

**The interface.** `/chat` lists conversations grouped by day (today, yesterday, last 7 days, last 30 days, older), with accent-insensitive title search, a scope filter (my conversations / all, which includes those shared with the organization), rename, delete and the share toggle. The chat panels on `/atlas` and `/sala` link to `/chat` and keep their inline panel.

**The anonymous Redis logs stop being written** for a turn that has a row in Postgres: `chat:questions:v1` and `chat:turns:v1` only receive turns without a session or whose save failed. `GET /api/questions` and `GET /api/chat-turns` (same `QUESTION_LOG_TOKEN`, same response shape, plus `source` and `user_hash`) read Postgres first when `DATABASE_URL` exists, with the user id **hashed** (salted SHA-256, 16 characters), and only fall back to Redis without a database. Without `DATABASE_URL` everything behaves as before this release, and the `/api/conversations*` endpoints answer `503 history_not_configured`.

## Faithfulness verification {#verificacion-de-fidelidad}

Before delivering an answer, the assistant audits itself with a **deterministic grounding verification**: with no extra model call whatsoever (`server/chat/faithfulness.ts`):

1. **Claim extraction**: deterministic, over the `[[cite:id]]` tokens, including the data points of visualization blocks and table cells.
2. **Grounding verification**: every cited id must be an id a tool **actually returned** in this conversation (`verifyGrounding`). The judge is the `returnedIds` set (which includes ids embedded in the payloads even if they were never emitted as chips) not the citation registry: judging against the registry would trigger corrections on honest answers. An id that came from no tool is a fabricated citation, and is treated as such.
3. **Value confirmation**: it is not enough for the citation to resolve: the number the model wrote must **match the source's value** (`confirmValues`), harvested from the tool results themselves. The mechanics are conservative: take the figure **closest to the citation** (skipping years 1900–2099), compare **at the precision it was written at** (75.9 → one decimal), and ×/÷100 scale jumps are only accepted if the figure was written as a percentage or the source is a fraction (|source| < 1), an unconditional wildcard would wave through a two-orders-of-magnitude error. The signal is positive-only: an unparseable figure neither confirms nor accuses.
4. **One-pass self-correction**: if the final answer cites ungrounded ids, the handler emits a `revising` event and spends one extra round correcting. A salvage guarantees the answer **never ends up blank or worse than the draft**: the revision is discarded as degenerate if it comes out empty, if it is an acknowledgment (the "You're right…" family, or an apology opener **combined** with a redo verb; the apology alone never triggers, because it also opens honest abstentions), or if it **does not shrink the set of ungrounded ids** (the semantic signal outranks the textual one). In that case the previous draft is restored with the invalid citation tokens removed, exactly the rewrite that was requested. The salvage runs **after** the loop, not only on a clean `end_turn`: the clock can expire before or mid-revision, and the full draft must still be restored.

```mermaid
flowchart TD
    A["Model's terminal answer"] --> B{"Cut off by max_tokens?"}
    B -->|"yes"| C["stripDanglingFence, no correction —<br/>dangling ids are an artifact of the cut"]
    C --> G["verify + done"]
    B -->|"no"| D{"Is every cited id in returnedIds?"}
    D -->|"yes"| G
    D -->|"no, first time"| E["revising — one extra round with the critique"]
    E --> F{"Revision empty, an acknowledgment,<br/>or no grounding improvement?"}
    F -->|"yes"| S["Salvage — restore the draft without<br/>the invalid citation tokens"]
    F -->|"no"| G
    S --> G
```

### Empty answer: one bounded retry before conceding

A turn can reach its terminal round with **nothing to ship**, and none of the three ways has anything to do with the clock: the provider returns a degenerate completion (`end_turn`, no content — what OpenRouter does when its upstream is degraded); the terminal turn arrives wholly inside the private ` ```futuros:reasoning ` scratchpad, which is stripped server-side and must stay stripped; or its ` ```futuros:clarify ` block does not survive normalization.

The handler used to concede on the first of those: it emitted `error: internal/empty` and the user read "I couldn't complete the answer. Try again." while rounds and wall clock were still unspent. It now spends **exactly one** retry, with the problem named explicitly in the instruction, and **prefers the next provider in the chain** when there is one: an empty completion is a provider-health signal, not a prompt problem. It is safe by construction — an empty answer never reached `enc("text")`, and a normalization that emptied a draft already sent `reset_text` — so the screen is blank and the retry cannot duplicate anything. The retry requires ≥ 15s of clock (one model turn plus headroom for the terminal `done`) and a spare round in the budget; without those it concedes immediately.

If the retry also comes back empty, the same honest `error` ships as before — a blank bubble is never acceptable — but the log line now carries the state that makes it attributable without reconstructing request timings: rounds used, tools executed, elapsed milliseconds, `truncated` (which separates the wall-clock path from the model-output paths), `shaping_emptied` (the model did write something and normalization removed it), and the active provider.

An LLM judge that classifies claims as `SUPPORTED` / `PARTIAL` / `UNSUPPORTED` also exists, but it is **offline faithfulness evaluation** (`scripts/chat-faithfulness.ts`), not a runtime step, the two are never conflated.

The result travels to the interface in a `verify` event with counts and id lists (total claims, how many are traceable, distinct verified sources, unverified ids, figures without a citation) plus the detected contradictions and the value confirmation. It is emitted only when there is something to report. From it comes the **trust badge** the user sees: an honest reading of how grounded the answer ended up, not an ornament.

The exportable artifacts inherit the same contract. The answer's buttons (copy, CSV, XLSX, share) resolve citations **case-insensitively** — the model sometimes writes `[[cite:icr-BRA]]` for the record `icr-bra` and the server's verification accepts it, so the export cannot lose that source — and a cite token whose id **resolves to no record** is never silently erased: it stays as a visible `[?]` marker, listed as an "unverified reference" in the sources list. Erasing it would turn an unverified figure into clean, uncited prose in the exact artifact a third party forwards — precisely the laundering the verification exists to prevent (an ungrounded id can reach the client: a truncated draft skips the correction pass). The exported spreadsheets — the sources CSV **and the XLSX workbook** — additionally neutralize cells that open with a formula character (`=`, `+`, `-`, `@`, including after leading spaces or tabs): a web citation's title arrives from outside the corpus and, opened in Excel or Sheets, would execute — it stays inert text, behind a leading apostrophe the sheet does not display. One `sanitizeSpreadsheetCell` serves both paths, because an artifact forwarded to a ministry or an IFI cannot depend on which of the two buttons was pressed. Numeric cells (the year column) pass through untouched in both, and the CSV quotes a carriage return too: rows are joined with `\r\n`, so an unquoted CR inside a title would split one record into two. And the share link decodes with the same fidelity it encodes: the recipient-side caps are at least as generous as the sender's 24,000-byte ceiling, so a legitimate long briefing never silently loses its tail — or its citations — and a crafted token larger than that ceiling is rejected whole rather than truncated. Machine blocks never leak as raw JSON either: the briefing and the XLSX render the `futuros:viz` block as figure lines with their numbered refs — so the XLSX lists the same sources as the CSV of the same answer, including those only the chart cited — and the `futuros:pilots` / `futuros:clarify` blocks are converted to readable text (pilots and questions, not JSON) in copy, briefing and XLSX.

There is also defense against prompt injection: `quarantine.ts` isolates untrusted content brought in by tools so it cannot rewrite the assistant's instructions.

### Grounded visualizations {#visualizaciones-ancladas}

The assistant can emit **at most one** `futuros:viz` JSON block per normal answer (a briefing may use one per section), chart or matrix, which the interface renders interactively. Its data points carry citation ids and go through the **same grounding verification as the prose**: a chart that cites an id no tool returned triggers the same correction pass.

### Honest limits {#limites-honestos}

The answer runs under explicit budgets: ~100 s of wall clock (within the function's 120 s `maxDuration`, with ~20 s reserved for verification and follow-ups), 8,192 output tokens (16,384 in briefing), 12 turns of history and 2,000 characters per message. The clock is **shared across rounds**: each model turn runs with an abort signal set to the remaining budget (and to client disconnect, closing the tab aborts the in-flight turn, the tools and the follow-ups, without billing tokens nobody reads). It governs the tools too, not just the model: external ones carry fixed 12–20 s timeouts in series, so with the budget exhausted the remaining ones degrade to an `is_error` result from which the model lands with what it already has, the protocol requires one result per `tool_use`, and this avoids a silent platform kill with no terminal `done`. If the budget runs out, the cut is declared: the final event carries `done.truncated`, the interface marks the answer as **"truncated"** instead of presenting a fragment as complete, and a guard (`stripDanglingFence`) removes any half-emitted visualization block: an **odd** number of fence markers means the last block never closed, it is trimmed from there, so the truncated JSON neither renders broken nor inflates the count of uncited figures.

## Usage quotas and availability {#cuotas-de-uso-y-disponibilidad}

**Two surfaces, two postures.** On-site chat in the SPA (same-origin) is complimentary and asks for no key. Programmatic `POST /api/chat` from scripts, agents or other origins requires a prepaid Futuros API key (`Authorization: Bearer ft_live_…`) bought at [`/acceso`](https://futuros.xyz/acceso): **5 credits** per turn, **15** for a Deep Briefing. Missing key → `api_key_required`; insufficient credits → `insufficient_credits`. The MCP server is paid the same way (see [MCP](../dev/mcp)).

Complimentary on-site spend is still bounded by explicit quotas charged before the model is touched (`api/chat.ts`, `server/http/rate-limit.ts`):

| Quota | Ceiling | What it bounds |
|---|---|---|
| Per IP | 20 turns per minute | Individual use. Charged against the trustworthy client IP (`x-real-ip`, or the rightmost `x-forwarded-for`), never the forgeable header. |
| Global per minute | 300 turns per minute across all callers | The burst, sized well above real traffic. |
| Global per hour | 300 turns per hour across all callers | Sustained spend. This is the ceiling that bounds a distributed campaign rotating IPs, against which the per-IP limit does nothing. |

A Deep Briefing turn costs **three units** instead of one on all three quotas (one on admission, two as a surcharge once the mode has been read), because it spends up to 9 tool rounds, 16,384 output tokens and paid web search. In practice: about 6 briefings per minute per IP, and about 100 briefings per hour across the whole platform. The surcharge does not block the turn that triggers it; it is charged against the current window.

When a quota is exceeded, the answer is an SSE `error` event with code `rate_limited` and a `Retry-After` header: "too many requests; slow down" for the per-IP quota, "service is busy; retry shortly" for the global ones.

**A degraded ceiling instead of unmetered service.** On a managed deployment (Vercel), if the shared quota store is configured but cannot be consulted, chat **keeps answering under a much tighter ceiling**, counted in each instance's own memory: 6 turns per minute per IP (instead of 20), 30 per minute and 120 per hour platform-wide (instead of 300 and 300). Degrading to the full ceilings would multiply each by the number of live instances, that is, remove the only ceiling on spend exactly when the store is failing; refusing everything, on the other hand, turns a Redis outage into a product outage. The degraded ceiling is the middle ground: nobody actually using chat notices it (a turn takes tens of seconds), and an attacker gets a small multiple of a small number.

Those four numbers are **per instance**, not platform totals: with no shared store there is no way to count across instances, so real worst-case exposure is each ceiling times the live instance count. That is exactly why they are this tight — at the full ceilings the same multiplier would apply to 20, 300 and 300. It is a measured degradation, not a hard ceiling; the hard ceiling returns when the store does.

Past that emergency ceiling the answer stays honest and distinct from an over-quota one: "rate limiting is temporarily unavailable; retry shortly". You are not over your published quota; the quota simply cannot be consulted. `GET /api/chat` exposes this under `limiter`: `store_configured`, `store_reachable` and `degraded` — the signal an operator should watch, because configuration alone is not health. That probe really does reach the store (it charges no quota, and times out at 2 s) and is cached for **10 seconds per instance**, so a polling monitor cannot itself become load on the store that may already be failing; the verdict can therefore lag by up to 10 s. The same endpoint reports the inference credential under `provider_key`: `probed`, `ok`, the upstream `status`, and, when OpenRouter is the primary, the key's spend-cap posture (`exhausted`, `limit_remaining`). A valid key whose per-key cap is spent still fails every turn with a 403 "Key limit exceeded" (2026-09-15: every production turn, while the credential itself was accepted), so `ok` flips to `false` on an exhausted cap exactly as it does on a rejected key — the fix is a top-up or a higher cap, not a rotation.

A deployment that never configured a store (local development, self-hosting) keeps the full per-instance ceilings and a warning in the logs. An operator who would rather refuse than serve unmetered sets `RATE_LIMIT_REQUIRE_STORE=1`: that restores the hard refusal, for both a missing store and a broken one.

## The provider chain and sovereign mode {#la-cadena-de-proveedores-y-el-modo-soberano}

`server/chat/provider.ts` builds a **provider chain with transparent failover** (`providerChain()` / `providerChainForRequest(model)`). The primary precedence remains **sovereign → OpenRouter → Anthropic**: but every configured provider is also appended as a fallback: if the primary fails at the transport level (connection timeout, auth or credit 4xx, 5xx after the SDK's own retries), the round is retried against the next one **without consuming recovery budget** (`round -= 1`), re-resolving the model id per provider namespace (`anthropic/claude-sonnet-4.6` on OpenRouter vs `claude-sonnet-4-6` direct). Failover has a strict gate: it only fires if the round **has not yet emitted visible text**: with tokens already on screen, a second provider re-streaming would duplicate the answer, so the host is never switched mid-text. Follow-ups also run on the provider that **actually answered**: after a failover the primary is dead. Before spending a failover slot, a **pre-answer 400** retries **the same round once without `cache_control`** (OpenRouter and some Messages shims reject the cache breakpoint when no routed endpoint supports Anthropic prompt caching). An exhausted-chain `error` event carries `reason` (`auth` / `credits` / `unavailable` / `upstream`) and HTTP `status`. The default is Sonnet for answers; follow-up questions run on Haiku (`claude-haiku-4-5`), which is cheaper. The composer `model` field is applied via `providerChainForRequest(parsed.model)` after parse — the config gate still uses `providerChain()`.

The `usingSovereign()` function checks whether `SOVEREIGN_INFERENCE_URL` / `_KEY` are configured; if they are, inference runs on an in-region gateway (LiteLLM/vLLM) over open weights, and **the corpus and the query never leave the host**. That is the seam of [Pillar 2](../pilares/modelo-soberano): sovereignty is a provider toggle, not a rewrite, and frontier quality remains the default until parity is reached in the evaluations.

The active provider is streamed as a `provider` SSE event **on every answer**: the first thing emitted, and re-emitted on every failover, so the badge names the host that actually answered. The **"sovereign mode" badge** in the interface appears only when the inference was sovereign: the user knows, inside the conversation itself, where the inference they are reading lives.

## External search as a last resort {#busqueda-externa-como-ultimo-recurso}

The open web is only used when the corpus is not enough, and always **badged as external** (`web-` citations). A fact from the web is never presented at the same level as a datum from the verified corpus, the separation is visible, as explained in [Provenance and citations](./procedencia).

And it is optional: with the **corpus-only** scope (`corpusOnly`) the external tools (`web_search`, `fetch_url`, `perplexity_search`) are withdrawn entirely, and the model answers solely from the verified corpus, or declines.

## Decision pack for case files (GuIA and AIE) {#pack-de-decision-para-expedientes-guia-y-aie}

Every assistant answer can be downloaded as a **decision pack** (the "Decision pack" action under the answer): a Markdown artifact built to be attached to a public-procurement or policy case file — a ministerial office, a regulator or a DFI pastes it into Word with no rework. Five fixed sections (`src/lib/guia-pack.ts`, pure functions with tests; the export is generated entirely in the browser):

1. **Question and cited answer** — the question, the answer with numbered references `[1]`, and a purpose / intended-use line the reviewer fills in (the platform never guesses it).
2. **Cited-sources appendix** — only the sources the answer actually cites, with URL and year where present; every row declares its **origin** (`corpus` or `web (external)`: the corpus/web separation travels in the export too), and sources cited only inside a chart are listed marked as `chart`.
3. **What is NOT in the corpus** — declared gaps from signals the turn already carries: the [deterministic verification](#verificacion-de-fidelidad) (citations no tool returned, uncited figures, cited figures matching no value recorded for their source, financing terms the corpus cannot hold, contradictions between sources), the data-gap ticket, cutoffs (truncated or stopped answers), and any cite markers lacking a session record, both those removed from the prose and those that appeared only inside a chart. If the verification never ran (interrupted stream, restored conversation), the pack declares that instead of feigning a clean check; with no recorded signals the section says so explicitly — no gap or risk is ever synthesized.
4. **Human sign-off (required)** — blank by construction: reviewer name and role, date, decision (approve / revise / reject), rollback plan and monitoring plan. **Futuros auto-approves nothing**; the pack only carries weight with that signature.
5. **GuIA / public-AI stage map** — a table anchoring each pack section to the checkpoints of two public 2026 guides: Brazil's **GuIA** ([Guia Unificado de IA para o Setor Público](https://www.gov.br/governodigital/pt-br/infraestrutura-nacional-de-dados/inteligencia-artificial-1/publicacoes/guia-unificado-de-inteligencia-artificial-para-o-setor-publico-1), NIA/SGD — 7 lifecycle stages, Prospecção → Desativação, with the AIE impact assessment in stages 1–2, the rollback gate in 4 and monitoring in 6) and [CEPAL's implementation guide](https://www.cepal.org/es/publicaciones/90149-guia-implementacion-proyectos-inteligencia-artificial-sector-publico-2026) (LC/TS.2026/33). It is a thematic reading aid: Futuros is **not** certified or endorsed by either guide, and the pack does not replace whatever algorithmic impact assessment applicable regulation requires.

## On-screen citation appendix

When a turn finishes, `ChatMessage` mounts `CiteAppendix` (`src/components/chat/CiteAppendix.tsx`) under the answer, collapsed in a `<details>` that uses the same visual language as the corpus-query trace. The line visible without opening it is `§ ANEXO DE CITAS · {n}`, where `{n}` is how many resolved rows the export numbers. Resolved `web-` rows add `{n} outside the corpus` on that same line. A `[?]` row (a cited id with no session record) is counted separately as `{n} without a record` and is left out of the outside-corpus count: there is no record to classify as external. A row the export does not number (a chart point that carries `cite` but no value, which `fencesToText` does not re-emit) shows as `{n} unnumbered`.

Every id cited in the prose or in a `futuros:viz` fence is a row, in first-cited order, deduped without regard to case. The `[n]` on a resolved row is the same one `toBriefing()` and `answerToWorkbook()` print in `src/lib/chat-export.ts`: both walk the text after `fencesToText` (chart cites that have a value come back out as `[[cite:id]]`) and resolve the id case-insensitively. A row with no record renders as `[?]` and opens the provenance drawer.

The row's link follows `linkGradeFor` (`src/lib/cite-link-grade.ts`). Grade `record` (the record's own URL) and grade `deep` (a parameterized `url_template`) render as a link. Grade `portal` (only a landing page can be reconstructed) shows no URL: the copy says the publisher offers no per-record link, and the control opens the drawer, where that page is offered and labeled as a portal.

## Handoffs {#handoffs}

The assistant is not a dead end. It can hand control to analytical surfaces: to **`/explorar`** to query the data with SQL in the browser (DuckDB-WASM), and to an **embed board** (`/embed/board`) to pin and share a set of findings with their provenance intact. The same corpus is exposed to external agents via the [MCP server](../dev/mcp): the chat's corpus tools plus two MCP-only ones (`get_series`, `resolve_citations`).

The close is also action, not just data: every substantive answer ends with a **"how to improve"** lever and a `futuros:pilots` block of 1–3 validated pilot cards, with explicit rules for omitting it (clarifications, refusals, no data, questions that are already about pilots). And after each answer come **3–4 suggested follow-up questions**, generated best-effort by the cheap model (Haiku), even when the answer was truncated. The full envelope of an answer: cited prose (with its table, if it compares) → visualization → workbench/board link → pilots → follow-ups.

---

In one sentence: the assistant turns a corpus with provenance into answers that declare their own confidence, correct what they cannot support, and say where their inference runs. The honesty discipline that governs it is detailed in [Methodology and honesty](./metodologia).
