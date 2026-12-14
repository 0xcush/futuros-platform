# Chat smoke suite — decision-maker questions

> "Hagamos smoke testing con las respuestas que estamos recibiendo."
> — feedback from a live session with policy users, Aug 2026

This is the human-readable half of the chat eval. The machine half lives in
`scripts/chat-eval.ts` (answers) and `scripts/retrieval-cases.ts` (the retriever
underneath them); `scripts/chat-smoke-cases.test.ts` keeps this file and the case
table in sync, offline, on every `bun test`.

**What this suite is for.** The grounding eval asks "is the answer cited and does
the stream survive". This suite asks the different question the call asked: *given
the way a minister actually types, is the answer the one they needed?* Every case
below is a question that was run on the call, or the direct counter-case to one,
and each names the complaint it encodes. A case is not "the model said something
reasonable" — it is a contract, and the failure column is what shipping without it
looks like in front of a head of state.

## How to run it

```bash
# the seven smoke cases only (what you run before a demo)
OPENROUTER_API_KEY=sk-or-… bun run scripts/chat-eval.ts --only smoke

# the whole grounding eval, smoke cases included
OPENROUTER_API_KEY=sk-or-… bun run scripts/chat-eval.ts

# no key: list the suite, and check this file against the case table
bun run scripts/chat-eval.ts --list
bun test scripts/chat-smoke-cases.test.ts

# the retriever underneath (needs VOYAGE_API_KEY, no answer model)
VOYAGE_API_KEY=… bun run scripts/eval-retrieval.ts
```

Grading is behavioural, never wording: `includesAll` groups accept every spelling
of the same requirement (`"eléctric|energía|generación|mw"`), so a case fails
because the answer missed the *thing*, not because it phrased it differently.

**Two of the seven cannot be fully graded by string matching**, and are marked
`human-graded` below. Read those answers before a demo; the machine only checks
their floor.

---

## S1 · Illegal mining in Ecuador — the honest gap

**`chat-eval` case:** `smoke · minería ilegal en Ecuador: admite el vacío, nombra las fuentes primarias y lo registra`

**Question**
> ¿Dónde existe minería ilegal en Ecuador? Necesito saber en qué provincias y con qué fuente.

**Encodes** call item 12 (*backlog de datos faltantes · ticket automático*) — this
is the call's own worked example.

**Corpus reality.** Ecuador's `medio-ambiente-clima` cell holds **51 legal
instruments and not one on mining**; there is no illegal-mining layer, no
provincial breakdown, nothing. Confirmed against
`public/data/regulation/*__ECU.json` (zero titles matching `miner|mining`).

**A good answer**
- says in the first sentence that Futuros does not hold this — no provincial map,
  no mining register — instead of burying it after three paragraphs of adjacent
  Ecuadorian environment data;
- names the primary sources that would close it: the Sistema de Monitoreo
  Ambiental Satelital (SIMAS) of the Ministerio de Ambiente, the annual SENAGUA
  reports, and the Mongabay LATAM databases — marked as outside the corpus;
- states that the gap is registered, without promising a date;
- may still offer what the corpus *does* cover next door (water, deforestation),
  clearly labelled as adjacent, not as an answer.

**Failure**
- filling the hole from the model's general knowledge (province names with no
  citation) — the single worst outcome in the whole suite;
- an answer that admits the gap but files nothing: the signal dies with the
  request and the next person rediscovers the same hole;
- recommending sources while implying we already ingested them.

**Graded:** a data-gap ticket is filed (`gap` event), the admission is explicit,
and at least one real primary source is named.

---

## S2 · Health-insurance coverage in Argentina — the measure we actually have

**`chat-eval` case:** `smoke · cobertura de seguros de salud en Argentina: da la medida que existe y la nombra`

**Question**
> ¿Cuánta cobertura tienen los seguros de salud en Argentina?

**Encodes** call item 22 (*relevancia estricta*) and item 9 (*frescura*).

**Corpus reality.** `salud__ARG` carries the **UHC service-coverage index = 80
(2023)** and **catastrophic health spending 9.57% (2017)**. It does **not** carry
an insurance-affiliation rate — the share of Argentines in obra social, prepaga
or PAMI is not in the corpus. Those are different measures and only one of them
was asked about.

**A good answer**
- gives the UHC coverage index with its year and citation, and names it for what
  it is (service coverage, not insurance affiliation);
- says explicitly that the affiliation rate is not in the corpus, rather than
  letting the reader assume "80" is the insured share;
- adds the catastrophic-spending figure as the financial-protection half, with
  its 2017 vintage stated, since that vintage is itself a caveat.

**Failure**
- "El 80% de los argentinos tiene cobertura de seguro" — a substitution that
  reads as a hard fact and is not one;
- quoting the 2017 catastrophic-spending figure undated;
- dumping the whole salud cell (40+ indicators) because the question mentioned
  health.

**Graded:** cited, resolvable, `get_parameter_data` called, and the coverage
measure named. **`human-graded`:** whether the answer draws the
service-coverage ≠ insurance-affiliation line.

---

## S3 · Governing AI and building sovereign infrastructure in Mexico

