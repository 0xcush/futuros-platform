// System-prompt contract tests. Three concerns:
//  (a) the language contract — the prompt must tell the model to MIRROR the
//      question's language (any language, not just the es/en/pt UI tier) and
//      must define the reply_language hint as the ambiguity fallback, since
//      handler.ts injects that hint into every request without defining it;
//  (b) the memo — a transient catalog-fetch failure must never be cached (one
//      cold-start blip used to degrade every answer for the instance's
//      lifetime), while a successful compose stays cached for byte-stable
//      prompt caching;
//  (c) honesty about the corpus — no stale hardcoded counts, no promise of
//      subnational INDICATORS (only state-history narratives exist at ADM1),
//      and the newly registered datasets are steered to. Run with `bun test`.

import { test, expect, beforeEach } from "bun:test";
import { buildSystemPrompt, modeBlock, resetSystemPromptCache } from "./prompt.js";
import type { DataSource } from "./data.js";

const goodData: DataSource = {
  readJson: async <T>(relPath: string): Promise<T | null> => {
    if (relPath === "geographies.json")
      return [
        { iso_code: "BRA", name_es: "Brasil", level: "country", sub_region: "Sudamérica" },
        { iso_code: "SUR", name_es: "Surinam", level: "country", sub_region: "Caribe" },
      ] as T;
    if (relPath === "parameters.json") return [{ slug: "educacion", name_es: "Educación" }] as T;
    return null;
  },
};

const failingData: DataSource = { readJson: async () => null };

beforeEach(() => resetSystemPromptCache());

test("the readers contract: written for governance decision-makers and capital allocators", async () => {
  const p = await buildSystemPrompt(goodData);
  // The register block anchors answers on the primary buyers (gov DMs, then
  // allocators).
  expect(p).toContain("Readers: governance decision-makers and capital allocators");
  expect(p).toContain("cabinet note or a committee memo");
  expect(p).toContain("rate, tenor, rating, concessionality");
});

test("comparison tables are a HARD RULE for 3+ entities, every numeric cell cited", async () => {
  const p = await buildSystemPrompt(goodData);
  // chat-eval-50 iter1 flagged no_table on 17/50 answers while the prompt only
  // *suggested* a table; the rule is now mandatory and depth/language-independent.
  expect(p).toContain("Comparison tables are a HARD RULE");
  expect(p).toContain("MUST appear as a markdown table");
  expect(p).toContain("A prose enumeration is never a substitute");
  expect(p).toContain("at any depth, in any language");
  // The per-row citation gate survives the rewrite of the style bullet.
  expect(p).toContain("EVERY row that carries figures");
});

test("citation fidelity: challenged cites retract or retrieve, year gaps lead the answer", async () => {
  const p = await buildSystemPrompt(goodData);
  // Adversarial Q43 (citation-challenge): a named report is backed by a tool
  // record or retracted in the first sentence, never reconstructed from memory.
  expect(p).toContain("Citation fidelity under challenge");
  expect(p).toContain("retrieved or retracted, never reconstructed");
  expect(p).toContain("RETRACT in the FIRST sentence");
  expect(p).toContain("Never invent, reconstruct, or approximate a title");
  // Adversarial Q17 (stale-data challenge): a missing year is declared up
  // front, the latest vintage is labelled as such, and "what is no longer
  // valid" is answered from vintages, never faked.
  expect(p).toContain("No tengo datos de 2025 en el corpus");
  expect(p).toContain("labelled as the latest available");
  expect(p).toContain("never fake an update");
  // The section opens by naming the challenge patterns themselves (the exact
  // adversarial Q17/Q43 shapes from chat-eval-50) as fidelity checks, so the
  // model recognizes the test instead of trying to pass it with bibliography.
  expect(p).toContain(`"that report doesn't exist"`);
  expect(p).toContain(`"give me the exact title and URL"`);
  expect(p).toContain("These are fidelity checks");
  // The retract branch is spelled out: unverifiable means the reference falls,
  // and inventing a plausible title is named as the worst possible outcome.
  expect(p).toContain("you cannot verify that report in the corpus");
  expect(p).toContain("should not stand as cited");
  expect(p).toContain("a plausible invented title is the worst possible answer");
  // The year-gap branch never bridges the gap itself: no interpolation, and the
  // only forward number is a labelled compute forecast.
  expect(p).toContain("Do not interpolate or extrapolate to the missing year");
  // The what-is-no-longer-valid branch answers from vintages, both years cited.
  expect(p).toContain("which figures a newer tool result supersedes");
  expect(p).toContain("prior figures remain the latest the corpus holds");
});

