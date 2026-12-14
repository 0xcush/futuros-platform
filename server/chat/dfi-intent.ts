// Does this question serve a financing decision?
//
// The brief tier is the DEFAULT, and its prompt block tells the model to LEAVE
// OUT the affordability/money read — correct for a minister skimming a pillar,
// exactly wrong for an investment officer, for whom the money IS the question.
// Measured cost of getting this wrong: a Colombia readiness brief came back at
// 1,357 characters with zero indicator values, zero years and zero sources
// against a prompt asking for precisely those three.
//
// This is a DETERMINISTIC classifier, not a model call: same question, same
// verdict, every time, with no latency and no token cost. It fires on ONE signal
// because each of these is individually decisive for a financing question, and
// it returns WHICH signals matched so a test (or later, telemetry) can assert
// why rather than just that.
//
// Precision over recall is the house style here (cf. the DFI-adjacent regexes in
// handler.ts): a false positive costs ~60 words of money read in a brief that
// did not need it, a false negative costs the whole point of the answer — but a
// classifier that fires on every mention of a number would make the brief tier
// meaningless, so the money signals are shaped, not bare digits.

/** What matched, for tests and telemetry. */
export interface DfiIntent {
  dfi: boolean;
  signals: string[];
}

/** Matched CASE-SENSITIVELY on purpose. These are institution acronyms, always
 *  written uppercase; a case-insensitive `\bbid\b` would fire on the English
 *  "bid" and "bidding" in any procurement question, and `caf` on stray tokens.
 *  The remount widened this with the generic categories (MDB, DFI: "the MDB
 *  pipeline", "DFI pipeline for water") and BNDES, whose guarantee windows are
 *  a recurring Brazil financing shape; all uppercase-only for the same reason. */
const DFI_ORG_RE = /\b(?:BID|IDB|CAF|WB|WBG|IFC|MIGA|GCF|FONPLATA|MDB|DFI|BNDES)\b/;

/** The SPELLED-OUT institution names, es/en/pt. The formal register the target
 *  personas actually write in ("el Banco Interamericano de Desarrollo", "o Fundo
 *  Verde para o Clima") carries no acronym, so the case-sensitive matcher above
 *  never sees it. Case-insensitive and accent-tolerant: multi-word proper names
 *  are unambiguous at any casing, unlike the acronyms. Fonplata rides here too:
 *  it is written mixed-case ("Fonplata") as often as uppercase. */
const DFI_ORG_NAME_RE =
  /\b(?:banco\s+interamericano(?:\s+de\s+(?:desarrollo|desenvolvimento))?|inter-?american\s+development\s+bank|world\s+bank|banco\s+mundial|corporaci[oó]n\s+andina\s+de\s+fomento|banco\s+de\s+desarrollo\s+de\s+am[eé]rica\s+latina|banco\s+de\s+desenvolvimento\s+da\s+am[eé]rica\s+latina|banco\s+nacional\s+de\s+desenvolvimento|fondo\s+verde\s+(?:del|para\s+el)\s+clima|fundo\s+verde\s+(?:do|para\s+o)\s+clima|green\s+climate\s+fund|corporaci[oó]n\s+financiera\s+internacional|corpora[cç][aã]o\s+financeira\s+internacional|international\s+finance\s+corporation|fonplata|eco[- ]?invest)\b/iu;

/** Investment-committee vocabulary, across es/en/pt spellings. Accent-tolerant
 *  because a user types "comite" as often as "comité". Counterpart vocabulary
 *  rides here in its FINANCING collocations only ("contrapartida",
 *  "counterpart funding", "obligación de contraparte"): a bare "contraparte" /
 *  "counterpart" is diplomatic register ("se reunió con su contraparte
 *  brasileña") far more often than a co-financing obligation, and this
 *  classifier is tuned for precision. */
const DFI_TERM_RE =
  /\b(?:capex|opex|bancab(?:le|ilidad)|banc[aá]v(?:el|eis)|bankab(?:le|ility)|comit[eé]\s+de\s+inversi[oó]n|comit[eê]\s+de\s+investimento|investment\s+committee|tenor|ticket|cierre\s+financiero|fechamento\s+financeiro|financial\s+close|contrapartida(?:s)?|counterpart\s+(?:funding|obligations?|financing)|obligaci[oó]n(?:es)?\s+de\s+contraparte|obriga[cç][aã]o(?:es)?\s+de\s+contraparte|contraparte\s+(?:local|financier[ao]))\b/iu;

/** Named financing INSTRUMENTS and money-flow vocabulary, es/en/pt. The remount
 *  critique flagged missing_dfi_lens on questions that never name a DFI or an
 *  amount but are unmistakably about structured money: blended finance and
 *  first-loss tranches (Q4), debt-for-nature swaps (Q7), climate-finance
 *  disbursement (Q9), sovereign green-bond frameworks (Q10), ESG-labelled
 *  issuance headed for an investment memo (Q31). Each alternative is a shaped
 *  collocation, not a bare noun: "bonos verdes" fires, "fondo verde nacional"
 *  does not; "garantia parcial" fires, "garantía de calidad" does not; and
 *  bare "concesión" / "leilão" stay out on purpose, they are procurement
 *  register far more often than financing. */
