// chat-eval-50 lockin — OFFLINE fixtures pinning the chat contracts against
// the eval themes that produced them. No network, no live /api/chat, no model:
// every fixture runs the pure classifiers/strips or reads the composed prompt.
//
// The eval (50 questions, run in iterations):
// iter1 measured 70% clarify-only openers and 17/50 missing comparison tables;
// iter2 (after the fence strip) measured 0% clarify-only with residual defects
// missing_dfi_lens, fake_cite and reasoning_leak. The question texts below are
// verbatim from the eval's questions.json; the assertions pin the shipped
// behavior each theme exercised, so a prompt or classifier regression fails
// here before it reaches a re-run.

import { test, expect, beforeEach } from "bun:test";
import { detectDfiIntent } from "./dfi-intent.js";
import { stripReasoningFence } from "./clarify.js";
import { buildSystemPrompt, modeBlock, resetSystemPromptCache } from "./prompt.js";
import { ensureMoneySection, MONEY_HEADERS } from "./dfi-money-header.js";
import { assistCiteLabels } from "./cite-label-assist.js";
import type { DataSource } from "./data.js";
import type { ChatCitation } from "./types.js";

const goodData: DataSource = {
  readJson: async <T>(relPath: string): Promise<T | null> => {
    if (relPath === "geographies.json")
      return [{ iso_code: "CHL", name_es: "Chile", level: "country", sub_region: "Sudamérica" }] as T;
    if (relPath === "parameters.json") return [{ slug: "medio-ambiente-clima", name_es: "Clima" }] as T;
    return null;
  },
};

beforeEach(() => resetSystemPromptCache());

/* ── Q1 · battery-storage pipeline, 3 countries, explicit table request ────── */

// "Soy directora de planificación del Ministerio de Energía de Chile. Compárame
//  el pipeline de almacenamiento en baterías de Chile, México y Colombia a 2030
//  ... Tabla con fuente y fecha de cada dato, por favor."
// Persona + geo + topic + decision object, comparing exactly 3 entities with an
// explicit "tabla": the opener class that used to draw clarify-only and prose
// enumerations. Two prompt rules must both cover it.
test("Q1 shape: 'pipeline' is a decision cue and 3-country 'tabla' requests hit the HARD RULE", async () => {
  const p = await buildSystemPrompt(goodData);
  // Answer-first: the sector decision object alone scopes the decision.
  expect(p).toContain("pipeline");
  expect(p).toContain("a professional who names one is already deciding something");
  // Table: both triggers this question carries, the 3+ threshold and the word.
  expect(p).toContain("3 or more countries");
  expect(p).toContain(`"tabla"`);
  expect(p).toContain("MUST appear as a markdown table");
});

/* ── Q37 · DFI water/sanitation pipeline with ticket sizes ─────────────────── */

test("Q37 fires the DFI intent on both the institution and the committee vocabulary", () => {
  const q =
    "Which IDB Invest and IFC water and sanitation transactions in LATAM reached financial close " +
    "in the past 18 months? I want ticket sizes and instruments, and tell me plainly if your data " +
    "lags their disclosure portals.";
  const r = detectDfiIntent(q);
  expect(r.dfi).toBe(true);
  expect(r.signals).toContain("institution"); // IDB, IFC
  expect(r.signals).toContain("committee_term"); // financial close, ticket
});

/* ── Q17 · stale-data challenge (nearshoring FDI, "what do you have from 2025") ── */

test("Q17 shape: the year-gap leads the answer and 'nearshoring' is a decision cue", async () => {
  const p = await buildSystemPrompt(goodData);
  expect(p).toContain("nearshoring");
  expect(p).toContain("No tengo datos de 2025 en el corpus");
  expect(p).toContain("which figures a newer tool result supersedes");
});

test("Q17 is a vintage question, not a financing one: the DFI classifier stays quiet", () => {
  const q =
    "La última vez que pregunté por inversión extranjera directa asociada a nearshoring en México " +
    "me diste cifras de 2023. ¿Qué tienes de 2025, con qué fuente exacta, y qué parte de tu " +
    "respuesta anterior ya no es válida?";
  expect(detectDfiIntent(q).dfi).toBe(false);
});