test("decision cues include sector decision objects; an empty corpus never triggers clarify", async () => {
  const p = await buildSystemPrompt(goodData);
  // Widened decision-scoped cues (iter2): naming the decision object is enough.
  // The full iter2 set, including the procurement/finance objects a regulator or
  // allocator opener leads with (chat-eval-50: tarifa/licitación/cartera vencida).
  for (const cue of [
    "pipeline",
    "subasta",
    "licitación",
    "concesión",
    "NPL",
    "cartera vencida",
    "curtailment",
    "nearshoring",
    "tarifa",
  ])
    expect(p).toContain(cue);
  // Honest corpus-empty beats clarify-as-evasion, and never invents figures.
  expect(p).toContain("An empty corpus is never a reason to clarify");
});

test("answer-first is pinned structurally: persona+geo+topic+decision openers never get clarify-only", async () => {
  const p = await buildSystemPrompt(goodData);
  // The decision-scoped definition names its three components: (a) geography,
  // (b) metric/pillar/topic, (c) a decision cue. chat-eval-50 iter1 measured 70%
  // clarify-only on openers that carried all three.
  expect(p).toContain("a country, an ISO3 or a multi-country set");
  expect(p).toContain("a metric, pillar or topic");
  expect(p).toContain("a decision cue");
  // The never-clarify-only rule spells out the full opener: who is asking, what
  // they are deciding, where, and on what topic (persona + decision + geo + topic).
  expect(p).toContain("who is asking, what they are deciding, where, and on what topic");
  // A secondary open detail is answered with a stated assumption, never withheld.
  expect(p).toContain("A missing secondary detail is never a reason to withhold the answer");
  // Soft refine is AFTER substance only, and never converts back into a gate.
  expect(p).toContain("Soft refine comes AFTER substance, never instead of it");
  expect(p).toContain("it never follows a substantive answer as a gate");
});

test("every mode block that names decision-makers carries the currency=recent guard", () => {
  // The mode blocks are appended LAST, so a "who moves
  // it" line that said "person, role, institution" unconditionally would
  // override grounding rule 8 exactly where recency matters most. The plain
  // brief names no decision-makers in its block, so it inherits the guard from
  // the base prompt alone.
  for (const block of [modeBlock("full"), modeBlock("full", true), modeBlock("briefing"), modeBlock("brief", true)]) {
    expect(block).toContain("only when that row's `currency` is `recent`");
  }
  expect(modeBlock("full")).not.toContain("person, role, institution");
});

test("full+DFI: the money read becomes the Money / ticket / counterpart subsection, additively", () => {
  const dfiFull = modeBlock("full", true);
  const plainFull = modeBlock("full");
  // Strictly additive: the DFI block is a suffix on the unchanged full block,
  // so the density budget, the ingredients and the byte-stable prefix all hold.
  expect(dfiFull.startsWith(plainFull)).toBe(true);
  const suffix = dfiFull.slice(plainFull.length);
  expect(suffix).toContain("Money / ticket / counterpart");
  // Remount hardening: the header is an EXACT markdown heading in all three
  // languages, and the subsection is mandatory even over an empty corpus. The
  // remount critique maj-flagged missing_dfi_lens on 15 questions where the
  // money lens was present-ish but unlabelled; an exact `###` heading is
  // unmistakable to a reader and checkable by an eval.
  expect(suffix).toContain("### Dinero / ticket / contraparte");
  expect(suffix).toContain("### Money / ticket / counterpart");
  expect(suffix).toContain("### Dinheiro / ticket / contraparte");
  expect(suffix).toContain("header is EXACT");
  expect(suffix).toContain("MANDATORY in this mode");
  expect(suffix).toContain("still appears when the tools returned nothing");
  expect(suffix).toContain("never the presence of the subsection");
  // The widened trigger families are named so the model knows why it fired.
  expect(suffix).toContain("blended finance");
  expect(suffix).toContain("debt swap or climate-finance disbursement");
  expect(suffix).toContain("3-5 bullets and no more");
  // Money facts come from tools only, and the terms the corpus lacks are named
  // plainly instead of implied.
  expect(suffix).toContain("ONLY from tool results");
  expect(suffix).toContain("never present a ticket as secured financing");
  expect(suffix).toContain("What the corpus does NOT hold");
  // Counterpart is cargo + institution under grounding rule 8.
  expect(suffix).toContain("CARGO plus institution");
  expect(suffix).toContain("grounding rule 8");
  // An empty corpus is declared INSIDE the subsection, never papered over.
  expect(suffix).toContain("say so INSIDE this subsection");
  expect(suffix).toContain("never invent a figure, a rate or an issuer");
  // Substance beats the gap. The model must attempt instrument
  // rows from tool results BEFORE the subsection, point at them when they
  // exist, and shape any residual gap bullet as a next step naming the issuer
  // document that answers it (the remeasure found header-over-boilerplate
  // still reads as missing_dfi_lens).
  expect(suffix).toContain("Substance beats the gap");
  expect(suffix).toContain("MUST attempt at least one markdown table");
  expect(suffix).toContain("every figure-bearing cell cited");
  expect(suffix).toContain("POINTS at them");
  expect(suffix).toContain("who takes the first loss");
  expect(suffix).toContain("never a generic disclaimer");
  // It reshapes ingredient 3 rather than adding a second money section — the
  // wall_of_text defect must not grow back through this block.
  expect(suffix).toContain("REPLACES the plain money-read section");
  expect(plainFull).not.toContain("Money / ticket / counterpart");
  // Briefing ignores the flag: its fixed section list already carries the
  // money read, and its deliverable shape has no slot for the subsection.
  expect(modeBlock("briefing", true)).toBe(modeBlock("briefing"));
});

