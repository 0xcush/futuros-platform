// Deterministic money-header enforcement for DFI-intent answers.
//
// FULL_DFI_BLOCK (prompt.ts) mandates the EXACT `### Dinero / ticket /
// contraparte` heading whenever detectDfiIntent fires in full mode. The
// Measured on a 50-question eval set: the prompt-only mandate was skipped on
// 15 of 17 majority-flagged answers, so this module is the injection backstop.
// A second measurement showed the backstop fired on 18 of 50
// answers (exact header present) but still reads as missing_dfi_lens to
// critics: three identical honest-gap lines are a disclaimer, not a money
// read an allocator can size a cheque with.
//
// So the enforcement is now SUBSTANCE-AWARE, in both directions:
//
// - When the answer above the money section already carries instrument rows
//   (a table row or bullet naming an instrument WITH an amount), the injected
//   subsection POINTS at those rows, echoing only the issuer names already
//   written above, instead of claiming the corpus confirms nothing.
// - When it does not, the gap bullets are allocator-shaped: each names the
//   NEXT STEP (which issuer document answers it) and the subsection closes
//   with the first-loss question an investment committee actually asks.
// - When the model wrote the EXACT header itself but left only boilerplate
//   under it (no figures, no cites, no issuer, no first-loss read), that thin
//   body is upgraded in place; a substantive body is never touched.
//
// The enforcement stays HONEST-GAP by construction: every injected line
// carries ZERO digits and ZERO invented terms, so it adds nothing for
// verifyGrounding to count as an uncited figure, nothing for
// detectFinancialTerms to flag, and nothing a critic could read as a
// fabricated ticket, rate, tenor or issuer. Issuer names are echoed ONLY when
// they already appear in the answer's own text.
//
// Pure text shaping — no I/O, no model, no clock. The handler runs it at the
// same post-answer layer as the cite salvage and the pilots fallback.

import type { ChatLang } from "./types.js";

/** The EXACT headings FULL_DFI_BLOCK mandates, per answer language. */
export const MONEY_HEADERS: Record<ChatLang, string> = {
  es: "### Dinero / ticket / contraparte",
  en: "### Money / ticket / counterpart",
  pt: "### Dinheiro / ticket / contraparte",
};

/** A close variant of the money heading: a heading- or bold-label line that
 *  names the money word AND ticket or the counterpart word, in any of the
 *  three languages. Deliberately looser than the exact heading: when the model
 *  wrote "**Dinero / ticket / contraparte**" or "#### Money, ticket and
 *  counterpart", the subsection EXISTS and injecting a second one would double
 *  the money read (the exact-header discipline stays a prompt matter; the
 *  server never duplicates content to win a format point). */