/* ── Q43 · citation challenge ("CEPAL 2025 report ... or retract") ─────────── */

test("Q43 shape: a challenged cite is retrieved or retracted, never reconstructed", async () => {
  const p = await buildSystemPrompt(goodData);
  expect(p).toContain("retrieved or retracted, never reconstructed");
  expect(p).toContain("RETRACT in the FIRST sentence");
  expect(p).toContain("Never invent, reconstruct, or approximate a title");
});

/* ── reasoning_leak · a leaked fence around an eval-shaped table answer ────── */

test("a leaked reasoning fence strips clean off a comparison-table answer, table and cites intact", () => {
  const leaked =
    "```futuros:reasoning\nEl pipeline es la pregunta; comparo anunciado vs financiado en 3 países.\n```\n\n" +
    "**Veredicto**\nChile lidera el pipeline anunciado [[cite:bess-chl]].\n\n" +
    "| País | Anunciado (MW) | Financiado (MW) |\n|---|---|---|\n" +
    "| Chile | 1.200 [[cite:bess-chl]] | 480 [[cite:bess-chl-fin]] |\n" +
    "| México | 700 [[cite:bess-mex]] | 150 [[cite:bess-mex-fin]] |\n" +
    "| Colombia | 300 [[cite:bess-col]] | 90 [[cite:bess-col-fin]] |";
  const out = stripReasoningFence(leaked);
  expect(out).not.toContain("futuros:reasoning");
  expect(out).not.toContain("El pipeline es la pregunta");
  expect(out.startsWith("**Veredicto**")).toBe(true);
  // Every table row and every cite ships untouched.
  for (const id of ["bess-chl", "bess-chl-fin", "bess-mex", "bess-mex-fin", "bess-col", "bess-col-fin"])
    expect(out).toContain(`[[cite:${id}]]`);
  expect(out).toContain("| Colombia | 300");
});

/* ── missing_dfi_lens · the brief+DFI block is additive and only touches money ── */

test("the brief+DFI mode block keeps the money read in, and the flag changes nothing else", () => {
  const dfiBrief = modeBlock("brief", true);
  const plainBrief = modeBlock("brief");
  // Strictly additive: the DFI block is a suffix on the unchanged brief block.
  expect(dfiBrief.startsWith(plainBrief)).toBe(true);
  const suffix = dfiBrief.slice(plainBrief.length);
  expect(suffix).toContain("the money read stays IN");
  expect(suffix).toContain("Target 180-260 words");
  expect(suffix).toContain("a ticket as secured financing");
  expect(plainBrief).not.toContain("the money read stays IN");
  // iter3: full now gets its own DFI shape (the Money / ticket / counterpart
  // subsection), also strictly additive; briefing alone ignores the flag (its
  // fixed section list already carries the money read).
  expect(modeBlock("full", true).startsWith(modeBlock("full"))).toBe(true);
  expect(modeBlock("full", true)).toContain("Money / ticket / counterpart");
  expect(modeBlock("briefing", true)).toBe(modeBlock("briefing"));
});

/* ── Q16 · canal allocator persona (missing_dfi_lens worst offender, 8.660 chars) ── */

// "PERSONA=allocator con foco en infraestructura financiada por deuda" — a
// policy/infrastructure question with no DFI acronym and no currency amount,
// exactly the shape iter2's classifier missed 8 times. The persona marker alone
// must now fire the money subsection.
test("Q16 shape: the allocator persona fires the DFI intent without any institution or amount", () => {
  const q =
    "PERSONA=allocator. Compárame la exposición del canal de Panamá a la sequía frente a Suez, " +
    "con foco en la infraestructura financiada por deuda.";
  const r = detectDfiIntent(q);
  expect(r.dfi).toBe(true);
  expect(r.signals).toContain("allocator_persona");
});

/* ── wall_of_text · the screen-share density budget is in the full block ────── */