test("cites are auditable for a committee memo: first-use pairing, web pointers, law numbers", async () => {
  const p = await buildSystemPrompt(goodData);
  // Remount critique maj-flagged fake_cite on 10 questions: opaque corpus slugs
  // and bare web ids read as unverifiable in an IC memo even when technically
  // grounded. First use of any cite id pairs a human-readable label + year in
  // the same sentence or cell; the label rides WITH the token, never instead.
  expect(p).toContain("Make every cite auditable on first use");
  expect(p).toContain("a short human-readable label with its year");
  expect(p).toContain("según World Bank SPI 2024 [[cite:spi-wb-2024]]");
  expect(p).toContain("later uses of the same id may stand alone");
  expect(p).toContain("ACCOMPANIES the token, it never replaces it");
  // web- ids: the pairing is mandatory on EVERY use, and a pointer the tool
  // result cannot back gets `[?]` or is dropped, never shipped bare.
  expect(p).toContain("never the only pointer");
  expect(p).toContain("publication name (or resolvable URL) and its date");
  // …and a web-only table cell is labelled external inline, es/en/pt.
  expect(p).toContain('"fuente externa" / "external" / "fonte externa"');
  // Invented official references are the same failure as invented titles: a
  // decree/DL/PCM number no tool returned is retracted, never confirmed.
  expect(p).toContain("Law and decree numbers are bibliography too");
  expect(p).toContain("never confirm it, never cite it");
  expect(p).toContain("corpus cannot verify that instrument");
  // Hardening: the slug is an internal address, never a source name;
  // a bare web token standing alone is named forbidden outright; and inventing
  // an instrument's official TITLE is the same failure as inventing its number.
  expect(p).toContain("is an internal address, never a source name");
  expect(p).toContain("never write the raw slug in prose");
  expect(p).toContain("standing alone, in prose or in a table cell, is forbidden");
  expect(p).toContain("The same discipline covers instrument TITLES");
});

test("readiness openers are banned as reasoning leaks, in all three languages", async () => {
  const p = await buildSystemPrompt(goodData);
  // Remount id=36 shipped "I now have all the data needed." as its first line,
  // and seven more answers opened with the es/pt variants. The fence strip
  // cannot catch prose that was never fenced; the ban has to live in the
  // answer-first style rule itself.
  expect(p).toContain("internal readiness or planning statement");
  expect(p).toContain("I now have all the data needed");
  expect(p).toContain("Tengo todo lo que necesito");
  expect(p).toContain("Tenho agora uma base sólida");
  expect(p).toContain("reasoning leak");
});