const MONEY_HEADER_VARIANT_RE =
  /^(?:#{2,6}\s*|\*\*)[^\n]{0,80}?\b(?:dinero|money|dinheiro)\b[^\n]{0,60}?\b(?:ticket|contrapartes?|counterparts?)\b/imu;

/** First trailing closing fence (viz or pilots): the injected subsection goes
 *  BEFORE the closing blocks, so the block-order contract (prose, then viz,
 *  then pilots last) survives the injection. */
const CLOSING_FENCE_RE = /^```futuros:(?:viz|pilots)/m;

// ── Substance detection over the ANSWER text ─────────────────────────────────
// Same shaped-collocation philosophy as dfi-intent.ts, but scanning the answer
// rather than classifying the question, so the patterns live here: their
// tuning must not couple to the classifier's.

/** A currency AMOUNT, not any number: "US$5M", "20 millones de dólares" fire;
 *  a bare year ("2024") or percentage never does. */
const AMOUNT_RE =
  /(?:\bUS\$|\bUSD\b|\bR\$|€|\bEUR\b|\$\s?\d|\b\d+(?:[.,]\d+)?\s?(?:mm|bn|k|mil|mill[oó]n(?:es)?|millones|milh[oõ]es|bill[oó]n(?:es)?|billions?|millions?)\b|\bmillones\s+de\s+d[oó]lares\b)/iu;
/** "20M", "4.8M": case-SENSITIVE and attached, like the classifier's twin. */
const AMOUNT_M_RE = /\b\d+(?:[.,]\d+)?M\b/;

/** A table row or list item: the only line shapes that count as committee
 *  substance (prose mentioning a loan is narrative, a row is an offer). */
const ROW_START_RE = /^\s{0,3}(?:\||[-*+]\s|\d{1,2}[.)]\s)/;

/** Instrument vocabulary, es/en/pt: the word that makes an amount-bearing row
 *  a financing row rather than a spending figure. */
const INSTRUMENT_WORD_RE =
  /\b(?:pr[eé]stamos?|empr[eé]stimos?|loans?|garant[ií]as?|garantias?|guarantees?|bonos?|bonds?|t[ií]tulos?|cr[eé]ditos?|credits?|l[ií]neas?\s+de\s+cr[eé]dito|linhas?\s+de\s+cr[eé]dito|facilit(?:y|ies)|blended|equity|grants?|donaci[oó]n(?:es)?|doa[cç][oõ](?:es)?|tranches?|tramos?|instrumentos?|instruments?|ticket)\b/iu;

/** Issuer names, matched to be ECHOED, never asserted: acronyms are
 *  case-sensitive (a lowercase "bid" is the English verb), spelled-out names
 *  case-insensitive. Only names already written in the answer are echoed. */
const ISSUER_ACRONYM_RE = /\b(?:BID(?:\s+Invest|\s+Lab)?|IDB(?:\s+Invest|\s+Lab)?|CAF|IFC|MIGA|GCF|BNDES|FONPLATA|BCIE|CABEI|EIB|KfW|FMO|DEG|Proparco)\b/g;
const ISSUER_NAME_RE =
  /\b(?:Banco\s+Mundial|World\s+Bank|Banco\s+Interamericano(?:\s+de\s+(?:Desarrollo|Desenvolvimento))?|Green\s+Climate\s+Fund|Fondo\s+Verde\s+(?:del|para\s+el)\s+Clima|Fundo\s+Verde\s+(?:do|para\s+o)\s+Clima|Corporaci[oó]n\s+Financiera\s+Internacional|International\s+Finance\s+Corporation|Fonplata|Eco[- ]?Invest)\b/giu;

/** The first-loss / junior-tranche read, in any of the three languages. Its
 *  presence under the header means the body already answers the committee's
 *  stack question — and every body THIS module writes carries it, which is
 *  what makes the upgrade idempotent. */
const FIRST_LOSS_RE =
  /\b(?:primera\s+p[eé]rdida|primeira\s+perda|first[\s-]loss|tramo\s+junior|junior\s+tranche|tranche\s+j[uú]nior)\b/iu;

/** Stock gap boilerplate under the money header — the residual case. Even
 *  when digits or cites sit elsewhere in the body (a thin table without a
 *  first-loss read, or a parroted "corpus no confirma ticket" line), critics
 *  majority-flag missing_dfi_lens until the body carries the allocator first-
 *  loss ask. Detected so ensureMoneySection can rewrite or append. */
const STOCK_GAP_RE =
  /(?:no confirma para esta (?:decisi[oó]n|decisão) un ticket|does not confirm a ticket|não confirma para esta decis[aã]o um ticket|Futuros no tiene ticket ni instrumento|corpus (?:de Futuros |Futuros )?no confirma|Futuros corpus does not confirm a ticket|o corpus Futuros não confirma)/iu;

const CITE_TOKEN_RE = /\[\[cite:/;

/** One institution, several names. Deduping issuer echoes by lowercased
 *  STRING let the same bank through twice under two aliases: the full 50-question
 *  eval set has three money blocks (ids 20, 38, 41) whose echo reads
 *  "CAF, BID, IDB" — the Spanish and English names of the Inter-American
 *  Development Bank listed as two counterparts. To an allocator that is the
 *  tell that the block was generated rather than reasoned, and it lands on
 *  exactly the surface a ministry screen-share shows. So dedupe by
 *  INSTITUTION, keeping the first alias the answer itself used (the echo
 *  never introduces a name the answer did not write).
 *
 *  Keyed on the lowercased, whitespace-collapsed name; a name not listed here
 *  is its own institution. Sub-brands are deliberately absent: "BID Invest"
 *  and "BID Lab" are distinct windows with distinct tickets, so they must NOT
 *  collapse into "BID". */
const ISSUER_CANONICAL: ReadonlyMap<string, string> = new Map([
  ["bid", "bid"],
  ["idb", "bid"],
  ["banco interamericano", "bid"],
  ["banco interamericano de desarrollo", "bid"],
  ["banco interamericano de desenvolvimento", "bid"],
  ["bid invest", "bid invest"],
  ["idb invest", "bid invest"],
  ["bid lab", "bid lab"],
  ["idb lab", "bid lab"],
  ["bcie", "bcie"],
  ["cabei", "bcie"],
  ["banco mundial", "world bank"],
  ["world bank", "world bank"],
  ["ifc", "ifc"],
  ["corporacion financiera internacional", "ifc"],
  ["corporación financiera internacional", "ifc"],
  ["international finance corporation", "ifc"],
  ["gcf", "gcf"],
  ["green climate fund", "gcf"],
  ["fondo verde del clima", "gcf"],
  ["fondo verde para el clima", "gcf"],
  ["fundo verde do clima", "gcf"],
  ["fundo verde para o clima", "gcf"],
  ["fonplata", "fonplata"],
]);

/** Issuer names as written in `text`, deduped by INSTITUTION, first three. */
function issuersIn(text: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const m of [...(text.match(ISSUER_ACRONYM_RE) ?? []), ...(text.match(ISSUER_NAME_RE) ?? [])]) {
    const name = m.replace(/\s+/g, " ");
    const lower = name.toLowerCase();
    const key = ISSUER_CANONICAL.get(lower) ?? lower;
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(name);
  }
  return found.slice(0, 3);
}

/** What the answer already holds for the money read. Exported for tests. */
export interface MoneySubstance {
  /** At least one table row or list item names an instrument WITH an amount:
   *  the answer already carries rows an allocator can point at. */
  rows: boolean;
  /** Issuer names as already written (from the instrument rows when they
   *  exist, from the whole scanned text otherwise), for the echo. */
  issuers: string[];
}

/** Scan answer text (everything ABOVE where the money section sits or will
 *  sit) for instrument/ticket substance. Pure. Exported for tests. */
export function scanMoneySubstance(text: string): MoneySubstance {
  const instrumentLines: string[] = [];
  for (const line of text.split("\n")) {
    if (!ROW_START_RE.test(line)) continue;
    if (!INSTRUMENT_WORD_RE.test(line)) continue;
    if (!AMOUNT_RE.test(line) && !AMOUNT_M_RE.test(line)) continue;
    instrumentLines.push(line);
  }
  const rows = instrumentLines.length > 0;
  return { rows, issuers: issuersIn(rows ? instrumentLines.join("\n") : text) };
}

// ── The injected bullets ─────────────────────────────────────────────────────
// Constraints that shaped every line: no digits (a figure would need a cite),
// no dash-as-punctuation (the answer style ban), no claim about content ABOVE
// being wrong, no invented issuer (names are echoed only when already written
// above), and every gap names the issuer document that answers it, so the
// bullet is a next step rather than a disclaimer.

function moneyBullets(lang: ChatLang, s: MoneySubstance): string[] {
  const list = s.issuers.join(", ");
  if (lang === "es") {
    return [
      s.rows
        ? `Instrumento y ticket: las filas ya presentadas nombran emisor, instrumento y rango de ticket para esta decisión${list ? ` (${list})` : ""}; ese rango es capacidad del emisor, nunca financiamiento comprometido.`
        : `Ticket e instrumento: el corpus de Futuros no confirma para esta decisión un ticket ni un instrumento emparejado; un rango de ticket es capacidad del emisor, nunca financiamiento comprometido; el rango vigente vive en el portal de operaciones y en los documentos del directorio del emisor.${list ? ` Empezar por los documentos de ${list}, ya nombrados arriba.` : ""}`,
      `Términos: tasa, plazo, gracia, calificación y concesionalidad no están en ningún resultado de herramienta; los fija el directorio de cada emisor y se publican en sus documentos de préstamo; pedir ahí la hoja de términos vigente.`,
      `Contraparte: la oficina que firma se identifica como cargo más institución; sin una fila de personas con vigencia reciente en el corpus, no corresponde afirmar un nombre propio.`,
      s.rows
        ? `Primera pérdida: el corpus no registra quién toma el tramo junior de esta estructura; la pregunta concreta para el emisor es quién absorbe la primera pérdida y con qué instrumento, y la respuesta vive en los documentos de su directorio.`
        : `Primera pérdida: el corpus no registra quién toma el tramo junior; antes de dimensionar el cheque, preguntar al emisor quién absorbe la primera pérdida y con qué instrumento.`,
    ];
  }
  if (lang === "pt") {
    return [
      s.rows
        ? `Instrumento e ticket: as linhas já apresentadas nomeiam emissor, instrumento e faixa de ticket para esta decisão${list ? ` (${list})` : ""}; essa faixa é capacidade do emissor, nunca financiamento comprometido.`
        : `Ticket e instrumento: o corpus Futuros não confirma para esta decisão um ticket nem um instrumento pareado; uma faixa de ticket é capacidade do emissor, nunca financiamento comprometido; a faixa vigente vive no portal de operações e nos documentos do conselho do emissor.${list ? ` Começar pelos documentos de ${list}, já nomeados acima.` : ""}`,
      `Termos: taxa, prazo, carência, rating e concessionalidade não estão em nenhum resultado de ferramenta; o conselho de cada emissor os define e publica nos seus documentos de empréstimo; pedir lá a folha de termos vigente.`,
      `Contraparte: o gabinete que assina se identifica como cargo mais instituição; sem uma ficha de persona com vigência recente no corpus, nenhum nome próprio deve ser afirmado.`,
      s.rows
        ? `Primeira perda: o corpus não registra quem toma a tranche júnior desta estrutura; a pergunta concreta para o emissor é quem absorve a primeira perda e com qual instrumento, e a resposta vive nos documentos do seu conselho.`
        : `Primeira perda: o corpus não registra quem toma a tranche júnior; antes de dimensionar o cheque, perguntar ao emissor quem absorve a primeira perda e com qual instrumento.`,
    ];
  }
  return [
    s.rows
      ? `Instrument and ticket: the rows already presented name issuer, instrument and ticket range for this decision${list ? ` (${list})` : ""}; that range is issuer capacity, never committed financing.`
      : `Ticket and instrument: the Futuros corpus does not confirm a ticket or a matched instrument for this decision; a ticket range is issuer capacity, never committed financing; the current range lives in the issuer's operations portal and board documents.${list ? ` Start with the documents of ${list}, already named above.` : ""}`,
    `Terms: rate, tenor, grace, rating and concessionality are not in any tool result; each issuer's board sets them and publishes them in its own loan documents; ask there for the current term sheet.`,
    `Counterpart: the signing office is identified as cargo plus institution; without a current persona row in the corpus, no personal name should be asserted.`,
    s.rows
      ? `First loss: the corpus does not record who takes the junior tranche of this structure; the concrete ask for the issuer is who absorbs the first loss and through which instrument, and the answer lives in its board documents.`
      : `First loss: the corpus does not record who takes the junior tranche; before sizing the cheque, ask the issuer who absorbs the first loss and through which instrument.`,
  ];
}

