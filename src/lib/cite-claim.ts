/**
 * Attach [[cite:id]] tokens to the preceding stat or phrase so the cited
 * span — not a [SOURCE] chip — carries the tooltip.
 *
 * Used by every prose citation renderer (chat, MarkdownWithCitations,
 * country/state history). Consecutive tokens after the same span share one
 * tooltip (`ids`); a later number/phrase starts a new span.
 *
 * Only numeric figures are cited — never a whole sentence or clause.
 */

export type CiteSpan =
  | { kind: "text"; text: string }
  | { kind: "cite"; ids: string[]; claim: string; trail: string };

const CITE_RE = /\[\[cite:([a-zA-Z0-9_\-:.]+)\]\]/g;

/**
 * Words that may ride WITH a number inside the underlined span, ES / PT / EN.
 *
 * This is an allowlist on purpose, and it is the whole design. The rule the
 * reader is promised is "the citation sits under the number" — so the only
 * words allowed to join it are the ones that finish the measurement: its unit,
 * its magnitude, the thing being counted.
 *
 * The previous rule was the inverse — any word could be a unit unless a
 * blacklist of verbs caught it — and it lost: a sweep of the 14k cited spans in
 * `country-history`, `state-history` and `cases` found 4,122 distinct trailing
 * words inside underlined spans, nearly all of them prose. That is how
 * "la Revolución de Mayo de 1810 depuso al virrey" came to underline
 * `1810 depuso`. A blacklist can only ever chase the last example seen.
 *
 * A unit MISSING from this list fails safely: the span shrinks to the bare
 * number, which is exactly the promised behaviour. A word wrongly admitted
 * underlines prose, which is the bug. So when in doubt, leave it out.
 */
const UNIT_WORDS = [
  // magnitude
  "mil", "miles", "millar", "millares", "millón", "millon", "millones",
  "milhão", "milhao", "milhões", "milhoes", "million", "millions",
  "billón", "billon", "billones", "bilhão", "bilhao", "bilhões", "bilhoes",
  "billion", "billions", "trillion", "trillones", "m", "mm", "bn", "k",
  // counted people and things
  "habitante", "habitantes", "inhabitant", "inhabitants", "residente",
  "residentes", "resident", "residents", "persona", "personas", "pessoa",
  "pessoas", "people", "muerto", "muertos", "morto", "mortos", "fallecidos",
  "deaths", "caso", "casos", "case", "cases", "familia", "familias",
  "família", "famílias", "families", "hogares", "households", "domicílios",
  "niños", "crianças", "children", "estudiantes", "alumnos", "students",
  "docentes", "teachers", "médicos", "doctors", "camas", "beds",
  "empleos", "empregos", "jobs", "puestos", "víctimas", "vítimas", "victims",
  "migrantes", "migrants", "refugiados", "refugees", "presos", "prisoners",
  "colonos", "settlers", "empresas", "companies", "firms", "unidades", "units",
  "escuelas", "escolas", "schools", "hospitales", "hospitais", "hospitals",
  "universidades", "universities", "proyectos", "projetos", "projects",
  "leyes", "leis", "laws", "veces", "vezes",
  // administrative counts
  "municipio", "municipios", "município", "municípios", "municipality",
  "municipalities", "departamento", "departamentos", "departments",
  "provincia", "provincias", "província", "províncias", "provinces",
  "países", "paises", "countries",
  // area, length, volume, mass
  "km", "kms", "km²", "km2", "m²", "m2", "m³", "m3", "ha", "hectárea",
  "hectáreas", "hectare", "hectares", "metro", "metros", "meter", "meters",
  "metre", "metres", "kilómetros", "kilometros", "quilômetros", "kilometers",
  "kilometres", "millas", "toneladas", "tons", "tonnes", "litros", "liters",
  "litres",
  // energy and extraction
  "mw", "gw", "kw", "kwh", "mwh", "gwh", "twh", "mwp", "gwp",
  "barriles", "barris", "barrels", "bbl", "bpd", "boe",
  // money
  "usd", "dólares", "dolares", "dollars", "euros", "pesos", "reales", "reais",
  "soles", "bolívares", "bolivares", "guaraníes", "quetzales", "lempiras",
  "córdobas", "colones",
  // time
  "año", "años", "ano", "anos", "year", "years", "mes", "meses", "month",
  "months", "día", "días", "dia", "dias", "day", "days", "hora", "horas",
  "hour", "hours", "semana", "semanas", "week", "weeks", "década", "décadas",
  "decada", "decadas", "decade", "decades", "siglo", "siglos", "século",
  "séculos", "seculo", "seculos", "century", "centuries",
  // index points
  "punto", "puntos", "ponto", "pontos", "point", "points", "pp", "pb", "bps",
  // compute and data — first-class units in a compute-sovereignty corpus
  "flops", "gflops", "tflops", "pflops", "eflops", "exaflops", "petaflops",
  "gpu", "gpus", "tpu", "tpus", "cpu", "cpus", "núcleos", "cores",
  "gb", "tb", "mb", "kb", "bytes", "tokens", "parámetros", "parametros",
  "parâmetros", "parameters", "params", "mbps", "gbps", "ms",
];