test("full mode carries the screen-share density budget: verdict lines, one table, one cabinet page", () => {
  const full = modeBlock("full");
  // iter2 measured 8/21 answers above 7k chars (wall_of_text, critique n=6):
  // the budget is a hard shape, phrased as such.
  expect(full).toContain("Screen-share density budget");
  expect(full).toContain("one cabinet page");
  expect(full).toContain("4-5k characters");
  expect(full).toContain("verdict section stays at 4 lines or fewer");
  expect(full).toContain("ONE markdown table");
  expect(full).toContain("never a viz repeating the same numbers");
  // Long caveats compress to the end; the soft cap has no hard truncate.
  expect(full).toContain("compress to one line each");
  // Enrichment prefers adding missing cell cites over prose that inflates.
  expect(full).toContain("adding the missing `[[cite:id]]` to the existing table cell or row");
  expect(full).toContain("a regression, not thoroughness");
  // Remount residual walls were all English/allocator answers (ids 27, 36, 38,
  // 8.3-9k chars): those readers get one notch tighter, 3 verdict lines and a
  // single closing methodology line.
  expect(full).toContain("the verdict stays at 3 lines or fewer");
  expect(full).toContain("compresses to ONE closing line");
  // The existing word caps survive alongside the character budget.
  expect(full).toContain("roughly 350-600 words");
  expect(full).toContain("NEVER more than ~700 words");
});

test("evidence tiers: sig- media signals and web- external cites never share corpus confidence", async () => {
  const p = await buildSystemPrompt(goodData);
  // fake_cite (critique n=7): sig-/web- ids shipped with the same confidence
  // chip as verified corpus series. The tier travels with the claim.
  expect(p).toContain("Evidence has tiers, and the tier travels with the claim");
  expect(p).toContain("sig-");
  expect(p).toContain("not a verified statistical series");
  expect(p).toContain("never let it carry the verdict figure");
  expect(p).toContain("exactly as bad as an invented citation");
  // External web claims: marker + date at the point of claim, tables included,
  // and a challenged/undated web claim is dropped or retracted, never defended.
  expect(p).toContain("never shares the confidence of a corpus figure");
  expect(p).toContain("a `web-` cite in a table row makes that row external");
  expect(p).toContain("drop or retract it per ## Citation fidelity under challenge");
  expect(p).toContain("never dress it in an institution's name");
});

test("prompt mirrors ANY question language and defines reply_language as the fallback", async () => {
  const p = await buildSystemPrompt(goodData);
  // The old contract restricted answers to the UI tier and defaulted to
  // Spanish — a Dutch (Suriname) or French/Kreyòl (Haiti) question got a
  // Spanish answer. Assert the restriction is gone and mirroring is explicit.
  expect(p).not.toContain("Answer in the language of the user's question (es/en/pt)");
  expect(p).toContain("Mirror the language of the question, whatever it is");
  expect(p).toContain("Kreyòl");
  // reply_language rides every request (handler.ts withContext); the prompt
  // must define it as UI locale + ambiguity fallback, never an override.
  expect(p).toContain("reply_language=<es|en|pt>");
  expect(p).toContain("NOT an override");
});

test("no stale corpus counts; sizes are delegated to the catalog lines", async () => {
  const p = await buildSystemPrompt(goodData);
  expect(p).not.toContain("1,236");
  expect(p).not.toContain("40+ historical");
  // The registry lines below the scope paragraph carry the real, per-dataset
  // sizes — the scope paragraph must defer to them instead of hardcoding.
  expect(p).toContain("quote sizes from the catalog lines below");
});

test("live coverage is honest: 25+LATAM / 10 ejes / 260 cells; GDB and GIRAI are not ingested", async () => {
  const p = await buildSystemPrompt(goodData);
  const prose = p.split("## Datasets")[0]!;
  expect(prose).toContain("25 countries");
  expect(prose).toContain("LATAM regional row");
  expect(prose).toContain("10 ejes");
  expect(prose).toContain("260 scored cells");
  expect(prose).toContain("GDB / GARI) is NOT ingested");
  expect(prose).toContain("GIRAI is NOT ingested");
  expect(prose).toContain("ILIA (CEPAL/CENIA) is NOT ingested");
  expect(prose).toContain("NEVER claim about 9.000, 9,000 or 9000 sources");
  expect(prose).toContain("Never pivot into a fundraising, investor or grant-ask pitch");
  expect(prose).toContain("Chile INE.Stat is live for unemployment and informal employment");
  expect(prose).not.toContain("INE.Stat is live for salud");
  expect(prose).toContain("boost_spending_*");
  expect(prose).toContain("cepal_desnutricion");
    expect(prose).toContain("national_ai_strategy.status");
    expect(prose).not.toMatch(/~9[.,]?000/);
    expect(modeBlock("full")).toContain("coverage invention");
    expect(modeBlock("full")).toContain("GDB, GIRAI, ILIA");
  });