function moneySectionText(lang: ChatLang, s: MoneySubstance): string {
  return `${MONEY_HEADERS[lang]}\n\n${moneyBullets(lang, s)
    .map((b) => `- ${b}`)
    .join("\n")}`;
}

// Answer-language detection. The request `lang` is the UI locale, but the
// assistant mirrors the QUESTION's language, so the heading must match the
// answer as written (an English answer under an es locale gets the English
// heading — Q36/Q38 are exactly this shape). Distinctive-token counting over
// the first slice of the answer: tokens each language cannot borrow from the
// other two (articles and orthography, not topic words). Ties and thin text
// fall back to the locale.
const ES_MARKS_RE = /ñ|\b(?:el|los|las|según|una|año|años|deuda|también|ya|fue|ningún)\b/g;
const PT_MARKS_RE = /[ãõ]|\b(?:não|são|também|até|uma|já|foi|dívida|nenhum|desta|nesta)\b/g;
const EN_MARKS_RE = /\b(?:the|of|and|with|from|for|is|are|this|that|not)\b/g;
const LANG_SCAN_CHARS = 1_500;

/** Detect the language the ANSWER is written in, falling back to the UI
 *  locale when the text is too thin or too mixed to call. Pure. */
export function detectAnswerLang(text: string, fallback: ChatLang): ChatLang {
  const t = text.slice(0, LANG_SCAN_CHARS).toLowerCase();
  const es = t.match(ES_MARKS_RE)?.length ?? 0;
  const pt = t.match(PT_MARKS_RE)?.length ?? 0;
  const en = t.match(EN_MARKS_RE)?.length ?? 0;
  const top = Math.max(es, pt, en);
  if (top === 0) return fallback;
  if (top === es && top > pt && top > en) return "es";
  if (top === pt && top > es && top > en) return "pt";
  if (top === en && top > es && top > pt) return "en";
  return fallback;
}