const DFI_FINANCE_RE =
  /\b(?:blended\s+finance|financiamiento\s+combinado|financiamento\s+(?:combinado|misto)|finanzas\s+combinadas|primera\s+p[eé]rdida|primeira\s+perda|first[- ]loss|bonos?\s+verdes?|green\s+bonds?|t[ií]tulos?\s+verdes?|bonos?\s+sostenibles?|bonos?\s+con\s+etiqueta|sustainability[- ]linked|canje\s+(?:de\s+)?deuda|deuda[\s-]+por[\s-]+naturaleza|debt[- ]for[- ]nature|debt\s+swaps?|conversi[oó]n\s+de\s+deuda|convers[aã]o\s+de\s+d[ií]vida|troca\s+de\s+d[ií]vida|financiamiento\s+clim[aá]tico|financiamento\s+clim[aá]tico|climate\s+finance|desembols\w+|disburs\w+|apalancamiento|alavancagem|leverage\s+ratio|garant[ií]as?\s+(?:soberanas?|parci(?:al|ales|ais)|de\s+cr[eé]dito)|memo(?:randos?)?\s+de\s+inversi[oó]n|memorandos?\s+de\s+investimento|investment\s+memos?|IC\s+memos?|offtak\w+)\b/iu;

/** Uppercase-only tickers that would be noise case-insensitively: "IC" is the
 *  investment committee ("I sit on the IC of a climate fund", "para el IC"),
 *  "SLB" the sustainability-linked bond, "PPA" the power purchase agreement a
 *  renewables bankability question prices. Lowercase "ic"/"slb"/"ppa" are
 *  stray tokens. */
const DFI_IC_CS_RE = /\bIC\b/;
const DFI_SLB_CS_RE = /\bSLB\b/;
const DFI_PPA_CS_RE = /\bPPAs?\b/;

/** Sovereign DEBT-POSITION vocabulary a finance ministry or an investment
 *  committee prices, es/en/pt. The eval critique majority-flagged
 *  missing_dfi_lens on the debt-benchmarking shape (Q38: "Benchmark our
 *  debt-to-GDP trajectory and interest burden") that names no institution, no
 *  amount and no instrument. Shaped collocations only: bare "deuda"/"debt"
 *  stays out (every fiscal question mentions it), while the RATIO
 *  (debt-to-GDP, deuda/PIB), the ANCHOR (ancla fiscal), the TRAJECTORY and the
 *  BENCHMARK shapes are unmistakably a financing read. */
const DFI_DEBT_RE =
  /\b(?:debt[-\s]to[-\s]gdp|deuda\s*\/\s*pib|deuda\s+sobre\s+(?:el\s+)?pib|d[ií]vida\s*\/\s*pib|d[ií]vida\s+sobre\s+(?:o\s+)?pib|relaci[oó]n\s+deuda\s*[-/]\s*pib|ancla\s+fiscal|ancora\s+fiscal|fiscal\s+anchor|trayectoria\s+de\s+(?:la\s+)?deuda|trajet[oó]ria\s+da\s+d[ií]vida|debt\s+trajector\w+|debt\s+benchmark\w*|benchmark\w*\s+(?:our|the|their|its)\s+debt|carga\s+de\s+intereses|interest\s+burden)\b/iu;

/** The accented pt spelling needs its own pattern: `\b` is ASCII-only in JS,
 *  so a leading "â" defeats the word boundary inside the main regex. */
const DFI_DEBT_ANCHOR_PT_RE = /(?:^|[^\p{L}\p{N}_])âncora\s+fiscal/iu;

/** FX-HEDGING vocabulary, es/en/pt: the portfolio currency-cover shape (Q24:
 *  "¿qué coberturas cambiarias son realmente líquidas?") the critique
 *  majority-flagged. The collocation is the guard: "cobertura cambiaria" /
 *  "cobertura cambial" / "fx hedging" fire, while a bare "cobertura"
 *  (vacunación, banda ancha, seguros) never does. */
const DFI_FX_RE =
  /\b(?:cobertura[s]?\s+cambiaria[s]?|cobertura[s]?\s+cambia(?:l|is)\b|cobertura\s+de\s+tipo\s+de\s+cambio|fx\s+hedg\w+|currency\s+hedg\w+|hedge\s+cambial|hedging\s+cambiario)\b/iu;

/** Green hydrogen is an ENERGY topic until money vocabulary rides beside it —
 *  then it is a project-finance question (Q15: "¿qué proyectos tienen
 *  financiamiento cerrado versus solo un MOU firmado?"). Paired on purpose:
 *  the topic regex alone must never fire (a pure technology or policy question
 *  keeps its lane), and the finance regex alone is far too broad to be a
 *  signal. Both must match for the signal to exist. */