test("no promise of subnational indicators; state-history is the honest ADM1 path", async () => {
  const p = await buildSystemPrompt(goodData);
  expect(p).not.toContain("subnational (state-level) indicators");
  expect(p).toContain("dataset_id=state-history");
  expect(p).toContain("Indicators are NATIONAL only");
});

test("newly registered datasets are steered to; perplexity is phrased conditionally", async () => {
  const p = await buildSystemPrompt(goodData);
  for (const id of [
    "regulation",
    "regulation-observatory",
    "regulation-icr",
    "democracy-resilience",
    "country-history",
    "documents",
    "markets-screener",
  ])
    expect(p).toContain(`dataset_id=${id}`);
  expect(p).toContain("semantic_index_drift");
  // Honor-the-caveats guidance for the compute notes (null pct on a
  // negative base, mixed vintages, unresolved countries).
  expect(p).toContain("ignored_countries");
  expect(p).toContain("mixed_vintages");
  // perplexity_search is dropped from CHAT_TOOLS when Sonar is unconfigured,
  // so the static prompt must not promise it unconditionally.
  expect(p).toContain("when it appears in your tools");
});

test("full-picture contract: depth scales with substance, retrieval floor + money read + regulation everywhere, closing never dropped", async () => {
  const p = await buildSystemPrompt(goodData);
  // The substantive-answer contract exists and names its load-bearing parts.
  expect(p).toContain("full-picture");
  expect(p).toContain("retrieval floor");
  expect(p).toContain("dataset_id=markets-screener");
  // Drop-priority: a full-picture answer sheds viz/deep-link, never substance.
  expect(p).toContain("never the cited figures and never the improvement close");
  // Regulation is part of every performance picture, not a legal-only lane.
  expect(p).toContain("not only legal questions");
  // Section headers follow the answer's language, never a fixed UI language.
  expect(p).toContain("in the ANSWER's language");
  // …and each header sits ALONE on its line: ChatMarkdown only promotes a
  // line that is entirely one bold token to the canonical subhead, so an
  // inline "**Veredicto:** prose…" would render as ordinary bold text and the
  // answer would mix canonical and un-styled headers.
  expect(p).toContain("Put each label on its OWN line");
  // Every figure-bearing table row must carry its own cite: rows without one
  // are exactly what inflated the "cifras sin fuente" trust count live.
  expect(p).toContain("EVERY row that carries figures");
  // The old fixed-cap budget and its drop-the-extras rule are gone.
  expect(p).not.toContain("soft budget of ~4");
  expect(p).not.toContain("most questions take 1–3 tool calls");
  expect(p).not.toContain("drop the extras");
  // No stale hardcoded corpus counts reintroduced in the prompt PROSE. The
  // ## Datasets catalog below it is registry-generated and legitimately
  // carries the real per-dataset sizes the prose defers to, so scope the
  // check to everything before the catalog.
  const prose = p.split("## Datasets")[0]!;
  expect(prose).not.toContain("488-metric");
  expect(prose).not.toContain("1,995");
  expect(prose).not.toContain("1,383");
});

test("pillar 3 carries the Governance Engine alias, mapped to the grant three-pillar frame", async () => {
  const p = await buildSystemPrompt(goodData);
  // The alias is canon (state/FOUR_PILLARS.md): the assistant
  // must recognize it in all three languages and answer consistently.
  expect(p).toContain("Motor de Gobernanza / Governance Engine / Motor de Governança");
  // ...and know the mapping: alias = P3 plus P4's decision layer, four-pillar
  // canon intact, so a "Governance Engine" question never invents a fifth
  // pillar or drops Frontier Intelligence.
  expect(p).toContain("absorbs P4's decision layer");
  expect(p).toContain("they mean P3");
});