// Longest-first so "millones" is not cut short by "m", and a trailing lookahead
// so a unit never matches the HEAD of a longer word — without it, `m` matched
// the "m" of "mayo" and `k` the "k" of anything, which is how month names and
// surnames kept ending up inside underlined spans.
const UNIT_WORD = `(?:${[...UNIT_WORDS]
  .sort((a, b) => b.length - a.length)
  .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|")})(?![A-Za-zÀ-ÿ0-9])`;

/**
 * A figure plus a short unit phrase: "2.171 por millón", "78,3%", "USD 21.800 M",
 * "45.7 por 100 mil", "3 de cada 10", "↑ +0.3%". Currency prefixes and arrow /
 * sign marks ride with the number. `60.1/100` keeps its denominator; markdown
 * delimiters and closing brackets never enter the span.
 *
 * The rate forms require a real unit after their number — otherwise "la Ley
 * 26.743 de 2012" reads "de 2012" as a unit and underlines the vintage too.
 */
const UNIT_TOKEN =
  "(?:[%‰°]" +
  "|\\/[^\\s*_`)\\]},;]+" +
  "|(?:por|per|de)\\s+cada\\s+[\\d.,]+" +
  `|(?:por|per|de)\\s+[\\d.,]+\\s*${UNIT_WORD}` +
  "|(?:por|per)\\s+(?:c[aá]pita|habitante|persona|millón|millon|mil)(?![A-Za-zÀ-ÿ])" +
  `|${UNIT_WORD})`;

const FIGURE_CORE = `[↑↓▲▼]?\\s*[+\\-−]?\\s*(?:USD|US\\$|\\$|€)?\\s*\\d[\\d.,]*\\s*(?:${UNIT_TOKEN}(?:\\s+${UNIT_TOKEN}){0,3})?`;

// Case-insensitive so "M"/"m", "MW"/"mw" and a sentence-initial unit all match
// the one lowercase list above.
const FIGURE_SCAN_RE = new RegExp(FIGURE_CORE, "giu");

const YEAR_RE = /^(?:19|20)\d{2}$/;

/** A bare 4-digit year carrying no unit or symbol — "2025", not "2025 kWh". */
function isBareYear(claim: string): boolean {
  return YEAR_RE.test(claim.trim());
}

/**
 * Is `index` inside an unclosed "(" ? A source attribution
 * ("(International IDEA · Global State of Democracy, 2025)") lives in there
 * and its vintage year must never become the cited span — the stat outside
 * the parens is what the claim is about.
 */
function insideParens(core: string, index: number): boolean {
  let depth = 0;
  for (let i = 0; i < index; i++) {
    const ch = core[i];
    if (ch === "(") depth++;
    else if (ch === ")" && depth > 0) depth--;
  }
  return depth > 0;
}