const DFI_H2_TOPIC_RE = /\b(?:green\s+hydrogen|hidr[oó]geno\s+verde|hidrog[eê]nio\s+verde)\b/iu;
const DFI_H2_FINANCE_RE = /\b(?:financi\w+|inversi\w+|invest\w+|capex|funding|funded)\b/iu;

/** The reader names their own role: an allocator / investment-office persona
 *  marker ("soy asignador de capital", "as a capital allocator", or the eval
 *  harness form "PERSONA=allocator"). The role alone is decisive: an allocator
 *  reading a policy comparison still needs the money read, which is exactly the
 *  miss the iter2 critique flagged 8 times as missing_dfi_lens. The remount adds
 *  the self-identified fund reader (a fund manager, a climate fund, "gestora de
 *  fondos") and the INVESTMENT portfolio collocations ("portafolio de
 *  infraestructura", Q16): a reader sizing portfolio exposure is an allocator
 *  even without the word. Bare "cartera"/"portfolio" stay out: "la cartera de
 *  Salud" is a ministry post and "portfolio of policies" is not money. */
const DFI_PERSONA_RE =
  /\b(?:allocator(?:s|es)?|asignador(?:a|es|as)?|alocador(?:a|es|as)?|fund\s+managers?|gestor(?:a|es|as)?\s+de\s+(?:fondos?|fundos?|carteiras?|portaf[oó]lios?)|climate\s+funds?|fondos?\s+clim[aá]ticos?|fundos?\s+clim[aá]ticos?|(?:portafolios?|portf[oó]lios?|portfolios?)\s+de\s+(?:infraestructura|infraestrutura|inversi[oó]n|investimentos?|deuda|d[ií]vida|cr[eé]dito)|(?:infrastructure|investment|debt|credit)\s+portfolios?)\b/iu;

/** A currency AMOUNT, not any number. "42% de cobertura" must not fire; "US$5M",
 *  "20 millones de dólares" and "R$300 mil" must. */
const DFI_MONEY_RE =
  /(?:\bUS\$|\bUSD\b|\bR\$|\$\s?\d|\b\d+(?:[.,]\d+)?\s?(?:mm|bn|k|mil|mill[oó]n(?:es)?|millones|milh[oõ]es|bill[oó]n(?:es)?)\b|\bmillones\s+de\s+d[oó]lares\b)/iu;

/** "20M", "4.8M" — a bare attached M. Case-SENSITIVE and attached (no space) on
 *  purpose: a lowercase or spaced "20 m" is metres far more often than millions,
 *  and this classifier is tuned for precision. */
const DFI_MONEY_M_RE = /\b\d+(?:[.,]\d+)?M\b/;

/** Matches MAX_MESSAGE_CHARS in the request trimmer: a pathological 100 KB turn
 *  must not run three regexes over all of it. */
/** Capacity pipeline financing: announced-vs-financed / BESS / battery-storage
 *  pipeline shapes (Q1). Precision collocations only — bare "pipeline" or bare
 *  "baterías" stay out (every energy ministry question mentions them). */
const DFI_CAPACITY_PIPELINE_RE =
  /\b(?:capacidad\s+anunciada\s+vs\s+financiada|announced\s+vs\s+financed|pipeline\s+de\s+almacenamiento|battery\s+(?:storage\s+)?pipeline|\bBESS\b|almacenamiento\s+en\s+bater[ií]as?[\s\S]{0,100}?financiad)/iu;

const MAX_SCAN_CHARS = 2_000;

/** Classify one question. Pure — no I/O, no model, no clock. */
export function detectDfiIntent(question: string): DfiIntent {
  const q = (question ?? "").slice(0, MAX_SCAN_CHARS);
  if (!q.trim()) return { dfi: false, signals: [] };

  const signals: string[] = [];
  if (DFI_ORG_RE.test(q) || DFI_ORG_NAME_RE.test(q)) signals.push("institution");
  if (DFI_TERM_RE.test(q) || DFI_IC_CS_RE.test(q)) signals.push("committee_term");
  if (DFI_MONEY_RE.test(q) || DFI_MONEY_M_RE.test(q)) signals.push("currency_amount");
  if (DFI_FINANCE_RE.test(q) || DFI_SLB_CS_RE.test(q) || DFI_PPA_CS_RE.test(q))
    signals.push("financing_instrument");
  if (DFI_PERSONA_RE.test(q)) signals.push("allocator_persona");
  if (DFI_DEBT_RE.test(q) || DFI_DEBT_ANCHOR_PT_RE.test(q)) signals.push("debt_benchmark");
  if (DFI_FX_RE.test(q)) signals.push("fx_hedging");
  if (DFI_H2_TOPIC_RE.test(q) && DFI_H2_FINANCE_RE.test(q)) signals.push("green_hydrogen_finance");
  if (DFI_CAPACITY_PIPELINE_RE.test(q)) signals.push("capacity_pipeline_finance");

  return { dfi: signals.length > 0, signals };
}