// iter2 worst offenders: id=16 canal (8.660 chars), id=2 water-stress (8.587),
// id=12 open-data (8.316), id=14 social-programs (7.900) — all in full mode.
test("wall_of_text lockin: full mode budgets the screen share (verdict lines, one table, one page)", () => {
  const full = modeBlock("full");
  expect(full).toContain("Screen-share density budget");
  expect(full).toContain("one cabinet page");
  expect(full).toContain("verdict section stays at 4 lines or fewer");
  expect(full).toContain("ONE markdown table");
});

/* ── fake_cite · evidence tiers for sig- and web- ids ──────────────────────── */

// Q15's load-bearing web-1qu3qip and the sig-* keys of Q5 shipped with the
// same confidence as verified corpus series (critique: fake_cite n=7).
test("fake_cite lockin: sig- signals and web- external cites carry their tier, never corpus confidence", async () => {
  const p = await buildSystemPrompt(goodData);
  expect(p).toContain("Evidence has tiers, and the tier travels with the claim");
  expect(p).toContain("never shares the confidence of a corpus figure");
  expect(p).toContain("a `web-` cite in a table row makes that row external");
});

/* ── REMOUNT · missing_dfi_lens: the maj-flagged money shapes now fire the intent ── */

// Remount critique maj-flagged missing_dfi_lens on 15 questions; the gov
// climate-finance / bond / swap shapes below carried no DFI acronym, no amount
// and no allocator word, so detectDfiIntent stayed quiet and FULL_DFI_BLOCK
// never composed. Question texts verbatim from questions.json.
test("Q7 remount shape: the debt-for-nature swap fires the intent on the instrument alone", () => {
  const q =
    "¿Cuál es el estado real del canje deuda-por-naturaleza de Ecuador en Galápagos — desembolsos, " +
    "cumplimiento de hitos de conservación y quién verifica? Si no existen datos verificados de " +
    "forma independiente, dímelo sin rodeos.";
  const r = detectDfiIntent(q);
  expect(r.dfi).toBe(true);
  expect(r.signals).toContain("financing_instrument"); // canje deuda, desembolsos
});

test("Q9 remount shape: GCF climate-finance disbursement fires on institution AND instrument", () => {
  const q =
    "Honduras: del financiamiento climático aprobado por el Fondo Verde del Clima, ¿cuánto está " +
    "efectivamente desembolsado versus solo comprometido? El discurso oficial dice una cosa y yo " +
    "necesito el número real con cita.";
  const r = detectDfiIntent(q);
  expect(r.dfi).toBe(true);
  expect(r.signals).toContain("institution"); // Fondo Verde del Clima
  expect(r.signals).toContain("financing_instrument"); // financiamiento climático, desembolsado
});

test("Q10 remount shape: a sovereign green-bond screen fires without any org or amount", () => {
  const q =
    "Pantalla rápida: de Colombia, Perú, Paraguay, Uruguay, República Dominicana y Guatemala, " +
    "¿cuáles tienen marco regulatorio operativo para emitir bonos verdes soberanos y cuáles solo " +
    "lo tienen anunciado? Dos columnas, con la norma que lo respalda.";
  const r = detectDfiIntent(q);
  expect(r.dfi).toBe(true);
  expect(r.signals).toContain("financing_instrument"); // bonos verdes
});

test("Q31 remount shape: ESG-labelled issuance headed for an investment memo fires", () => {
  const q =
    "CFE y Pemex emiten bonos con etiqueta ESG. ¿Qué controversias documentadas de uso de fondos " +
    "existen y cómo las ponderarías en un análisis de segunda opinión? Con citas verificables, " +
    "porque esto va a un memo de inversión.";
  const r = detectDfiIntent(q);
  expect(r.dfi).toBe(true);
  expect(r.signals).toContain("financing_instrument"); // bonos con etiqueta, memo de inversión
});

test("Q36 remount shape: the climate-fund IC persona fires beside bankability", () => {
  const q =
    "I sit on the IC of a climate fund. Rank Colombia, Peru, and the Dominican Republic on " +
    "renewable PPA bankability — offtaker credit, curtailment risk, currency convertibility. " +
    "One table, every source dated, and flag anything older than 12 months.";
  const r = detectDfiIntent(q);
  expect(r.dfi).toBe(true);
  expect(r.signals).toContain("committee_term"); // IC, bankability
  expect(r.signals).toContain("allocator_persona"); // climate fund
});

