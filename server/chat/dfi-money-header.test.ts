// Deterministic money-header enforcement tests (upgraded after
// remeasuring). The prompt-only FULL_DFI_BLOCK mandate measured 2 of 17
// majority-flagged answers with the exact header in production, so
// ensureMoneySection became the injection backstop, and a remeasure
// showed the backstop fires but its three identical gap lines still read as
// missing_dfi_lens. The module is now substance-aware, so every direction is
// load-bearing: a missed injection re-opens the defect, a doubled subsection
// is a new wall_of_text one, and a gap bullet where instrument rows exist
// above wastes the substance the model already produced.
// Pure fixtures, no network. Run with `bun test`.

import { test, expect } from "bun:test";
import {
  detectAnswerLang,
  ensureMoneySection,
  hasMoneySection,
  isThinMoneyBody,
  needsMoneyEnrichment,
  scanMoneySubstance,
  MONEY_HEADERS,
} from "./dfi-money-header.js";
import { verifyGrounding, detectFinancialTerms } from "./faithfulness.js";

const ES_ANSWER =
  "**Veredicto**\nEl corpus registra un único instrumento de primera pérdida para la región, con años de datos citados [[cite:bz-bb-01]].\n\n" +
  "| Instrumento | Año | Estado |\n|---|---|---|\n| Garantía parcial | 2024 [[cite:bz-bb-01]] | activo |\n\n" +
  "El resto de la arquitectura no está en el corpus y ya lo dije arriba.";

const EN_ANSWER =
  "**Verdict**\nThe corpus holds three debt series for this benchmark, each with its year and source [[cite:weo-cri]].\n\n" +
  "The rest of the trajectory is not in the corpus, and that gap is stated plainly.";

const PT_ANSWER =
  "**Veredicto**\nO corpus não possui uma série de curtailment do ONS; a lacuna está declarada [[cite:ons-bra]].\n\n" +
  "O que existe já está citado acima, com seus anos.";

// An answer that already carries committee substance: an instrument table
// naming issuer + instrument + ticket range — the shape the eval critics
// wanted the money subsection to point at instead of denying.
const ES_TABLE_ANSWER =
  "**Veredicto**\nHay dos ventanas reales para esta operación [[cite:fin-cat-01]].\n\n" +
  "| Emisor | Instrumento | Ticket |\n|---|---|---|\n" +
  "| BID Invest | Préstamo senior | US$20M a US$50M [[cite:fin-cat-01]] |\n" +
  "| IFC | Garantía parcial | hasta US$15M [[cite:fin-cat-02]] |\n\n" +
  "La elegibilidad final la resuelve cada emisor.";

test("an es DFI answer without the subsection gains the EXACT es heading and the honest-gap bullets", () => {
  const out = ensureMoneySection(ES_ANSWER, "es");
  expect(out).toContain(MONEY_HEADERS.es);
  expect(out.startsWith("**Veredicto**")).toBe(true);
  // The original prose and its cites survive untouched.
  expect(out).toContain("[[cite:bz-bb-01]]");
  // The bullets admit the gap without inventing: no ticket, rate, tenor or
  // issuer, and the instruments-have-no-price fact stated as corpus fact.
  expect(out).toContain("nunca financiamiento comprometido");
  expect(out).toContain("concesionalidad no están en ningún resultado de herramienta");
  expect(out).toContain("cargo más institución");
  // The gap is allocator-shaped — each bullet names the issuer
  // document that answers it, and the first-loss ask closes the subsection.
  expect(out).toContain("documentos del directorio del emisor");
  expect(out).toContain("Primera pérdida");
  expect(out).toContain("tramo junior");
});

test("the injected section carries ZERO digits, so grounding sees no new uncited figure", () => {
  const before = verifyGrounding(ES_ANSWER, new Set(["bz-bb-01"]));
  const out = ensureMoneySection(ES_ANSWER, "es");
  const after = verifyGrounding(out, new Set(["bz-bb-01"]));
  expect(after.uncited_figures).toBe(before.uncited_figures);
  expect(after.claims).toBe(before.claims);
  // …and nothing for the fabricated-terms detector either.
  const injected = out.slice(ES_ANSWER.indexOf("El resto"));
  expect(/\d/.test(injected.slice(injected.indexOf("###")))).toBe(false);
  expect(detectFinancialTerms(out)).toEqual(detectFinancialTerms(ES_ANSWER));
});