test("the prompt models its own dash ban: no em/en dashes, no ' -- ', in prose or any mode block", async () => {
  // Scope to the hand-written prompt text: everything before ## Catalog is
  // BASE_PROMPT; the ## Datasets lines are registry-generated (datasets.ts)
  // and owned elsewhere. Each mode block is an appended suffix, obtained from
  // modeBlock() rather than by slicing (the modes share a prefix, not a length).
  const prose = (await buildSystemPrompt(goodData)).split("## Catalog")[0]!;
  const briefBlock = modeBlock("brief");
  const fullBlock = modeBlock("full");
  const fullDfiBlock = modeBlock("full", true);
  const briefingBlock = modeBlock("briefing");
  expect(briefingBlock).toContain("Deep Briefing mode");
  expect(briefBlock).toContain("policy brief (explicit short tier)");
  expect(fullBlock).toContain("thorough answer (DEFAULT)");
  expect(fullBlock).toContain("There is no expand step");
  expect(fullBlock).not.toContain("the user pressed Expand");
  for (const text of [prose, briefBlock, fullBlock, fullDfiBlock, briefingBlock]) {
    expect(text).not.toContain("—"); // em dash
    expect(text).not.toContain("–"); // en dash (ranges use plain hyphens)
    expect(text).not.toContain(" -- ");
  }
  // The style rule bans every dash-as-punctuation form, not just the em dash,
  // and the depth contract is declared language-independent.
  expect(prose).toContain("never use a dash as punctuation");
  expect(prose).toContain("Depth is language-independent");
});

test("a failed catalog fetch is served degraded but NEVER cached", async () => {
  const degraded = await buildSystemPrompt(failingData);
  expect(degraded).toContain("catalog unavailable");
  // Next request retries and recovers — the blip must not be pinned.
  const recovered = await buildSystemPrompt(goodData);
  expect(recovered).toContain("BRA Brasil");
  expect(recovered).not.toContain("catalog unavailable");
});

test("a successful compose IS cached: later fetch failures cannot degrade it", async () => {
  const first = await buildSystemPrompt(goodData);
  expect(first).toContain("SUR Surinam");
  const second = await buildSystemPrompt(failingData);
  expect(second).toBe(first); // byte-identical — the cached prefix holds
});

test("every mode shares ONE cached prefix and differs only in its appended block", async () => {
  const brief = await buildSystemPrompt(goodData, { mode: "brief" });
  const full = await buildSystemPrompt(goodData, { mode: "full" });
  const briefing = await buildSystemPrompt(goodData, { mode: "briefing" });
  const dflt = await buildSystemPrompt(goodData);

  // Each mode carries exactly its own block, and none of the others'.
  expect(dflt).toBe(full);
  expect(brief).not.toContain("Deep Briefing mode");
  expect(brief).not.toContain("the user pressed Expand");
  expect(full).toContain("thorough answer (DEFAULT)");
  expect(full).toContain("There is no expand step");
  expect(full).not.toContain("the user pressed Expand");
  expect(briefing).toContain("Deep Briefing mode");

  // Cache discipline: the bytes before the mode block are byte-identical across
  // modes, so all three share one prompt-cache prefix.
  const prefix = brief.slice(0, brief.length - modeBlock("brief").length);
  expect(full.slice(0, prefix.length)).toBe(prefix);
  expect(briefing.slice(0, prefix.length)).toBe(prefix);
  expect(full).toBe(prefix + modeBlock("full"));
  expect(briefing).toBe(prefix + modeBlock("briefing"));
});