/**
 * Connector words the generic unit-token alternative swallows after a figure
 * ("2,1% en 2024" matches "2,1% en"). They are never part of a unit, so they
 * are trimmed back off the cited span in ES / EN / PT alike.
 */
const CONNECTOR_WORDS = new Set([
  "en", "in", "em", "de", "del", "da", "do", "na", "no", "y", "e", "and",
  "para", "con", "com", "with", "al", "the", "el", "la", "los", "las", "of",
]);

/**
 * How many chars to cut off the right of a raw figure match.
 *
 * The generic unit-token alternative happily eats a whole clause after a
 * figure ("1949 y consagró esa decisión"). A connector word marks where the
 * unit stops and prose begins, so everything from the FIRST connector onward
 * is cut — the cited span stays the statistic plus its unit, never a clause.
 * Real units ("45.7 por 100 mil", "USD 21.800 M", "77,5 años") carry no
 * connector and survive untouched.
 */
function connectorCut(raw: string): number {
  // Punctuation right after the number ends the span, in any language: a real
  // unit never sits behind a comma ("1949, enshrining that decision" →
  // "1949"), while a decimal comma stays inside the number and is untouched.
  const punct = raw.match(/^(.*?\d[\d.,]*?)[.,](?=\s)/su);
  if (punct && /\d$/.test(punct[1])) return raw.length - punct[1].length;

  const re = /\s+([A-Za-zÀ-ÿ]+)/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    if (!CONNECTOR_WORDS.has(m[1].toLowerCase())) continue;
    // Never cut the figure itself away.
    if (/\d/.test(raw.slice(0, m.index))) return raw.length - m.index;
  }
  return 0;
}

/** Reject prose the unit regex accidentally swallowed after a year or number. */
function isPlausibleFigure(claim: string): boolean {
  const trimmed = claim.trim();
  if (!trimmed || trimmed.length > 40) return false;
  const words = trimmed.split(/\s+/);
  if (words.length > 5) return false;
  // Verbs and clause words mean the regex ate a sentence, not a stat.
  if (/\b(se|promulgó|promulgo|cerró|frente|regional|constitución|espacio|cívico|reportó|alcanzó|subió|bajó|líder|brecha)\b/i.test(trimmed)) {
    return false;
  }
  return true;
}

type Figure = { claim: string; headEnd: number; figureEnd: number };

/** Every plausible figure in `core`, in reading order. */
function scanFigures(core: string): Figure[] {
  FIGURE_SCAN_RE.lastIndex = 0;
  const out: Figure[] = [];
  let m: RegExpExecArray | null;
  while ((m = FIGURE_SCAN_RE.exec(core)) !== null) {
    if (!/\d/.test(m[0])) continue;
    const cut = connectorCut(m[0]);
    // Trailing whitespace the unit group swallowed is NOT part of the span:
    // `figureEnd` has to match the trimmed claim or the gap between the figure
    // and the text after it is silently deleted.
    const raw = (cut ? m[0].slice(0, m[0].length - cut) : m[0]).replace(/\s+$/, "");
    // Plausibility is judged on the CUT span, not the raw match: otherwise a
    // figure whose match ran on into prose ("1949, enshrining that decision in
    // the new") is thrown away wholesale instead of trimmed back to "1949".
    if (!isPlausibleFigure(raw)) continue;
    // The leading `\s*` the figure regex swallowed belongs to the HEAD, not to
    // the cited span — `headEnd` skips it so the word break survives.
    const lead = raw.length - raw.trimStart().length;
    out.push({ claim: raw.trim(), headEnd: m.index + lead, figureEnd: m.index + raw.length });
  }
  return out;
}

/**
 * Absorb bold markers that HUG the figure (`**52%** [[cite:…]]`) so the number
 * renders bold *and* underlined, with no marker orphaned into the trail.
 *
 * Only the tight wrap. A bold PHRASE around the figure
 * (`**52% del ingreso antes de impuestos**`) used to be absorbed whole, which
 * underlined the clause instead of the number — the phrase-wrap existed only
 * because a split `**` printed literal asterisks, and `lib/inline-emphasis`
 * now carries emphasis across the split on its own. So the bold still renders;
 * the underline stays on the number, which is the promise.
 */