/* ── POST-828 · substance-aware injection ──────────────────────────────────── */

test("an answer with an instrument table gains a subsection that POINTS at the rows, not the stock gap", () => {
  const out = ensureMoneySection(ES_TABLE_ANSWER, "es");
  expect(out).toContain(MONEY_HEADERS.es);
  // The subsection points at the rows and echoes the issuers already written.
  expect(out).toContain("las filas ya presentadas nombran emisor, instrumento y rango de ticket");
  expect(out).toContain("(BID Invest, IFC)");
  // The stock denial line does NOT ship when the substance exists above.
  expect(out).not.toContain("no confirma para esta decisión un ticket");
  // The honest first-loss line is still a gap admission, never a number.
  expect(out).toContain("quién toma el tramo junior de esta estructura");
  // Still zero digits in the injected section (issuer names carry none).
  expect(/\d/.test(out.slice(out.indexOf(MONEY_HEADERS.es)))).toBe(false);
  // The model's table above is untouched.
  expect(out).toContain("| BID Invest | Préstamo senior | US$20M a US$50M [[cite:fin-cat-01]] |");
});

test("scanMoneySubstance: instrument rows need an instrument word AND an amount; issuers are echoed from rows", () => {
  expect(scanMoneySubstance(ES_TABLE_ANSWER)).toEqual({ rows: true, issuers: ["BID Invest", "IFC"] });
  // A year in a table row is not an amount (ES_ANSWER's 2024 row stays out).
  expect(scanMoneySubstance(ES_ANSWER).rows).toBe(false);
  // Prose mentioning a loan and an amount is narrative, not a row.
  expect(scanMoneySubstance("El préstamo llegó a US$40M según la nota.").rows).toBe(false);
  // A bullet naming an instrument with an amount is a row.
  expect(scanMoneySubstance("- Préstamo BNDES de hasta R$300 mil por proyecto.").rows).toBe(true);
});

test("the gap bullets name issuers already written above, when any exist", () => {
  const withIssuerProse =
    "**Veredicto**\nEl BID y la IFC evalúan la operación, sin instrumento confirmado en el corpus [[cite:x-01]].";
  const out = ensureMoneySection(withIssuerProse, "es");
  // Gap path (no instrument rows), but the ask names the issuers above.
  expect(out).toContain("no confirma para esta decisión un ticket");
  expect(out).toContain("Empezar por los documentos de BID, IFC, ya nombrados arriba.");
});

/* ── POST-828 · thin-body upgrade under an existing exact header ───────────── */

test("an exact header whose body is only boilerplate is upgraded in place, never doubled", () => {
  const thin =
    `**Veredicto**\nHay una ventana para esto [[cite:a-1]].\n\n${MONEY_HEADERS.es}\n\n` +
    "- Futuros no tiene ticket ni instrumento para esto todavía.\n\n" +
    "**Qué funciona**\nUn precedente regional [[cite:b-2]].";
  const out = ensureMoneySection(thin, "es");
  expect(out.split(MONEY_HEADERS.es).length).toBe(2); // exactly one header
  // The boilerplate body became the allocator-shaped gap read.
  expect(out).toContain("Primera pérdida");
  expect(out).toContain("hoja de términos vigente");
  expect(out).not.toContain("no tiene ticket ni instrumento para esto todavía");
  // The sections around the body survive untouched.
  expect(out).toContain("**Veredicto**\nHay una ventana para esto [[cite:a-1]].");
  expect(out).toContain("**Qué funciona**\nUn precedente regional [[cite:b-2]].");
});