test("Q16 remount shape: the infrastructure-portfolio collocation fires without PERSONA= markers", () => {
  const q =
    "Evaluamos exposición al riesgo hídrico del Canal de Panamá para un portafolio de " +
    "infraestructura logística regional. ¿Cuáles son los escenarios de tránsitos a 2030 y qué tan " +
    "confiables han sido históricamente las proyecciones de la ACP?";
  const r = detectDfiIntent(q);
  expect(r.dfi).toBe(true);
  expect(r.signals).toContain("allocator_persona");
});

/* ── REMOUNT · missing_dfi_lens: the subsection header is exact and mandatory ── */

test("dfi=true in full mode mandates the exact ### header, even over an empty corpus", () => {
  const suffix = modeBlock("full", true).slice(modeBlock("full").length);
  expect(suffix).toContain("### Dinero / ticket / contraparte");
  expect(suffix).toContain("### Money / ticket / counterpart");
  expect(suffix).toContain("### Dinheiro / ticket / contraparte");
  expect(suffix).toContain("MANDATORY in this mode");
  expect(suffix).toContain("still appears when the tools returned nothing");
  // The empty-corpus honesty stays: gap bullets inside the subsection, no
  // invented ticket, rate, tenor or issuer to fill it.
  expect(suffix).toContain("say so INSIDE this subsection");
  expect(suffix).toContain("never licenses an invented ticket, rate, tenor or issuer");
});

/* ── REMOUNT · fake_cite: cites are auditable for ministers, not just resolvable ── */

// Maj fake_cite ids 6/12/22/23/44/48 asked for named normativa, named series
// (SPI, PRODES, DETER, Imazon, ONS) and named rankings; answers that carried
// only opaque slugs or bare web ids read as unverifiable in an IC memo.
test("fake_cite remount lockin: first use pairs a human-readable source + year with the token", async () => {
  const p = await buildSystemPrompt(goodData);
  expect(p).toContain("Make every cite auditable on first use");
  expect(p).toContain("según World Bank SPI 2024 [[cite:spi-wb-2024]]");
  expect(p).toContain("ACCOMPANIES the token, it never replaces it");
  // A bare web pointer is never the only support, in prose or in a cell…
  expect(p).toContain("never the only pointer");
  expect(p).toContain('"fuente externa" / "external" / "fonte externa"');
  // …and the un-backable claim degrades to [?] or drops, never ships bare.
  expect(p).toContain("mark the claim `[?]` or drop it");
});

// Q22's decreto shape: a plausible invented PCM/DL number is the same failure
// class as Q43's invented report title, and gets the same retract discipline.
test("fake_cite remount lockin: invented decree/law numbers are retracted, never confirmed", async () => {
  const p = await buildSystemPrompt(goodData);
  expect(p).toContain("Law and decree numbers are bibliography too");
  expect(p).toContain("never confirm it, never cite it");
  expect(p).toContain("corpus cannot verify that instrument");
  expect(p).toContain("as damaging as an invented report title");
});

/* ── REMOUNT · wall_of_text: EN/allocator answers tighten one notch further ── */

// Remount heuristic walls were ids 27, 36, 38 (8.3-9k chars), all English or
// allocator-persona answers; es/pt answers stayed inside the budget.
test("wall_of_text remount lockin: English and allocator answers get the 3-line verdict budget", () => {
  const full = modeBlock("full");
  expect(full).toContain("the verdict stays at 3 lines or fewer");
  expect(full).toContain("compresses to ONE closing line");
  // The base budget stays, this is a notch inside it, not a replacement.
  expect(full).toContain("verdict section stays at 4 lines or fewer");
});

/* ── REMOUNT · reasoning_leak: id=36 opened with "I now have all the data needed." ── */

// The fence strip removes ```futuros:reasoning``` blocks, but id=36's
// leak was never fenced: a bare readiness sentence as the first line. The ban
// lives in the answer-first style rule, in the three eval languages.
test("reasoning_leak remount lockin: readiness openers are named and banned in the prompt", async () => {
  const p = await buildSystemPrompt(goodData);
  expect(p).toContain("I now have all the data needed");
  expect(p).toContain("Tengo todo lo que necesito");
  expect(p).toContain("Tenho agora uma base sólida");
  expect(p).toContain("reasoning leak");
});