function widenOverBold(core: string, f: Figure): Figure {
  if (core.slice(f.headEnd - 2, f.headEnd) === "**" && core.slice(f.figureEnd, f.figureEnd + 2) === "**") {
    return { claim: `**${f.claim}**`, headEnd: f.headEnd - 2, figureEnd: f.figureEnd + 2 };
  }
  return f;
}

/**
 * "May 8, 2026" / "8 de mayo de 2026" scan as two figures. The day is not a
 * stat — left in, it outranks the year (a day is not a bare year, so it reads
 * as a real figure) and the citation lands on "8". Drop the day so the date
 * anchors on its year.
 */
function dropDateDays(figures: Figure[]): Figure[] {
  return figures.filter((f, i) => {
    if (!/^\d{1,2},?$/.test(f.claim)) return true;
    const next = figures[i + 1];
    return !(next && isBareYear(next.claim) && next.headEnd - f.figureEnd <= 6);
  });
}

/**
 * Pick the span the citation underlines: the nearest preceding STAT.
 *
 * A bare year is a stat only when the date IS the claim ("promulgada en
 * 2019"). A year that trails a real figure, or that sits inside a source
 * parenthetical, is a vintage — it never takes the underline off the number
 * the reader came for.
 */
/**
 * Has a whole clause begun since the figure? Then the citation is about that
 * clause, not about the number two sentences back.
 *
 * "En 1991 se promulgó la constitución. El régimen cerró el espacio cívico
 * [[cite:x]]" must underline nothing: the source backs the qualitative claim,
 * and `1991` is the wrong anchor by a full sentence. A cite that merely lands
 * after the closing period of its own sentence ("creció 3,2%. [[cite:x]]")
 * still attaches — the test is whether NEW prose follows the break.
 */
function clauseBreakAfter(core: string, figureEnd: number): boolean {
  const tail = core.slice(figureEnd);
  const lastBreak = tail.search(/[.;!?](?:\s|$)/);
  if (lastBreak < 0) return false;
  const after = tail.slice(lastBreak + 1).trim();
  return after.split(/\s+/).filter(Boolean).length >= 2;
}

function findTrailingFigure(core: string): Figure | null {
  const all = dropDateDays(scanFigures(core));
  if (!all.length) return null;
  const hasStat = all.some((f) => !isBareYear(f.claim));
  const eligible = all.filter((f) => {
    if (!isBareYear(f.claim)) return true;
    if (insideParens(core, f.headEnd)) return false;
    return !hasStat;
  });
  const picked = eligible[eligible.length - 1];
  if (!picked || clauseBreakAfter(core, picked.figureEnd)) return null;
  return widenOverBold(core, picked);
}