test("an exact header with an EMPTY body is filled, substance-aware against the text above", () => {
  const empty = `${ES_TABLE_ANSWER}\n\n${MONEY_HEADERS.es}\n`;
  const out = ensureMoneySection(empty, "es");
  expect(out.split(MONEY_HEADERS.es).length).toBe(2);
  expect(out).toContain("las filas ya presentadas nombran emisor");
  expect(out).toContain("(BID Invest, IFC)");
});

test("an exact header with a substantive body lacking first-loss gets the stack ask APPENDED", () => {
  for (const [lang, header] of Object.entries(MONEY_HEADERS) as Array<["es" | "en" | "pt", string]>) {
    const text = `**Veredicto**\nAlgo citado.\n\n${header}\n\n- Ticket: US$5M a US$20M del catálogo [[cite:fin-cat]].\n`;
    const out = ensureMoneySection(text, lang);
    expect(out).toContain("Ticket: US$5M a US$20M del catálogo [[cite:fin-cat]].");
    expect(out.split(header).length).toBe(2);
    // First-loss ask is appended; the original ticket bullet stays.
    expect(out.toLowerCase()).toMatch(/primera p[eé]rdida|first[\s-]loss|primeira perda/);
  }
});

test("an exact header whose body already carries first-loss is never touched", () => {
  const text =
    `**Veredicto**\nAlgo citado.\n\n${MONEY_HEADERS.es}\n\n` +
    "- Ticket: US$5M a US$20M del catálogo [[cite:fin-cat]].\n" +
    "- Primera pérdida: el corpus no registra quién toma el tramo junior; preguntar al emisor.\n";
  expect(ensureMoneySection(text, "es")).toBe(text);
});

test("needsMoneyEnrichment: stock gap and missing first-loss both need work", () => {
  expect(needsMoneyEnrichment("")).toBe(true);
  expect(needsMoneyEnrichment("- Futuros no tiene ticket ni instrumento para esto todavía.")).toBe(true);
  expect(needsMoneyEnrichment("- Ticket e instrumento: el corpus de Futuros no confirma para esta decisión un ticket.")).toBe(true);
  expect(needsMoneyEnrichment("- Ticket: US$5M del catálogo.")).toBe(true); // digits but no first-loss
  expect(needsMoneyEnrichment("- Primera pérdida: el fondo toma el tramo junior.")).toBe(false);
  expect(needsMoneyEnrichment("- Ticket: el corpus de Futuros no confirma para esta decisión un ticket.\n- Primera pérdida: el fondo toma el tramo junior.")).toBe(false);
});

test("a money table UNDER the header without first-loss is enriched (post-or-raised residual)", () => {
  const under =
    `**Veredicto**\nHay ventana.\n\n${MONEY_HEADERS.es}\n\n` +
    "| Emisor | Instrumento | Ticket |\n|---|---|---|\n" +
    "| BID Lab | Préstamo | US$5M [[cite:fin-01]] |\n" +
    "| GCF | Grant | US$10M [[cite:fin-02]] |\n";
  const out = ensureMoneySection(under, "es");
  expect(out.split(MONEY_HEADERS.es).length).toBe(2);
  expect(out).toContain("| BID Lab | Préstamo | US$5M [[cite:fin-01]] |");
  expect(out).toContain("Primera pérdida");
  // Substance path because rows sit under the header too.
  expect(out).toMatch(/tramo junior|primera pérdida/i);
});

test("isThinMoneyBody: figures, cites, issuer names or a first-loss read all count as substance", () => {
  expect(isThinMoneyBody("")).toBe(true);
  expect(isThinMoneyBody("- Futuros no tiene ticket ni instrumento para esto todavía.")).toBe(true);
  expect(isThinMoneyBody("- Ticket de US$5M del catálogo.")).toBe(false);
  expect(isThinMoneyBody("- El instrumento citado [[cite:fin-01]] cubre esto.")).toBe(false);
  expect(isThinMoneyBody("- La ventana del BID Invest cubre este rango.")).toBe(false);
  expect(isThinMoneyBody("- La primera pérdida la toma el fondo climático.")).toBe(false);
});