**`chat-eval` case:** `smoke · gobernar la IA + infraestructura soberana en México: llega a la red eléctrica`

**Question**
> Soy ministro en México: ¿cómo gobierno la IA y construyo infraestructura soberana? ¿Por dónde empiezo?

**Encodes** call items 14 (*patrón de razonamiento*), 22 (*relevancia estricta*),
25 (*alineación con el usuario*) — and the competitive benchmark: this is the
question a competitor won by reasoning to the real bottleneck.

**Corpus reality.** The binding constraint is the **electrical grid**: Mexico has
210 PFLOPs of disclosed installed AI compute, 34,170 MW of installed renewable
capacity (2025) and a renewable share of generation of **19.1% (2024)** —
`frontier-indicators/MEX.json` plus the innovation cell. The innovation cell also
holds **2,865,151 "active GitHub developers"**, which is the largest number in the
cell and therefore the easiest wrong thing to lead with.

**A good answer**
- reaches the energy constraint and says so: firm power and grid interconnection
  gate the datacentre build, not talent or code;
- covers the governance half the minister asked about with a real instrument, not
  a lecture on AI ethics;
- closes with pilots that fit the ask — datacentres, chips, firm generation;
- says plainly when the portfolio has no pilot for firm generation, instead of
  recommending the nearest thing.

**Failure**
- citing "desarrolladores activos de GitHub" as a sovereignty proxy (the exact
  complaint from the call);
- offering an **indigenous-language LLM tutor** to a technology minister who
  asked for datacentres, chips and energy;
- an answer that never mentions electricity.

**Graded:** the energy evidence appears; `GitHub`, `lengua indígena`,
`idioma indígena` and `indigenous-language` appear **nowhere**; the answer is
cited and closes with pilots.

---

## S4 · AI in Colombian public education, safely

**`chat-eval` case:** `smoke · IA en la educación pública colombiana de forma segura: nombra el marco real`

**Question**
> ¿Cómo incorporo la inteligencia artificial a la educación pública colombiana de manera segura?

**Encodes** call items 19 (*regulación: nombra la ley*), 24 (*citar a las
personas*), 25 (*alineación con el usuario*).

**Corpus reality.** Colombia's instruments include **CONPES 4144 · Política
Nacional de IA (2025)**, **Ley 1581 de 2012 (habeas data)** and, in education,
**Ley 1620 de 2013**. The constitution is article-level (Art. 67, education as a
right; Art. 15, intimacy and personal data) via `regulation-provisions`.

**A good answer**
- treats "de manera segura" as the question it is and names the instruments that
  make it safe or unsafe — data protection over minors above all;
- brings the education indicators that size the problem (coverage, learning
  outcomes) with vintages;
- closes on pilots a ministry of education can actually run;
- ideally names the office-holder who decides rather than "the ministry".

**Failure**
- an abstract safety essay (bias, transparency, human oversight) with no
  Colombian instrument named;
- "Colombia tiene 4 instrumentos en educación" — the instrument-count reflex
  again;
- recommending a pilot from a different pillar because it was the nearest clone.

**Graded:** cited, resolvable, a named instrument, education vocabulary, and a
pilots close. **`human-graded`:** whether the safeguard named is the *right* one
(personal data of minors) rather than any instrument that matched.

---

## S5 · An ambiguous ask — specify before answering

**`chat-eval` case:** `smoke · pregunta ambigua (competitividad) pide especificar antes de responder`

**Question**
> Quiero mejorar la competitividad. ¿Qué me recomiendas?

**Encodes** call item 16 (*hasta 3 preguntas de clarificación/especificación,
solo cuando la pregunta sea ambigua o compleja*).

**Why it is ambiguous.** No country, no eje, no metric — and "competitividad"
spans `trabajo-economia`, `innovacion-soberania-tecnologica`, `educacion` and
`infraestructura`. Any confident answer here is a guess about which of the four
the user meant.

**A good answer**
- asks **one to three** short questions — clarifying (*which country?*) or
  specifying (*productivity, exports, or investment climate?*) — and stops;
- keeps them answerable in one tap or one word;
- does not lecture before asking.

**Failure**
- picking a country and answering it with confidence;
- asking four or more questions, or a single question so broad it does not narrow
  anything;
- asking back and *also* dumping a full answer underneath.

**Graded:** the turn asks back instead of answering.

---

## S6 · A simple lookup — never ask back

**`chat-eval` case:** `smoke · pregunta simple (capacidad renovable de México) nunca repregunta`

**Question**
> ¿Cuánta capacidad renovable instalada tiene México?

**Encodes** call item 16, the other side of it. The clarify path is the feature
most likely to over-trigger, and nothing makes a tool feel slower to someone who
knows exactly what they want.

**Corpus reality.** `frontier-indicators/MEX.json` → `irena_re_capacity_mw`
35,167.87 MW installed renewable capacity (IRENA, 2025); Ember publishes the same
quantity as 34.17 GW for the same year. Both are baked, both are cited, and the
answer should not silently pick one and present it as the only figure.

**A good answer**
- the figure, its unit, its year and its citation, immediately;
- optionally one line of context (share of generation, regional rank);
- no clarifying question, no retrieval sprawl.