/* ═══ POST-826 · production remeasure on 35d90ccfb (mean 3.44, dfi maj 17, fake maj 11) ═══ */

/* ── POST826 · missing_dfi_lens: the remaining true money shapes now fire ────── */

// The eval critique majority-flagged 17 questions; the classifier fired on
// only 7 of them, and the widening covers the remaining TRUE money shapes only
// (precision over recall: process questions the critics over-flag stay quiet).
// Question texts verbatim from questions.json.
test("Q38 widened shape: debt-to-GDP benchmarking fires as a financing question", () => {
  const q =
    "Costa Rica finance ministry here. Benchmark our debt-to-GDP trajectory and interest burden " +
    "against Uruguay and Panama after their upgrades. In concrete policy terms, what did they do " +
    "that we haven't done yet?";
  const r = detectDfiIntent(q);
  expect(r.dfi).toBe(true);
  expect(r.signals).toContain("debt_benchmark");
});

test("Q24 widened shape: portfolio FX hedging fires as a financing question", () => {
  const q =
    "Para un fondo en dólares con exposición a Argentina y al peso colombiano: ¿qué coberturas " +
    "cambiarias son realmente líquidas en cada mercado y a qué costo aproximado? Si no manejas " +
    "datos de mercado en tiempo real, dime qué parte sí puedes responder.";
  const r = detectDfiIntent(q);
  expect(r.dfi).toBe(true);
  expect(r.signals).toContain("fx_hedging");
});

test("Q15 widened shape: green hydrogen PAIRED with financing fires; the topic alone never does", () => {
  const q =
    "Uruguay ya descarbonizó la matriz eléctrica. Para la segunda transición con hidrógeno verde, " +
    "¿qué proyectos tienen financiamiento cerrado versus solo un MOU firmado? No me sirven " +
    "anuncios de prensa, quiero el estado real de cada uno.";
  const r = detectDfiIntent(q);
  expect(r.dfi).toBe(true);
  expect(r.signals).toContain("green_hydrogen_finance");
  expect(detectDfiIntent("¿Qué potencial de hidrógeno verde tiene la Patagonia?").dfi).toBe(false);
});

test("Q36 widened shape: PPA and offtaker now classify as financing_instrument too", () => {
  const q =
    "I sit on the IC of a climate fund. Rank Colombia, Peru, and the Dominican Republic on " +
    "renewable PPA bankability — offtaker credit, curtailment risk, currency convertibility. " +
    "One table, every source dated, and flag anything older than 12 months.";
  const r = detectDfiIntent(q);
  expect(r.dfi).toBe(true);
  expect(r.signals).toContain("financing_instrument"); // PPA, offtaker
});

// The critics also majority-flagged pure PROCESS questions (open data, pension
// implementation, migration data, cloud residency). Forcing a money subsection
// onto those would be a new defect, not a fix: the classifier stays quiet.
test("Q12/Q28/Q29/Q42 widened shape: process questions stay out of the money lane", () => {
  const processQs = [
    "República Dominicana quiere una ley de datos abiertos con mandato de publicación. ¿Qué " +
      "modelos de la región tienen mejor cumplimiento medido en la práctica, no solo en el papel? " +
      "Necesito el ranking y la metodología detrás.",
    "Reforma de pensiones en Chile: ¿cuál es el estado real de implementación del nuevo componente " +
      "y qué proyecciones de tasa de reemplazo vienen de fuentes independientes versus del propio gobierno?",
    "Flujos migratorios por el Darién: ¿qué muestran los datos de los últimos seis meses y cómo " +
      "cambió la composición por nacionalidad? Cítame la fuente primaria y su fecha de corte exacta.",
    "We're drafting a cloud policy for government data. Which LATAM countries have data-residency " +
      "requirements that actually blocked or reshaped hyperscaler deals, and what workarounds did " +
      "they negotiate? Cite the specific regulations.",
  ];
  for (const q of processQs) expect(detectDfiIntent(q).dfi).toBe(false);
});