/** When prose runs into a figure ("de285"), insert the missing word break. */
function normalizeHeadBeforeCite(head: string, claim: string): string {
  if (!head || !claim) return head;
  if (/\s$/.test(head) || /[([{]$/.test(head)) return head;
  if (/[A-Za-zÀ-ÿ]$/.test(head) && /^[\d↑↓▲▼+$€£]/.test(claim)) return `${head} `;
  return head;
}

const CITE_TOKEN_SRC = "\\[\\[cite:[a-zA-Z0-9_\\-:.]+\\]\\]";
/** "(Publisher · Title, 2025)" sitting right before its cite token. */
const ATTRIB_BEFORE_RE = new RegExp(`([ \\t]*)\\(([^()]{1,200}?)\\)([ \\t]*)(${CITE_TOKEN_SRC})`, "g");
/** "(Publisher · Title, 2025 [[cite:id]])" — the token written inside the parens. */
const ATTRIB_AROUND_RE = new RegExp(`([ \\t]*)\\(([^()]{0,200}?)(${CITE_TOKEN_SRC})[ \\t]*\\)`, "g");
/** "[[cite:id]] (ILO, 2021)" — attribution written AFTER the token (common when
 *  the model bolded the figure and then tacked on a parenthetical shorthand). */
const ATTRIB_AFTER_RE = new RegExp(`(${CITE_TOKEN_SRC})([ \\t]*)\\(([^()]{1,200}?)\\)`, "g");

/**
 * Is this parenthetical a pure SOURCE ATTRIBUTION rather than part of the claim?
 *
 * Deliberately narrow, because a false positive deletes words a reader needs:
 * it must carry a vintage year or a "·" separator, and it must contain no
 * number other than that year. So "(International IDEA · GSoD, 2025)" and
 * "(ILO, 2021)" go, while "(81,4 años)", "(Ley N° 26.743 · 2012)" and
 * "(excluye zonas rurales)" all stay.
 */
function isSourceAttribution(inner: string): boolean {
  const s = inner.trim();
  if (!s || s.length > 160) return false;
  if (s.split(/\s+/).length > 14) return false;
  const nums = s.match(/\d[\d.,]*\d|\d/g) ?? [];
  if (nums.some((n) => !YEAR_RE.test(n))) return false;
  return /(?:19|20)\d{2}/.test(s) || s.includes("·");
}

/**
 * Drop the inline source shorthand the model sometimes writes next to a cite
 * token, e.g. `99,4 (International IDEA · Global State of Democracy, 2025)` or
 * `51% [[cite:id]] (ILO, 2021)`.
 *
 * `prompt.ts` grounding rule 2 already forbids it ("a bare parenthetical is an
 * unlinked claim"); this is the enforcement. The publisher, title, vintage and
 * retrieval date all live in the provenance card the underlined figure opens,
 * so the parenthetical only adds noise — and its year was stealing the
 * underline from the figure the claim is actually about.
 *
 * Idempotent, and only ever fires next to a `[[cite:…]]` token.
 */
export function stripSourceAttribution(source: string): string {
  if (!source.includes("[[cite:")) return source;
  return source
    .replace(ATTRIB_BEFORE_RE, (all, _lead, inner: string, _gap, token: string) =>
      isSourceAttribution(inner) ? token : all,
    )
    .replace(ATTRIB_AROUND_RE, (all, _lead, inner: string, token: string) =>
      isSourceAttribution(inner) ? token : all,
    )
    .replace(ATTRIB_AFTER_RE, (all, token: string, _gap, inner: string) =>
      isSourceAttribution(inner) ? token : all,
    );
}

export function splitTrailingClaim(before: string): { head: string; claim: string; trail: string } {
  const wsMatch = before.match(/(\s*)$/);
  const trail = wsMatch ? wsMatch[1] : "";
  const core = trail ? before.slice(0, -trail.length) : before;
  if (!core) return { head: before, claim: "", trail: "" };

  const found = findTrailingFigure(core);
  if (!found) return { head: before, claim: "", trail: "" };
  // Everything between the cited figure and the cite token stays in the trail:
  // the chosen span is no longer necessarily the last thing on the line, and
  // dropping that remainder would silently delete words from the answer.
  return { head: core.slice(0, found.headEnd), claim: found.claim, trail: core.slice(found.figureEnd) + trail };
}

/** Re-join text across a dropped cite token without stranding the space that
 *  sat in front of it ("Sin cifras" + ". La villa…", not "Sin cifras ."). */
function joinAcrossDroppedCite(head: string, rest: string): string {
  return /\s$/.test(head) && /^[.,;:!?)\]}]/.test(rest)
    ? head.replace(/[ \t]+$/, "") + rest
    : head + rest;
}

/**
 * A whitespace-only trail is the space that sat between the figure and the
 * cite token. The token is gone, so keep that space only when it is the sole
 * word break before whatever follows — otherwise it doubles up the space the
 * following text already carries. Dropping it unconditionally glued the cited
 * span to the next word ("En 2006**Evo Morales**").
 */