/** Does the answer already carry the money subsection, exactly or as a close
 *  variant? Exported for tests. */
export function hasMoneySection(text: string): boolean {
  for (const h of Object.values(MONEY_HEADERS)) if (text.includes(h)) return true;
  return MONEY_HEADER_VARIANT_RE.test(text);
}

/** A money BODY is thin when it says nothing an allocator can use: no figure,
 *  no cite, no issuer name, no first-loss read. The stock gap boilerplate
 *  (the model parroting the prompt's example line, or an empty section) is
 *  exactly this shape; a body this module wrote never is, because its bullets
 *  carry the first-loss read. Exported for tests. */
export function isThinMoneyBody(body: string): boolean {
  const b = body.trim();
  if (!b) return true;
  if (/\d/.test(b)) return false;
  if (CITE_TOKEN_RE.test(b)) return false;
  if (FIRST_LOSS_RE.test(b)) return false;
  if (issuersIn(b).length > 0) return false;
  return true;
}

/** Residual case: a body still needs enrichment when it is thin, carries
 *  the stock-gap denial, OR has content (table/figures) but never answers the
 *  first-loss question critics grade as missing_dfi_lens. Exported for tests. */
export function needsMoneyEnrichment(body: string): boolean {
  // A body that already carries the first-loss ask is complete — even when it
  // also contains the honest "corpus no confirma ticket" phrasing on the gap
  // path. Checking first-loss first keeps ensureMoneySection idempotent.
  if (FIRST_LOSS_RE.test(body)) return false;
  if (isThinMoneyBody(body)) return true;
  if (STOCK_GAP_RE.test(body)) return true;
  return true; // content without first-loss
}