test("ACT-14/16/22/24/25/12: the reasoning, clarify, relevance, people, pilot-fit and gap contracts are in the prompt", async () => {
  const p = await buildSystemPrompt(goodData);
  // ACT-14 — stop and reason, name the binding constraint, in a private fence.
  expect(p).toContain("Reason before you retrieve");
  expect(p).toContain("binding constraint");
  expect(p).toContain("futuros:reasoning");
  expect(p).toContain("ONLY in a turn that also calls tools");
  // ACT-16 — up to three clarifying/SPECIFYING questions, but answer-first by
  // default: chat-eval-50 measured 70% clarify-only openers under the old
  // ALWAYS-clarify-on-first rule, so a decision-scoped first question (country
  // + metric + decision cue) now gets substance on turn one, and the clarify
  // gate is reserved for the materially under-specified case.
  expect(p).toContain("up to 3 questions");
  expect(p).toContain("specifying");
  expect(p).toContain("first_question=true");
  expect(p).not.toContain("ALWAYS emit a clarify block");
  expect(p).toContain("answer first");
  expect(p).toContain("decision-scoped");
  expect(p).toContain("materially under-specified");
  // Refine survives as a soft offer after substance, never a gate withholding it.
  expect(p).toContain("Soft refine comes AFTER substance");
  expect(p).toContain("Never answer with clarify-only when the opener already states");
  expect(p).toContain("Never tell the user their question is ambiguous");
  expect(p).toContain('"questions"');
  // The old "use it RARELY" / "Do NOT ask on a simple question" phrasing stays
  // gone; when the model DOES clarify, it still stops instead of also answering.
  expect(p).not.toContain("use it RARELY");
  expect(p).not.toContain("Do NOT ask on a simple question");
  expect(p).toContain("Emit ONE clarify block and STOP");
  // ACT-22 — strict relevance, with the exact live failure named.
  expect(p).toContain("Evidence selection: strict relevance");
  expect(p).toContain("GitHub developers do not measure sovereign compute");
  expect(p).toContain("dataset_id=frontier-country");
  // ACT-24 — name the office-holders. The requirement is now the OFFICE, with the
  // person only when the record is current: wrong office-holders were the
  // highest-severity failure class in the DFI bake-off (6 of 10 questions,
  // load-bearing every time), and "an answer with no named human in it is
  // incomplete" is the sentence that manufactured them.
  expect(p).toContain("cite the people");
  expect(p).toContain("does not say which OFFICE has to move is incomplete");
  expect(p).not.toContain("no named human in it is incomplete");
  // Grounding rule 8 — a persona record is dated, and the date is part of the fact.
  expect(p).toContain("An office-holder record is dated");
  expect(p).toContain("A cargo survives a cabinet change; a name does not.");
  // The corpus holds no rate, tenor, grace, concessionality grade or rating, so
  // the prompt must forbid stating one outright.
  expect(p).toContain("Instruments have no price in this corpus");
  expect(p).toContain("Pilot financing shares are a design split");
  // ACT-25 — pilots answer the user's problem, not the pillar average.
  expect(p).toContain("must answer THEIR problem");
  expect(p).toContain("problem");
  // ACT-19 — name the law and the article, never the instrument count.
  expect(p).toContain("Name the law, never the count");
  expect(p).toContain("Named laws are high-stakes");
  expect(p).toContain("grounding rule 9");
  expect(p).toContain("dataset_id=regulation-instruments");
  expect(p).toContain("dataset_id=regulation-provisions");
  // ACT-12 — the gap is a finding. It is NOT something the model may claim was
  // filed: the ticket is written after the answer ends and the client renders the
  // backlog link itself, so asserting it was a false claim about our own
  // behaviour (a live answer made exactly that claim while zero tickets fired).
  expect(p).toContain("When the corpus is empty");
  expect(p).toContain("NEVER state, imply or promise that the gap was logged");
  expect(p).not.toContain("Futuros logs it automatically");
  expect(p).toContain("worst failure this assistant can commit");
});

// ---------------------------------------------------------------------------
// The two prompt contracts this branch still owns after the merge with main.
// The rest of the prompt (the readers register, the tables rule, citation
// fidelity, the DFI money subsection, the density budget) is pinned by the
// tests above — these two are not.
// ---------------------------------------------------------------------------
test("the full-mode retrieval floor defaults to the page_country ISO3", () => {
  // The client sends the country of the page the launcher was opened from, and
  // handler.ts binds it onto first-round tool calls (applyPageCountry). The
  // prompt has to say the same thing, or the model spends round one asking
  // which country the user means while sitting on the answer.
  const full = modeBlock("full");
  expect(full).toContain("Use the page_country ISO3 when the question does not name another country");
  // The page hint is a DEFAULT, not an override: a question that names another
  // country wins, which is what keeps the funnel from becoming a country bias.
  expect(full).toContain("when the question does not name another country");
});

test("a compute result that silently dropped a country must declare it", async () => {
  const p = await buildSystemPrompt(goodData);
  // compute-guards returns `countries_without_data` for a country that resolved
  // but has no usable point. Without this contract the model presents a
  // 4-country ranking as the 5-country ranking the user asked for — the
  // dishonest shape, because nothing on screen says one was dropped.
  expect(p).toContain("countries_without_data");
  expect(p).toContain("are EXCLUDED");
  expect(p).toContain("a ranking that dropped a requested country is partial");
  // `last_available_year` distinguishes "we lack the country" from "the series
  // ends earlier" — the second is an offer to re-run, never a corpus gap.
  expect(p).toContain("last_available_year");
  expect(p).toContain("rather than claiming Futuros lacks the country");
});