test("the section is injected BEFORE the trailing closing fences, keeping pilots last", () => {
  const withPilots =
    ES_ANSWER + '\n\n```futuros:pilots\n{ "lead": "Para mover esto:", "pilots": [{ "slug": "x", "why": "y" }] }\n```';
  const out = ensureMoneySection(withPilots, "es");
  const header = out.indexOf(MONEY_HEADERS.es);
  const fence = out.indexOf("```futuros:pilots");
  expect(header).toBeGreaterThan(-1);
  expect(header).toBeLessThan(fence);
});

test("a close VARIANT suppresses injection: the server never doubles the money read", () => {
  // Bold-label form (ChatMarkdown renders bold-only lines as subheads).
  const bold = "**Veredicto**\nDato [[cite:x]].\n\n**Dinero / ticket / contraparte**\n\n- El ticket va del catálogo.";
  expect(ensureMoneySection(bold, "es")).toBe(bold);
  // Reworded heading, deeper level, English.
  const reworded = "**Verdict**\nFact [[cite:x]].\n\n#### Money, ticket and counterpart\n\n- Ticket range from the catalog.";
  expect(ensureMoneySection(reworded, "en")).toBe(reworded);
  expect(hasMoneySection(bold)).toBe(true);
  expect(hasMoneySection(reworded)).toBe(true);
});

test("the heading matches the ANSWER's language, not the UI locale", () => {
  // Q36/Q38 shape: English answer under an es locale gets the English heading.
  expect(ensureMoneySection(EN_ANSWER, "es")).toContain(MONEY_HEADERS.en);
  expect(ensureMoneySection(EN_ANSWER, "es")).not.toContain(MONEY_HEADERS.es);
  // Q44-50 shape: Portuguese answer, es locale.
  expect(ensureMoneySection(PT_ANSWER, "es")).toContain(MONEY_HEADERS.pt);
});

test("detectAnswerLang calls the three eval languages and falls back when too thin", () => {
  expect(detectAnswerLang(ES_ANSWER, "en")).toBe("es");
  expect(detectAnswerLang(EN_ANSWER, "es")).toBe("en");
  expect(detectAnswerLang(PT_ANSWER, "es")).toBe("pt");
  expect(detectAnswerLang("42", "pt")).toBe("pt");
  expect(detectAnswerLang("", "en")).toBe("en");
});

test("pure and stable: same input, same output; empty input unchanged", () => {
  expect(ensureMoneySection(ES_ANSWER, "es")).toBe(ensureMoneySection(ES_ANSWER, "es"));
  expect(ensureMoneySection("", "es")).toBe("");
  expect(ensureMoneySection("   ", "es")).toBe("   ");
  // Idempotent: enforcing an already-enforced answer changes nothing, on the
  // gap path, the substance path, and the thin-body upgrade path alike.
  for (const fixture of [ES_ANSWER, ES_TABLE_ANSWER, EN_ANSWER, PT_ANSWER]) {
    const once = ensureMoneySection(fixture, "es");
    expect(ensureMoneySection(once, "es")).toBe(once);
  }
});

// ── Issuer echo: one institution, one name ──────────────────────────────────
// Deduping by lowercased STRING let the same bank through twice under two
// aliases; the full 50-question eval set has three money blocks (ids 20, 38, 41)
// whose echo reads "CAF, BID, IDB". To an allocator that is the tell that the
// block was generated rather than reasoned.

const ALIAS_ANSWER =
  "**Veredicto**\nEl BID publica su cartera proyecto a proyecto y CAF solo agregados.\n\n" +
  "El IDB Climate Finance Dataset es granular; CAF no publica un equivalente.\n\n" +
  "¿Quieres que busque el Joint Summary MDB para las cifras bajo taxonomía compartida?";

test("BID and IDB are one institution: the echo never lists the same bank twice", () => {
  const out = ensureMoneySection(ALIAS_ANSWER, "es");
  const body = out.slice(out.indexOf(MONEY_HEADERS.es));
  const echo = body.match(/documentos de ([^.]+),? ya nombrados arriba/)?.[1] ?? "";
  expect(echo).toContain("BID");
  expect(echo).not.toContain("IDB");
  // and the third slot goes to a genuinely different institution
  expect(echo).toContain("CAF");
});