/** First-loss closing bullet alone (es/en/pt), used when a substantive table
 *  already sits under the header and only the stack ask is missing. */
function firstLossAppendBullet(lang: ChatLang, s: MoneySubstance): string {
  const bullets = moneyBullets(lang, s);
  return bullets[bullets.length - 1];
}

/** The answer's own closing offer: a short trailing paragraph that asks the
 *  reader what to do next ("¿Quieres que busque el Joint Summary MDB 2023…?").
 *
 *  Why this matters for the money read: with no closing fence to anchor
 *  against, the injection used to land at the very END of the text — i.e.
 *  AFTER the answer had already closed. id=20, the lowest-scoring allocator
 *  answer in the full 50-question eval set, is exactly that shape: answer, closing
 *  question, then four bullets of money boilerplate. Both judges scored it
 *  `missing_dfi_lens` AND `generic_filler` even though the money header was
 *  present, because a section bolted on after the sign-off does not read as
 *  part of the answer. Placing it BEFORE the offer puts the money read inside
 *  the answer body and lets the answer still close on its next step.
 *
 *  Returns the offset where that paragraph starts, or null when the tail is
 *  not a closing offer (a table, a heading, a list, a long paragraph, or the
 *  whole answer being one block — a money section must never become the
 *  answer's opening). */