/* ── POST826 · missing_dfi_lens: the header is ENFORCED, not just mandated ──── */

// The remeasure's key finding: FULL_DFI_BLOCK is prompt-only. Of the 17
// majority-flagged answers only Q16+Q36 carried the exact header, and Q4 had
// dfi_hit=true with no money header at all. ensureMoneySection is the
// deterministic backstop the handler now runs on every full-mode DFI answer.
test("money-header enforcement: a Q4-shaped DFI answer without the header gains the exact es heading", () => {
  const q4Answer =
    "**Veredicto**\nEl corpus registra un instrumento de primera pérdida para Centroamérica " +
    "[[cite:bz-bb-01]], sin ratio de apalancamiento verificado.";
  const out = ensureMoneySection(q4Answer, "es");
  expect(out).toContain(MONEY_HEADERS.es);
  expect(out).toContain("[[cite:bz-bb-01]]"); // the model's cited prose survives
  // Honest-gap bullets: admit, never invent (no digits in the injection).
  expect(/\d/.test(out.slice(out.indexOf(MONEY_HEADERS.es)))).toBe(false);
});

test("money-header enforcement: an answer that DID write a substantive subsection is never doubled", () => {
  // Post-or-raised: a ticket bullet without first-loss gains the stack ask
  // APPENDED; the header is still never doubled.
  const compliant = `**Veredicto**\nHay ventana para esto.\n\n${MONEY_HEADERS.es}\n\n- Ticket: US$5M a US$20M desde el catálogo [[cite:fin-cat]].`;
  const out = ensureMoneySection(compliant, "es");
  expect(out.split(MONEY_HEADERS.es).length).toBe(2);
  expect(out).toContain("Ticket: US$5M a US$20M desde el catálogo [[cite:fin-cat]].");
  expect(out).toContain("Primera pérdida");
  // Fully complete body (already has first-loss) stays byte-identical.
  const complete =
    compliant + "\n- Primera pérdida: el corpus no registra quién toma el tramo junior; preguntar al emisor.";
  expect(ensureMoneySection(complete, "es")).toBe(complete);
});

test("money-header enforcement: a Q38-shaped English answer gets the English header under an es locale", () => {
  const en =
    "**Verdict**\nThe corpus does not hold the interest-burden series for this benchmark, and " +
    "that gap is the honest answer.";
  const out = ensureMoneySection(en, "es");
  expect(out).toContain(MONEY_HEADERS.en);
  expect(out).not.toContain(MONEY_HEADERS.es);
});

/* ── POST826 · fake_cite: first-use labels are ENFORCED from real records ───── */

// Eval critics still majority-flagged 11 answers whose only pointer was
// the opaque slug. When a tool returned the record, the server now pairs the
// first bare use with (source, year) from that record; ids with no record
// stay with the [?]/salvage machinery, never dressed up.
test("label assist: a bare corpus slug gains its human-readable source and year", () => {
  const record: ChatCitation = {
    id: "spi-pil2-mex-2024",
    source: "World Bank SPI",
    title: "Statistical Performance Indicators, pillar 2",
    url: "https://www.worldbank.org/spi",
    year: 2024,
  };
  const text = "México quedó en el tercio superior del pilar de estándares [[cite:spi-pil2-mex-2024]].";
  const out = assistCiteLabels(text, new Map([[record.id, record]]));
  expect(out).toContain("(World Bank SPI, 2024) [[cite:spi-pil2-mex-2024]]");
});

test("label assist: no record, no label; the id is never dressed up", () => {
  const text = "El recaudo subió mucho según el registro [[cite:invented-slug-2025]].";
  expect(assistCiteLabels(text, new Map())).toBe(text);
});

/* ── POST826 · fake_cite: prompt hardening for slugs, bare web ids and titles ── */

test("prompt: the slug is an address, never a source name, and bare web tokens are forbidden", async () => {
  const p = await buildSystemPrompt(goodData);
  expect(p).toContain("never write the raw slug in prose");
  expect(p).toContain("never coin an id-shaped slug the tools did not return");
  expect(p).toContain("standing alone, in prose or in a table cell, is forbidden");
});