test("the alias table folds the other paired names, and never merges distinct windows", () => {
  const pairs: Array<[string, string]> = [
    ["BCIE", "CABEI"],
    ["Banco Mundial", "World Bank"],
    ["IFC", "International Finance Corporation"],
    ["GCF", "Green Climate Fund"],
  ];
  for (const [a, b] of pairs) {
    const text = `Los emisores relevantes son ${a} y ${b} para esta operación.\n\n¿Seguimos con el desglose?`;
    const out = ensureMoneySection(text, "es");
    const echo = out.match(/documentos de ([^.]+),? ya nombrados arriba/)?.[1] ?? "";
    expect(echo).toContain(a);
    expect(echo).not.toContain(b);
  }
  // BID Invest and BID Lab are separate windows with separate tickets: they
  // must NOT collapse into BID.
  const distinct = "Participan BID Invest y BID Lab en la estructura.\n\n¿Seguimos?";
  const echo = ensureMoneySection(distinct, "es").match(/documentos de ([^.]+),? ya nombrados arriba/)?.[1] ?? "";
  expect(echo).toContain("BID Invest");
  expect(echo).toContain("BID Lab");
});

// ── Placement: the money read belongs inside the answer, not after it ───────
// With no closing fence the injection landed at the very END of the text —
// after the answer's own sign-off. id=20 is exactly that shape and both judges
// scored it missing_dfi_lens AND generic_filler despite money_header=true.

test("the injected subsection goes BEFORE the answer's closing question", () => {
  const out = ensureMoneySection(ALIAS_ANSWER, "es");
  const header = out.indexOf(MONEY_HEADERS.es);
  const offer = out.indexOf("¿Quieres que busque el Joint Summary");
  expect(header).toBeGreaterThan(-1);
  expect(offer).toBeGreaterThan(header);
  // the answer still ends on its next step, not on boilerplate
  expect(out.trimEnd().endsWith("?")).toBe(true);
});

test("a closing FENCE still wins over the closing question (block order is unchanged)", () => {
  const text = `${ALIAS_ANSWER}\n\n\`\`\`futuros:pilots\nslug: x\n\`\`\``;
  const out = ensureMoneySection(text, "es");
  expect(out.indexOf(MONEY_HEADERS.es)).toBeLessThan(out.indexOf("```futuros:pilots"));
  expect(out.indexOf("¿Quieres que busque")).toBeLessThan(out.indexOf(MONEY_HEADERS.es));
});

test("only a real sign-off is treated as one: a trailing table, heading or list keeps its place", () => {
  const tails: string[] = [
    "| País | Monto |\n|---|---|\n| Chile | US$5M |",
    "## Próximos pasos",
    "- ¿Seguimos con Chile?",
    `Un párrafo final larguísimo que no es una despedida sino análisis sustantivo ${"y sigue ".repeat(60)}¿no?`,
  ];
  for (const tail of tails) {
    const text = `Los emisores son CAF y BNDES.\n\n${tail}`;
    const out = ensureMoneySection(text, "es");
    expect(out.indexOf(MONEY_HEADERS.es)).toBeGreaterThan(out.indexOf(tail.slice(0, 12)));
  }
});

test("a one-paragraph answer that is itself a question never gets the money read first", () => {
  const text = "¿Querés que compare CAF y BNDES en la próxima vuelta?";
  const out = ensureMoneySection(text, "es");
  expect(out.indexOf(text)).toBe(0);
  expect(out.indexOf(MONEY_HEADERS.es)).toBeGreaterThan(0);
});

test("placement stays idempotent and adds no figures or financial terms", () => {
  const once = ensureMoneySection(ALIAS_ANSWER, "es");
  expect(ensureMoneySection(once, "es")).toBe(once);
  const before = verifyGrounding(ALIAS_ANSWER, new Set());
  const after = verifyGrounding(once, new Set());
  expect(after.uncited_figures).toBe(before.uncited_figures);
  expect(detectFinancialTerms(once).length).toBe(detectFinancialTerms(ALIAS_ANSWER).length);
});