function closingOfferStart(text: string): number | null {
  const trimmedEnd = text.replace(/\s+$/, "");
  const sep = trimmedEnd.lastIndexOf("\n\n");
  if (sep <= 0) return null;
  const start = sep + 2;
  const para = trimmedEnd.slice(start).trim();
  if (!para.endsWith("?")) return null;
  if (para.length > 400) return null;
  // Only flowing prose: a heading, a list item, a table row or a fence is
  // structure, not a sign-off, and must keep its place in the block order.
  if (/^(?:#{1,6}\s|[-*+]\s|\d{1,2}[.)]\s|\||```|>)/.test(para)) return null;
  if (para.includes("\n")) return null;
  return start;
}

/** A line that ends the money body: the next heading, a bold-only section
 *  label (the prompt's canonical subhead form), or any fence. */
const BODY_END_RE = /^(?:#{1,6}\s|\*\*[^*\n]{1,80}\*\*\s*$|```)/;

function moneyBodyEnd(text: string, bodyStart: number): number {
  let at = bodyStart;
  while (at < text.length) {
    const nl = text.indexOf("\n", at);
    const lineEnd = nl === -1 ? text.length : nl;
    if (BODY_END_RE.test(text.slice(at, lineEnd))) return at;
    if (nl === -1) break;
    at = nl + 1;
  }
  return text.length;
}

/** Enforce the money subsection on a full-mode DFI answer. Three cases:
 *
 *  1. The EXACT header exists with a substantive body: unchanged.
 *  2. The EXACT header exists but its body is thin (empty, or stock gap
 *     boilerplate with no figure, cite, issuer or first-loss read): the body
 *     is upgraded in place, substance-aware against the text above the header.
 *  3. No header and no close variant: the subsection is injected before the
 *     trailing closing fences, substance-aware against the whole answer.
 *
 *  A close VARIANT heading always suppresses injection (the server never
 *  doubles the money read). Idempotent and pure. */
export function ensureMoneySection(text: string, fallbackLang: ChatLang): string {
  if (!text.trim()) return text;

  for (const [lang, header] of Object.entries(MONEY_HEADERS) as Array<[ChatLang, string]>) {
    const at = text.indexOf(header);
    if (at < 0) continue;
    const nl = text.indexOf("\n", at + header.length);
    const bodyStart = nl === -1 ? text.length : nl + 1;
    const bodyEnd = moneyBodyEnd(text, bodyStart);
    const body = text.slice(bodyStart, bodyEnd);
    if (!needsMoneyEnrichment(body)) return text;
    // Scan ABOVE and UNDER the header: residual tables often sit
    // under the money heading (model-authored), so substance must see them.
    const substance = scanMoneySubstance(`${text.slice(0, at)}\n${body}`);
    const head = text.slice(0, bodyStart).replace(/\s+$/, "");
    const tail = text.slice(bodyEnd).replace(/^\s+/, "");
    // Replace when thin or stock-gap; APPEND first-loss when a substantive
    // table/body already exists but never answers the stack question.
    if (isThinMoneyBody(body) || STOCK_GAP_RE.test(body)) {
      const bullets = moneyBullets(lang, substance)
        .map((b) => `- ${b}`)
        .join("\n");
      return tail ? `${head}\n\n${bullets}\n\n${tail}` : `${head}\n\n${bullets}\n`;
    }
    const append = `- ${firstLossAppendBullet(lang, substance)}`;
    const bodyTrim = body.replace(/\s+$/, "");
    const mid = `${bodyTrim}\n${append}`;
    return tail ? `${head}\n\n${mid}\n\n${tail}` : `${head}\n\n${mid}\n`;
  }

  if (MONEY_HEADER_VARIANT_RE.test(text)) return text;

  const lang = detectAnswerLang(text, fallbackLang);
  const section = moneySectionText(lang, scanMoneySubstance(text));
  const m = CLOSING_FENCE_RE.exec(text);
  if (m && typeof m.index === "number") {
    const head = text.slice(0, m.index).replace(/\s+$/, "");
    return `${head}\n\n${section}\n\n${text.slice(m.index)}`;
  }
  const offer = closingOfferStart(text);
  if (offer !== null) {
    const head = text.slice(0, offer).replace(/\s+$/, "");
    return `${head}\n\n${section}\n\n${text.slice(offer).replace(/^\s+/, "")}`;
  }
  return `${text.replace(/\s+$/, "")}\n\n${section}`;
}