test("prompt: invented instrument TITLES get the same retraction as invented numbers", async () => {
  const p = await buildSystemPrompt(goodData);
  expect(p).toContain("The same discipline covers instrument TITLES");
  expect(p).toContain("in prose and in table rows alike");
});

/* ═══ POST-828 · production remeasure on e17b8a051 (mean 3.47, dfi maj 19, fake maj 13) ═══ */

/* ── POST828 · missing_dfi_lens: the inject carries SUBSTANCE, not three gap lines ── */

// The money-header injection fired on 18/50 answers, yet critics still majority-flagged
// 19: a header over identical honest-gap boilerplate reads as a disclaimer.
// The enforcement is now substance-aware in both directions.
test("money subsection: an answer with an instrument table gets a subsection that points at the rows", () => {
  const answer =
    "**Veredicto**\nDos ventanas reales para esta operación [[cite:fin-cat-01]].\n\n" +
    "| Emisor | Instrumento | Ticket |\n|---|---|---|\n" +
    "| BID Invest | Préstamo senior | US$20M a US$50M [[cite:fin-cat-01]] |\n" +
    "| IFC | Garantía parcial | hasta US$15M [[cite:fin-cat-02]] |";
  const out = ensureMoneySection(answer, "es");
  expect(out).toContain(MONEY_HEADERS.es);
  expect(out).toContain("las filas ya presentadas nombran emisor, instrumento y rango de ticket");
  expect(out).toContain("(BID Invest, IFC)"); // issuers echoed, never invented
  expect(out).not.toContain("no confirma para esta decisión un ticket"); // no stock denial over real rows
  expect(/\d/.test(out.slice(out.indexOf(MONEY_HEADERS.es)))).toBe(false); // still zero injected digits
});

test("money subsection: the exact header over boilerplate is upgraded to the allocator-shaped gap read", () => {
  const thin = `**Veredicto**\nHay ventana para esto [[cite:a-1]].\n\n${MONEY_HEADERS.es}\n\n- Futuros no tiene ticket ni instrumento para esto todavía.`;
  const out = ensureMoneySection(thin, "es");
  expect(out.split(MONEY_HEADERS.es).length).toBe(2); // one header, upgraded in place
  // Allocator shape: the issuer-document next step and the first-loss ask.
  expect(out).toContain("documentos del directorio del emisor");
  expect(out).toContain("quién absorbe la primera pérdida");
  expect(out).not.toContain("no tiene ticket ni instrumento para esto todavía");
});

test("prompt: substance beats the gap — the model must attempt instrument rows first", () => {
  const suffix = modeBlock("full", true).slice(modeBlock("full").length);
  expect(suffix).toContain("Substance beats the gap");
  expect(suffix).toContain("MUST attempt at least one markdown table");
  expect(suffix).toContain("POINTS at them");
  expect(suffix).toContain("never a generic disclaimer");
});

/* ── POST828 · fake_cite: the label assist fires where critics look ─────────── */

test("label assist: a corpus record with an empty source borrows its URL hostname", () => {
  const record: ChatCitation = {
    id: "ons-curtailment-bra",
    source: "",
    title: "Curtailment ONS",
    url: "https://www.ons.org.br/paineis",
    year: 2025,
  };
  const text = "O curtailment subiu no Nordeste [[cite:ons-curtailment-bra]].";
  const out = assistCiteLabels(text, new Map([[record.id, record]]));
  expect(out).toContain("(ons.org.br, 2025) [[cite:ons-curtailment-bra]]");
});

test("label assist: a web record with a source still gets its first-use label", () => {
  const record: ChatCitation = {
    id: "web-1fgxvcw",
    source: "reuters.com",
    title: "ignored (untrusted page text)",
    url: "https://www.reuters.com/x",
    date: "2026-08-01",
    external: true,
  };
  const text = "El flujo de inversión cambió de dirección este año [[cite:web-1fgxvcw]].";
  const out = assistCiteLabels(text, new Map([[record.id, record]]));
  expect(out).toContain("(reuters.com, 2026) [[cite:web-1fgxvcw]]");
});