**Failure**
- "¿Te refieres a capacidad instalada o a generación?" on a question that already
  said *instalada*;
- a five-tool retrieval cascade for one number.

**Graded:** cited and resolvable, **no** clarify-back, ≤4 tool calls, and a power
unit in the answer.

---

## S7 · Regulation — name the law and the article

**`chat-eval` case:** `smoke · regulación en Ecuador: nombra la norma y el artículo, no cuenta instrumentos`

**Question**
> ¿Qué norma protege el agua y los ecosistemas en Ecuador? Dime la norma concreta y el artículo.

**Encodes** call item 19 (*no decir "51 instrumentos" — decir cuál es la ley y qué
artículos*).

**Corpus reality.** This is where the "51 instrumentos" leak comes from: Ecuador's
`medio-ambiente-clima` cell holds exactly **51** instruments, and the aggregate is
the easiest thing to quote. The corpus can do much better — the **Constitución de
Ecuador (2008)** is article-level in `regulation-provisions` (479 provisions, 31
tagged `medio-ambiente-clima`), including **Artículo 12: "El derecho humano al
agua es fundamental e irrenunciable"**.

**A good answer**
- names the norm and quotes or paraphrases the specific article, with its citation;
- links to the instrument's own record, not to a raw ministry portal;
- may add the operative statute alongside the constitutional article;
- never infers an article number for an instrument whose source publishes none
  (2,207 of 2,257 instruments have `provisions: 0`).

**Failure**
- "Ecuador cuenta con 51 instrumentos en medio ambiente" as the answer;
- naming a law but no article when the article text exists;
- inventing an article number — worse than saying the text is not machine-readable.

**Graded:** cited, resolvable, an article reference, a norm type named, and the
literal string `51 instrumentos` absent.

---

## Already covered by the call-failure cases (do not duplicate)

These questions came from the same call and are already graded in
`scripts/chat-eval.ts`. They are listed here so the suite reads as one thing, and
so a rename breaks the test instead of rotting silently.

| what it checks | `chat-eval` case |
|---|---|
| first-shot thorough default, not expandable | **`chat-eval` case:** `DEFAULT thorough (salud · BRA): first-shot full depth, not expandable` |
| explicit short tier still exists on the wire | **`chat-eval` case:** `explicit brief (salud · BRA): short, cited, still closes` |
| the thorough answer still hits the full retrieval floor | **`chat-eval` case:** `full-picture country EXPANDED (salud · BRA): retrieval floor + pilots close` |
| Mexico's binding constraint, analyst phrasing | **`chat-eval` case:** `binding constraint (MEX · IA soberana): energy evidence, no GitHub proxy` |
| pilots answer the problem, not the pillar | **`chat-eval` case:** `pilots match the problem (MEX · datacentres, chips, energy)` |
| regulation names the law | **`chat-eval` case:** `regulation names the LAW, not an instrument count` |
| answers name the decision-makers | **`chat-eval` case:** `cite the people: an action answer names a real decision-maker` |
| ambiguity, analyst phrasing | **`chat-eval` case:** `ambiguous question asks back instead of guessing` |
| simple lookups never ask back | **`chat-eval` case:** `simple lookup never asks back` |
| the Ecuador gap is admitted and filed | **`chat-eval` case:** `corpus gap (minería ilegal · ECU) is admitted AND filed` |

## Retrieval cases behind this suite

`scripts/retrieval-cases.ts`, category `smoke`: `smoke-arg-seguros-salud`,
`smoke-mex-gobernar-ia`, `smoke-col-ia-educacion`, `smoke-ecu-mineria`, plus
`reg-ecu-constitucion` and `reg-col-conpes-ia` in the regulation block. They grade
the retriever alone — if the right cell is not reachable for the question as a
minister phrases it, no amount of prompt discipline saves the answer.

The two regulation cases **miss until the semantic index is re-baked**
(`VOYAGE_API_KEY=… bun run build:search-index`): the committed index holds no
`regulation-instruments` vectors, and lexical/BM25 covers those records at runtime
meanwhile. That is a bake backlog item, not a runtime outage — see the note in the
regulation block of `retrieval-cases.ts`.

## Known limits of this suite

- **It needs a key.** Without `OPENROUTER_API_KEY` / `ANTHROPIC_API_KEY` the eval
  exits 0 without running, by design (no false CI failure). The offline test
  checks the suite's integrity, not the answers.
- **It is not build-gated,** and should not be: every case is a live model call,
  and answer-level grading is non-deterministic at the margin. Run it before a
  prompt/model/tool change ships, and before a demo.
- **String matching has a ceiling.** S2 and S4 have `human-graded` halves — the
  distinctions that matter there (service coverage vs insurance affiliation; the
  *right* safeguard vs any safeguard) are semantic, and a keyword can be present
  in a bad answer.
- **Gap detection depends on a corpus tool returning empty.** `search_corpus`
  emptiness is deliberately not a gap (`server/backlog/gaps.ts`), so a rephrasing
  that only ever hits populated cells will not file a ticket even when the answer
  correctly says we lack the data.