function collapseCiteTrails(parts: CiteSpan[]): CiteSpan[] {
  const leadOf = (p: CiteSpan | undefined): string =>
    !p ? "" : p.kind === "text" ? p.text : p.claim;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const next = parts[i + 1];
    if (p.kind === "cite" && /^\s+$/.test(p.trail)) {
      p.trail = !next || /^[\s.,;:)\]}%‰]/.test(leadOf(next)) ? "" : " ";
      continue;
    }
    // A removed cite token can leave the space that preceded it stranded in
    // front of punctuation ("Sin cifras ."). Close it up.
    const strandsSpace = /\s$/.test(p.kind === "text" ? p.text : p.trail);
    if (!strandsSpace || !/^[.,;:!?)\]}]/.test(leadOf(next))) continue;
    if (p.kind === "text") p.text = p.text.replace(/[ \t]+$/, "");
    else p.trail = p.trail.replace(/[ \t]+$/, "");
  }
  return parts;
}

export function attachCiteSpans(rawSource: string): CiteSpan[] {
  // Every rendering surface goes through here (chat prose and tables, country
  // overview, state history, MarkdownWithCitations), so stripping the redundant
  // source parenthetical at this seam covers all of them — streaming included.
  const source = stripSourceAttribution(rawSource);
  const parts: CiteSpan[] = [];
  let last = 0;
  let pending: { head: string; ids: string[]; claim: string; trail: string } | null = null;

  const flush = () => {
    if (!pending) return;
    const head = normalizeHeadBeforeCite(pending.head, pending.claim);
    if (head) parts.push({ kind: "text", text: head });
    if (pending.claim) {
      parts.push({ kind: "cite", ids: pending.ids, claim: pending.claim, trail: pending.trail });
    } else if (pending.ids.length) {
      // Cite with no attachable span — do not emit a chip. The token is
      // dropped so a dangling [[cite:]] never resurfaces as [SOURCE]. The
      // prose that arrived alongside it is still real text, though: emit it,
      // or every clause between two unattachable cites vanishes from the page.
      if (pending.trail) parts.push({ kind: "text", text: pending.trail });
    }
    pending = null;
  };

  CITE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CITE_RE.exec(source))) {
    const before = source.slice(last, m.index);
    const split = splitTrailingClaim(before);
    if (split.claim) {
      flush();
      pending = { head: split.head, ids: [m[1]], claim: split.claim, trail: split.trail };
    } else if (pending) {
      pending.ids.push(m[1]);
      pending.trail = joinAcrossDroppedCite(pending.trail, before);
    } else {
      flush();
      pending = { head: before, ids: [m[1]], claim: "", trail: "" };
    }
    last = m.index + m[0].length;
  }

  const tail = last < source.length ? source.slice(last) : "";
  if (pending && !pending.claim && tail) {
    // Cite at the start of a run: take the following figure instead.
    const lead = splitLeadingClaim(tail);
    pending.claim = lead.claim;
    // Prose collected while no span was attachable sits BEFORE the figure the
    // cite is about to take from `tail` — fold it into the head, never drop it.
    pending.head = joinAcrossDroppedCite(pending.head, pending.trail);
    pending.trail = "";
    flush();
    if (lead.rest) parts.push({ kind: "text", text: lead.rest });
    return collapseCiteTrails(parts);
  }

  flush();
  if (tail) parts.push({ kind: "text", text: tail });
  return collapseCiteTrails(parts);
}

function splitLeadingClaim(after: string): { claim: string; rest: string } {
  const leadWs = after.match(/^\s*/)?.[0] ?? "";
  const core = after.slice(leadWs.length);
  const cm = core.match(new RegExp(`^(${FIGURE_CORE})`, "iu"));
  if (cm && /\d/.test(cm[1]) && isPlausibleFigure(cm[1])) {
    return { claim: cm[1].trim(), rest: core.slice(cm[0].length) };
  }
  return { claim: "", rest: after };
}
