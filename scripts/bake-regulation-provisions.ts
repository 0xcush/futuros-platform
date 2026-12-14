/**
 * bake-regulation-provisions.ts — name the law, quote the article.
 *
 * The Regulatory Observatory answers "how many instruments regulate X" (2,257
 * of them) but could never answer "WHICH law, and WHICH article". This script
 * ships the two datasets that close that gap:
 *
 *   1. public/data/regulation/_instruments.json  — the INSTRUMENT-level index.
 *      One flat row per catalogued instrument (law name, official reference,
 *      jurisdiction, year, status, issuing authority, the pillar + tags it
 *      governs, deep-link). Lets an answer say "la Ley N° 26.529 de Derechos
 *      del Paciente (2009)" instead of "el marco vigente tiene 51 instrumentos".
 *      Built from the baked cells — no network, always safe to re-run.
 *
 *   2. public/data/regulation/provisions/<ISO3>.json — PROVISION-level records
 *      (article text) for the instruments whose source publishes article-level
 *      structure, plus public/data/regulation/_provisions.json as the index.
 *      Each provision carries its verbatim text, the article label exactly as
 *      published, Constitute's own topic tags, and a deep link to that specific
 *      article anchor — enough for a click to open a snapshot of the provision
 *      instead of dumping the reader on a ministry homepage.
 *
 * COVERAGE IS THE HONEST PART. Measured over the whole corpus (2026-08-13):
 * only ONE of the six feeding sources publishes machine-readable article-level
 * text — CONSTITUTE (Constitute Project, CC-BY, article text + topic tags +
 * per-section anchors). CURATED_LAW / CLIMATE_LAWS / AI_GOV / BILLS / CONST
 * publish a title, a reference and a prose summary and nothing finer; 122 of
 * their records mention an article number *incidentally in prose* and 95 of
 * those are `synthetic:true` bill scenarios, so parsing prose for article
 * numbers would manufacture legal citations out of a cross-reference to a
 * DIFFERENT statute. We do not do that. Instruments with no article-level
 * source get `provisions: 0` and `provision_coverage: "none"` — a nullable
 * field and a published coverage number, never an invented article.
 *
 * Honesty contract (CLAUDE.md): provision text is re-hosted only from CC-BY
 * sources (the license gate in scripts/sources/registry/schema.ts), verbatim,
 * with attribution and a link to the exact section. `pillars` on a provision is
 * OUR editorial mapping of the source's topic tags and is labelled as such;
 * `topics` is the source's own tagging and is passed through untouched.
 *
 * Usage:
 *   bun run scripts/bake-regulation-provisions.ts              # index + provisions (network)
 *   bun run scripts/bake-regulation-provisions.ts --index-only # _instruments.json only, offline
 *   bun run scripts/bake-regulation-provisions.ts --reindex    # both indexes from disk, offline
 *   bun run scripts/bake-regulation-provisions.ts --only=ARG,PER
 *   bun run scripts/bake-regulation-provisions.ts --force      # accept a shrinking country
 *
 * Run AFTER scripts/bake-regulation.ts (it reads that bake's output).
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const REG_DIR = path.join(ROOT, "public", "data", "regulation");
const PROV_DIR = path.join(REG_DIR, "provisions");

const ARGV = process.argv.slice(2);
const INDEX_ONLY = ARGV.includes("--index-only");
/** Rebuild both indexes from the provision files already on disk — no network. */
const REINDEX = ARGV.includes("--reindex");
const FORCE = ARGV.includes("--force");
const ONLY = (ARGV.find((a) => a.startsWith("--only="))?.slice("--only=".length) ?? "")
  .split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);

/** Refuse to replace a country whose provision count collapses by more than this. */
const SHRINK_TOLERANCE = 0.8;
/** Hard ceiling on a single provision's stored text. It is a runaway guard, not a
 * budget: the longest real article in the 25 constitutions is 26,749 characters
 * (Mexico's art. 123), so at 40k nothing is cut today and a markup change that
 * made one "provision" swallow a whole document could not silently do so. When it
 * does fire, `truncated` is set and `chars_full` keeps the true length, so a
 * snapshot is never mistaken for the complete provision. */
const MAX_PROVISION_CHARS = 40000;

// ─── types (the shipped shapes; src/types/regulation.ts holds the UI model) ──
interface InstrumentRow {
  id: string;
  iso3: string;
  pillar: string;
  title: string;
  type: string;
  status: string;
  /** Official citation as published, e.g. "Ley N° 26.529". */
  reference?: string;
  authority?: string;
  enacted?: string | null;
  /** Year parsed from `enacted`; null when the source gives none. */
  year: number | null;
  summary?: string;
  source_key: string;
  url?: string;
  tags?: string[];
  /** True = illustrative placeholder, not a verifiable primary record. */
  synthetic?: boolean;
  /** How many article-level records exist for this instrument (0 = none published). */
  provisions: number;
  /** Where those records live, or null when the source has no article grain. */
  provisions_file: string | null;
}

interface Provision {
  id: string;
  iso3: string;
  /** The catalogue rows this provision belongs to (a constitution sits in 2 pillars). */
  instrument_ids: string[];
  instrument_title: string;
  /** Heading exactly as the source prints it ("Artículo 14bis", "16. Protection from…"). */
  label: string;
  /** The numeral inside the heading, for citation ("14bis", "16"). Null when the
   * source does not number the unit — we never assign it a number ourselves. */
  number: string | null;
  /** `section` = a titled but unnumbered unit (transitory dispositions, schedules)
   * whose text sits directly under a structural heading. */
  kind: "article" | "numbered-section" | "preamble" | "section";
  /** Structural breadcrumb above the provision (part → chapter → section). */
  context: string[];
  /** Verbatim provision text, as published by the CC-BY source. */
  text: string;
  chars_full: number;
  truncated: boolean;
  /** The source's own subject tags. */
  topics: { key: string; label: string }[];
  /** OUR mapping of those tags onto the 10 Futuros ejes (editorial, see PILLAR_MAP_NOTE). */
  pillars: string[];
  /** Section anchor at the source. */
  anchor: string;
  /** Deep link to THIS article, not to the document. */
  url: string;
  source_key: string;
  source_name: string;
  license: string;
  /** Language of the stored text. */
  lang: string;
  /** False when the stored text is a translation rather than the official-language text. */
  official_language_text: boolean;
}

// ─── topic → eje mapping ─────────────────────────────────────────────────────
// Constitute tags every section with keys from a 479-node topic tree (12 groups
// → ~60 subgroups → leaves). We map GROUPS and SUBGROUPS wholesale and override
// individual leaves where the group is too coarse to be useful (a "Social Right"
// can be health, education, work or the environment). A leaf with no override
// inherits its nearest mapped ancestor; a leaf with no mapped ancestor resolves
// to [] and is reported in `unmapped_topics` rather than forced into a pillar.
const PILLAR_MAP_NOTE =
  "Clasificación editorial de Futuros: los `topics` son las etiquetas del Constitute Project (fuente); " +
  "`pillars` es nuestra traducción de esas etiquetas a los 10 ejes. Grupos y subgrupos se mapean en bloque; " +
  "las hojas listadas explícitamente sobrescriben a su grupo. Las etiquetas sin correspondencia quedan sin eje.";

const TOPIC_NODE_PILLARS: Record<string, string[]> = {
  // groups
  amendment: ["gobernanza-democratica"],
  culture_and_identity: ["cohesion-social-inclusion"],
  elections: ["gobernanza-democratica"],
  executive: ["gobernanza-democratica"],
  federalism: ["gobernanza-democratica"],
  international_law: ["gobernanza-democratica"],
  judiciary: ["justicia-estado-derecho"],
  legislature: ["gobernanza-democratica"],
  principles_and_symbols: ["gobernanza-democratica"],
  regulation_and_oversight: ["gobernanza-democratica"],
  rights_and_duties: ["justicia-estado-derecho"],
  special_sections: ["gobernanza-democratica"],
  // subgroups that diverge from their group
  Military: ["seguridad"],
  Citizenship: ["gobernanza-democratica", "cohesion-social-inclusion"],
  Media_and_Communications: ["infraestructura", "gobernanza-democratica"],
  Social_Issues: ["salud", "seguridad"],
  Citizen_Duties: ["gobernanza-democratica"],
  General_Duties: ["gobernanza-democratica"],
  Civil_and_Political_Rights: ["gobernanza-democratica"],
  Economic_Rights: ["trabajo-economia"],
  Legal_Procedural_Rights: ["justicia-estado-derecho"],
  Social_Rights: ["cohesion-social-inclusion"],
  Physical_Integrity_Rights: ["justicia-estado-derecho", "seguridad"],
  Minority_Rights: ["cohesion-social-inclusion"],
  Enforcement: ["justicia-estado-derecho"],
  // leaves — the sectoral ejes live here, one level below any group
  health: ["salud"],
  illsub: ["salud", "seguridad"],
  achighed: ["educacion"],
  edfree: ["educacion"],
  edcomp: ["educacion"],
  acfree: ["educacion", "innovacion-soberania-tecnologica"],
  science: ["innovacion-soberania-tecnologica"],
  scifree: ["innovacion-soberania-tecnologica"],
  intprop: ["innovacion-soberania-tecnologica", "trabajo-economia"],
  env: ["medio-ambiente-clima"],
  water: ["medio-ambiente-clima", "infraestructura"],
  resrce: ["medio-ambiente-clima", "trabajo-economia"],
  telecom: ["infraestructura"],
  radio: ["infraestructura"],
  tv: ["infraestructura"],
  medcom: ["infraestructura"],
  govmed: ["gobernanza-democratica", "infraestructura"],
  shelter: ["cohesion-social-inclusion", "infraestructura"],
  work: ["trabajo-economia"],
  provwork: ["trabajo-economia"],
  safework: ["trabajo-economia"],
  remuner: ["trabajo-economia"],
  strike: ["trabajo-economia"],
  jointrde: ["trabajo-economia"],
  childwrk: ["trabajo-economia", "cohesion-social-inclusion"],
  leisure: ["trabajo-economia"],
  occupate: ["trabajo-economia"],
  busines: ["trabajo-economia"],
  freecomp: ["trabajo-economia"],
  bank: ["trabajo-economia"],
  taxes: ["trabajo-economia"],
  conright: ["trabajo-economia", "cohesion-social-inclusion"],
  finsup1: ["cohesion-social-inclusion"],
  finsup2: ["trabajo-economia", "cohesion-social-inclusion"],
  finsup3: ["cohesion-social-inclusion"],
  finsup4: ["cohesion-social-inclusion"],
  standliv: ["cohesion-social-inclusion"],
  arms: ["seguridad"],
  milserv: ["seguridad"],
  war: ["seguridad"],
  prisonrg: ["justicia-estado-derecho"],
  infoacc: ["gobernanza-democratica"],
  cc: ["gobernanza-democratica", "justicia-estado-derecho"],
  ombuds: ["gobernanza-democratica", "justicia-estado-derecho"],
  hr: ["gobernanza-democratica", "justicia-estado-derecho"],
  truthcom: ["justicia-estado-derecho"],
  mun: ["gobernanza-democratica"],
  sub: ["gobernanza-democratica"],
};

/** Official language of each constitution's authoritative text (fact, not a preference). */
const OFFICIAL_LANG: Record<string, string> = {
  ARG: "es", BLZ: "en", BOL: "es", BRA: "pt", CHL: "es", COL: "es", CRI: "es",
  CUB: "es", DOM: "es", ECU: "es", GTM: "es", GUY: "en", HND: "es", HTI: "fr",
  JAM: "en", MEX: "es", NIC: "es", PAN: "es", PER: "es", PRY: "es", SLV: "es",
  SUR: "nl", TTO: "en", URY: "es", VEN: "es",
};

// ─── small helpers ───────────────────────────────────────────────────────────
/** Year out of an ISO date or a bare year. The window starts at 1700, not at 1900
 * like the one in bake-regulation.ts: that narrower regex reads Argentina's 1853
 * constitution as "no year", and a 19th-century founding statute is exactly the
 * kind of instrument an answer needs to date. Second digit 7-9 keeps decree
 * numbers such as "1377/2013" from passing as years. */
function yearOf(s?: string | null): number | null {
  if (!s) return null;
  const m = String(s).match(/\b(1[7-9]\d{2}|20\d{2})\b/);
  return m ? Number(m[0]) : null;
}

/**
 * Named entities that actually occur in this corpus. The accented set is not
 * optional decoration: Constitute emits `Decimos&eacute;ptima.` inside the
 * list-marker attribute, and a partial decoder ships that string into the
 * quoted text of a constitution. `residualEntities()` below counts whatever
 * this table misses, so a new one surfaces in the run report instead of on the
 * page.
 */
const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", shy: "",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ",
  Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ",
  agrave: "à", egrave: "è", igrave: "ì", ograve: "ò", ugrave: "ù",
  Agrave: "À", Egrave: "È", Igrave: "Ì", Ograve: "Ò", Ugrave: "Ù",
  acirc: "â", ecirc: "ê", icirc: "î", ocirc: "ô", ucirc: "û",
  Acirc: "Â", Ecirc: "Ê", Icirc: "Î", Ocirc: "Ô", Ucirc: "Û",
  auml: "ä", euml: "ë", iuml: "ï", ouml: "ö", uuml: "ü", yuml: "ÿ",
  Auml: "Ä", Euml: "Ë", Iuml: "Ï", Ouml: "Ö", Uuml: "Ü",
  atilde: "ã", otilde: "õ", Atilde: "Ã", Otilde: "Õ",
  ccedil: "ç", Ccedil: "Ç", aring: "å", Aring: "Å", oslash: "ø", Oslash: "Ø",
  aelig: "æ", AElig: "Æ", szlig: "ß",
  ordf: "ª", ordm: "º", deg: "°", sect: "§", para: "¶", middot: "·",
  laquo: "«", raquo: "»", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  ndash: "–", mdash: "—", hellip: "…", bull: "•", dagger: "†",
  iexcl: "¡", iquest: "¿", cent: "¢", pound: "£", euro: "€", copy: "©", reg: "®",
  times: "×", divide: "÷", frac12: "½", frac14: "¼", frac34: "¾", sup2: "²", sup3: "³",
};

function decodeEntities(s: string): string {
  return (s || "")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&([A-Za-z][A-Za-z0-9]{1,9});/g, (m, name) => NAMED_ENTITIES[name] ?? m);
}

/** Named entities this decoder did not know — reported, never silently shipped. */
function residualEntities(s: string): string[] {
  return [...new Set((s.match(/&[A-Za-z][A-Za-z0-9]{1,9};/g) ?? []))];
}

/** Strip tags + entities from an HTML fragment and collapse whitespace. */
function textOf(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

async function fetchText(url: string, timeoutMs = 45000, retries = 3): Promise<string> {
  // A dropped constitution is not cosmetic — it silently deletes a country's
  // article-level layer — so retry hard and let the caller keep the prior file.
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "text/html" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

// ─── Constitute page parser ──────────────────────────────────────────────────
/**
 * Constitute renders a constitution as a flat stream of `<!--Section: section/N,
 * type: T-->` markers, each followed by a `<div id="sN" class="… levelL …">`
 * (or an `<li id="sN">` for enumerated items). `type` is `title` (a heading —
 * either an article or a structural part/chapter) or `body`/`list` (text that
 * belongs to the last heading). The `sN` id is the page's own anchor, which is
 * what makes a per-ARTICLE deep link possible.
 */
interface Chunk {
  type: string;
  level: number | null;
  anchor: string | null;
  heading: string | null;
  topics: { key: string; label: string }[];
  text: string;
}

function parseSections(html: string): Chunk[] {
  // Drop scripts/styles first: the last chunk runs to end-of-document, so page
  // JS would otherwise be scraped in as constitutional text. For the same
  // reason the document is cut at the site chrome that follows the text —
  // without it, Argentina's final transitory clause ended "…reemplaza al hasta
  // ahora vigente. Back to Top Qué hay de nuevo Sobre Constitute".
  let body = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ");
  const chromeAt = body.search(/<div class="footer-b2t"|<footer\b/i);
  if (chromeAt > 0) body = body.slice(0, chromeAt);

  const marks: { type: string; at: number }[] = [];
  const re = /<!--Section: section\/\d+, type: (\w*)-->/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) marks.push({ type: m[1] || "", at: m.index + m[0].length });

  return marks.map((mk, i) => {
    const raw = body.slice(mk.at, i + 1 < marks.length ? marks[i + 1].at : body.length);
    const lvl = /class="section[^"]*\blevel(\d+)\b/.exec(raw);
    const anchor = /\bid="(s\d+)"/.exec(raw);
    const headingM = /<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/.exec(raw);
    const topics = [...raw.matchAll(/<span class="topic" data-topic="([^"]+)"[^>]*>([\s\S]*?)<\/span>/g)]
      .map((t) => ({ key: t[1], label: textOf(t[2]).replace(/,\s*$/, "") }));
    // The list marker ("a. ", "1. ") carries the inciso label a lawyer cites.
    const marker = decodeEntities(/list-style-type:\s*'([^']*)'/.exec(raw)?.[1] ?? "").trim();
    const content = raw
      .replace(/<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>/g, " ")
      .replace(/<div class="section-topic">[\s\S]*?<\/div>/g, " ");
    const text = textOf(content);
    return {
      type: mk.type,
      level: lvl ? Number(lvl[1]) : null,
      anchor: anchor?.[1] ?? null,
      heading: headingM ? textOf(headingM[1]) : null,
      topics,
      text: text && marker ? `${marker} ${text}` : text,
    };
  });
}

/** "Artículo 14bis" · "Art. 5" · "Art 1" (Constitute's Brazil) · "Artigo 6" ·
 * "Article 12" · "Section 4". Longest unit words first so "Artículo" never
 * degrades to the bare "Art" branch. */
const ARTICLE_RE = /^(?:art[íi]culos?|artigos?|articles?|artikel|art\.?|secci[óo]n|sec[çc][ãa]o|sections?)\s*\.?\s*n?[º°]?\s*([0-9]+[^\s.,;:]*)/i;
/** The Westminster convention used by BLZ/GUY/JAM/TTO: "16. Protection from…". */
const NUMBERED_RE = /^([0-9]+[A-Za-z]?)\.\s+\S/;
const PREAMBLE_RE = /^(?:pre[áa]mbulo|pre[âa]mbulo|preamble)\b/i;

function classifyHeading(h: string): { kind: Provision["kind"]; number: string | null } | null {
  if (PREAMBLE_RE.test(h)) return { kind: "preamble", number: null };
  const a = ARTICLE_RE.exec(h);
  if (a) return { kind: "article", number: a[1] };
  const n = NUMBERED_RE.exec(h);
  if (n) return { kind: "numbered-section", number: n[1] };
  return null;
}

interface ParsedConstitution {
  provisions: Omit<Provision, "instrument_ids" | "instrument_title" | "source_key" | "source_name" | "license" | "lang" | "official_language_text" | "iso3">[];
  /** Text blocks that preceded any heading — reported, never silently dropped. */
  orphan_blocks: number;
}

function parseConstitution(html: string, pageUrl: string): ParsedConstitution {
  const chunks = parseSections(html);
  const out: ParsedConstitution["provisions"] = [];
  // The heading stack holds BOTH structural headings (part/chapter) and provision
  // headings, because a sub-unit is only citable through its parent: Colombia's
  // "Parágrafo 1" hangs one level below "Artículo 48" and means nothing without
  // it. A heading pops every entry at or below its own level, so siblings never
  // inherit each other.
  const structure: { level: number; text: string }[] = [];
  let current: (typeof out)[number] | null = null;
  let buffer: string[] = [];
  let topics: Map<string, string> = new Map();
  let orphan = 0;
  // Text can also hang directly off a structural heading: Argentina's 17
  // transitory clauses are list items under one "DISPOSICIONES TRANSITORIAS"
  // title, with no article number anywhere. Dropping them would lose real
  // provisions; numbering them ourselves would invent citations. So the last
  // structural heading stays armed and adopts that text as one `kind:"section"`
  // record carrying its heading verbatim and `number: null`.
  let armed: { heading: string; topics: { key: string; label: string }[] } | null = null;

  const open = (
    heading: string,
    kind: Provision["kind"],
    number: string | null,
    anchor: string,
    seed: { key: string; label: string }[],
    context: string[],
  ) => {
    for (const t of seed) topics.set(t.key, t.label);
    current = {
      id: "", // filled by the caller (needs the ISO3)
      label: heading,
      number,
      kind,
      context,
      text: "",
      chars_full: 0,
      truncated: false,
      topics: [],
      pillars: [],
      anchor,
      url: anchor ? `${pageUrl}#${anchor}` : pageUrl,
    };
  };

  const close = () => {
    const cur = current;
    current = null;
    const full = buffer.join(" ").replace(/\s+/g, " ").trim();
    buffer = [];
    const collected = [...topics.entries()].map(([key, label]) => ({ key, label }));
    topics = new Map();
    if (!cur) return;
    cur.text = full.length > MAX_PROVISION_CHARS ? full.slice(0, MAX_PROVISION_CHARS).trimEnd() + " […]" : full;
    cur.chars_full = full.length;
    cur.truncated = full.length > MAX_PROVISION_CHARS;
    cur.topics = collected;
    // A heading with no text under it is a table-of-contents artefact, not a provision.
    if (full.length > 0) out.push(cur);
  };

  for (const c of chunks) {
    if (c.type === "title") {
      close();
      const heading = c.heading;
      if (!heading) {
        // A title block with topic tags but no heading: upstream lost the article
        // number (Constitute's Mexico page does this at art. 51). Keep the tags
        // for whatever provision adopts the text — do NOT guess the number.
        for (const t of c.topics) topics.set(t.key, t.label);
        continue;
      }
      const lvl = c.level ?? 0;
      while (structure.length && structure[structure.length - 1].level >= lvl) structure.pop();
      const cls = classifyHeading(heading);
      const context = structure.map((s) => s.text);
      structure.push({ level: lvl, text: heading });
      if (!cls) {
        // Structural heading (part / chapter / "Parágrafo único"): becomes context,
        // and stands armed in case text hangs off it directly.
        armed = { heading, topics: c.topics };
        continue;
      }
      armed = null;
      open(heading, cls.kind, cls.number, c.anchor ?? "", c.topics, context);
      if (c.text) buffer.push(c.text);
      continue;
    }
    if (!c.text && !c.topics.length) continue;
    if (!current) {
      if (!armed) { if (c.text) orphan++; continue; }
      // The armed heading is the label, so it is not also its own context — but
      // everything above it (including the parent article) is.
      open(armed.heading, "section", null, c.anchor ?? "", armed.topics, structure.slice(0, -1).map((s) => s.text));
      armed = null;
    }
    for (const t of c.topics) topics.set(t.key, t.label);
    if (c.text) buffer.push(c.text);
  }
  close();
  return { provisions: out, orphan_blocks: orphan };
}

// ─── topic tree (for ancestor resolution) ────────────────────────────────────
const TOPICS_URL = "https://www.constituteproject.org/service/topics?lang=es";
const TOPICS_CACHE = path.join(PROV_DIR, "_topics.json");

interface TopicNode { key: string; label: string; parent: string | null }

async function loadTopicTree(): Promise<Record<string, TopicNode>> {
  const flatten = (nodes: any[], parent: string | null, into: Record<string, TopicNode>) => {
    for (const n of nodes ?? []) {
      if (!n?.key) continue;
      // A leaf can appear under several groups (e.g. `freerel` under Religion and
      // under Civil rights). First parent wins — the map only needs one path to a
      // mapped ancestor, and both paths land on a defensible eje.
      if (!into[n.key]) into[n.key] = { key: n.key, label: String(n.label ?? n.key), parent };
      flatten(n.topics ?? [], n.key, into);
    }
    return into;
  };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    const res = await fetch(TOPICS_URL, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const tree = flatten(await res.json(), null, {});
    if (Object.keys(tree).length) {
      await fs.mkdir(PROV_DIR, { recursive: true });
      await fs.writeFile(TOPICS_CACHE, JSON.stringify(tree, null, 2) + "\n");
      return tree;
    }
    throw new Error("empty catalogue");
  } catch (e) {
    console.warn(`[provisions] topic catalogue unreachable (${(e as Error).message}) — falling back to the cached copy`);
    try {
      return JSON.parse(await fs.readFile(TOPICS_CACHE, "utf8"));
    } catch {
      console.warn("[provisions] no cached topic catalogue — only explicitly mapped leaves get an eje");
      return {};
    }
  }
}

function pillarsForTopic(key: string, tree: Record<string, TopicNode>): string[] {
  let node: string | null = key;
  const seen = new Set<string>();
  while (node && !seen.has(node)) {
    seen.add(node);
    const hit = TOPIC_NODE_PILLARS[node];
    if (hit) return hit;
    node = tree[node]?.parent ?? null;
  }
  return [];
}

// ─── part A · the instrument index ───────────────────────────────────────────
interface CellFile {
  iso3: string; country: string; pillar: string; pillar_label: string;
  instruments: any[];
}

async function readCells(): Promise<CellFile[]> {
  const files = (await fs.readdir(REG_DIR)).filter((f) => f.endsWith(".json") && !f.startsWith("_"));
  const cells: CellFile[] = [];
  for (const f of files.sort()) {
    try {
      cells.push(JSON.parse(await fs.readFile(path.join(REG_DIR, f), "utf8")));
    } catch (e) {
      console.warn(`[provisions] unreadable cell ${f} (${(e as Error).message}) — skipped`);
    }
  }
  return cells;
}

/** provisions on disk, keyed by instrument id. */
async function provisionCounts(): Promise<Map<string, { count: number; file: string }>> {
  const out = new Map<string, { count: number; file: string }>();
  let files: string[] = [];
  try {
    files = (await fs.readdir(PROV_DIR)).filter((f) => f.endsWith(".json") && !f.startsWith("_"));
  } catch { return out; }
  for (const f of files) {
    try {
      const d = JSON.parse(await fs.readFile(path.join(PROV_DIR, f), "utf8"));
      const rel = `regulation/provisions/${f}`;
      for (const id of d.instrument_ids ?? []) out.set(id, { count: d.provisions?.length ?? 0, file: rel });
    } catch { /* a corrupt provision file must not take the index down */ }
  }
  return out;
}

async function bakeInstrumentIndex(generated_at: string): Promise<{ total: number; withProv: number }> {
  const index = JSON.parse(await fs.readFile(path.join(REG_DIR, "_index.json"), "utf8"));
  const cells = await readCells();
  const counts = await provisionCounts();

  const rows: InstrumentRow[] = [];
  for (const cell of cells) {
    for (const i of cell.instruments ?? []) {
      const prov = counts.get(i.id);
      rows.push({
        id: i.id,
        iso3: cell.iso3,
        pillar: cell.pillar,
        title: i.title,
        type: i.type,
        status: i.status,
        reference: i.reference,
        authority: i.authority,
        enacted: i.enacted ?? null,
        // `reference` only counts when it IS a year (Climate-Laws writes "2019"
        // there). Scanning it for a 4-digit run would read the law NUMBER as a
        // year — "Ley 1964/2019" would come back as 1964.
        year: yearOf(i.enacted) ?? (/^\s*(19|20)\d{2}\s*$/.test(String(i.reference ?? "")) ? Number(String(i.reference).trim()) : null),
        summary: i.summary,
        source_key: i.source_key,
        url: i.url,
        tags: i.tags?.length ? i.tags : undefined,
        synthetic: i.synthetic ? true : undefined,
        provisions: prov?.count ?? 0,
        provisions_file: prov && prov.count > 0 ? prov.file : null,
      });
    }
  }
  rows.sort((a, b) => a.iso3.localeCompare(b.iso3) || a.pillar.localeCompare(b.pillar) || (b.year ?? 0) - (a.year ?? 0));

  const bySource: Record<string, { instruments: number; with_provisions: number }> = {};
  for (const r of rows) {
    const s = (bySource[r.source_key] ??= { instruments: 0, with_provisions: 0 });
    s.instruments++;
    if (r.provisions > 0) s.with_provisions++;
  }
  const withProv = rows.filter((r) => r.provisions > 0).length;

  const out = {
    generated_at,
    title_es: "Índice de instrumentos del Observatorio Regulatorio",
    description_es:
      "Un registro por instrumento catalogado (ley, código, decreto, estrategia, proyecto de ley, constitución) " +
      "con su nombre, referencia oficial, país, año, estado, autoridad emisora, eje que regula y enlace al registro " +
      "de la fuente. Existe para poder NOMBRAR la norma aplicable en lugar de contar instrumentos.",
    method_es:
      "Proyección plana de public/data/regulation/<eje>__<ISO3>.json. No agrega ni interpreta: cada campo proviene " +
      "del registro baked. `provisions` indica cuántos artículos publicados tenemos para ese instrumento; 0 significa " +
      "que la fuente no publica el texto a nivel de artículo, nunca que la norma no tenga artículos.",
    // Slugs and ISO3 codes only. `src/data/parameters.ts` is the single label
    // authority (see state/TAXONOMY_GLOSSARY.md); baking a 14th copy of the eje
    // names here is exactly the drift T-1 exists to stop.
    labels_note_es:
      "Este archivo no lleva etiquetas legibles: los nombres de eje y país se resuelven con " +
      "paramName()/countryName() (src/data/parameters.ts + src/data/geographies.ts), que son la autoridad única.",
    pillars: (index.pillars ?? []).map((p: any) => p.slug),
    countries: (index.countries ?? []).map((c: any) => c.iso3),
    sources: index.sources,
    instrument_count: rows.length,
    synthetic_instruments: {
      count: rows.filter((r) => r.synthetic).length,
      note_es:
        "Registros ilustrativos (escenarios del rastreador de proyectos de ley y de procesos constitucionales), " +
        "no normas verificables. Llevan synthetic:true y NUNCA deben citarse como derecho vigente ni nombrarse " +
        "como ley existente.",
    },
    provision_coverage: {
      instruments_with_provisions: withProv,
      instruments_total: rows.length,
      pct: rows.length ? Math.round((withProv / rows.length) * 1000) / 10 : 0,
      by_source: bySource,
      note_es:
        "Sólo CONSTITUTE (Constitute Project, CC-BY) publica el texto a nivel de artículo de forma legible por máquina. " +
        "Las demás fuentes publican título, referencia y resumen; para esos instrumentos el detalle de artículo es null " +
        "y el enlace lleva al registro oficial. No se infieren números de artículo a partir de prosa.",
    },
    instruments: rows,
  };
  await fs.writeFile(path.join(REG_DIR, "_instruments.json"), JSON.stringify(out, null, 2) + "\n");

  // Compact id → source_key map for client-side regulation cite routing
  // (src/lib/source-registry.ts). Rebuilt whenever the instrument index changes.
  const idSourceKey: Record<string, string> = {};
  for (const r of rows) idSourceKey[r.id] = r.source_key;
  await fs.writeFile(path.join(REG_DIR, "_id-source-key.json"), JSON.stringify(idSourceKey) + "\n");

  return { total: rows.length, withProv };
}

// ─── part B · provisions ─────────────────────────────────────────────────────
interface ConstitutionTarget {
  iso3: string;
  country: string;
  key: string;          // Constitute id, e.g. "Argentina_1994"
  baseUrl: string;      // page url without the ?lang
  title: string;
  instrument_ids: string[];
}

/** Collect the constitutions the catalogue already ships, from the baked cells. */
function constitutionTargets(cells: CellFile[]): ConstitutionTarget[] {
  const byIso = new Map<string, ConstitutionTarget>();
  for (const cell of cells) {
    for (const i of cell.instruments ?? []) {
      if (i.source_key !== "CONSTITUTE" || !i.url) continue;
      const key = /\/constitution\/([^?#/]+)/.exec(i.url)?.[1];
      if (!key) continue;
      const t = byIso.get(cell.iso3);
      if (t) { if (!t.instrument_ids.includes(i.id)) t.instrument_ids.push(i.id); continue; }
      byIso.set(cell.iso3, {
        iso3: cell.iso3,
        country: cell.country,
        key,
        baseUrl: `https://www.constituteproject.org/constitution/${key}`,
        title: i.title,
        instrument_ids: [i.id],
      });
    }
  }
  return [...byIso.values()].sort((a, b) => a.iso3.localeCompare(b.iso3));
}

/**
 * Pick the language to store. Constitute publishes a `data-languages` attribute
 * listing the translations it actually has; asking for one it does not have
 * silently serves English (measured on Surinam_1992?lang=nl), so the attribute
 * is the only safe way to choose. Preference: the constitution's official
 * language → Spanish (the product's primary language) → English.
 */
function pickLang(available: string[], iso3: string): string {
  const wanted = [OFFICIAL_LANG[iso3], "es", "en"].filter(Boolean) as string[];
  for (const w of wanted) if (available.includes(w)) return w;
  return available[0] ?? "en";
}

async function bakeCountryProvisions(
  t: ConstitutionTarget,
  tree: Record<string, TopicNode>,
  generated_at: string,
): Promise<{ iso3: string; count: number; skipped?: string }> {
  const firstUrl = `${t.baseUrl}?lang=en`;
  let html: string;
  try {
    html = await fetchText(firstUrl);
  } catch (e) {
    return { iso3: t.iso3, count: 0, skipped: `fetch failed (${(e as Error).message})` };
  }
  const available = (/data-languages="([^"]*)"/.exec(html)?.[1] ?? "en")
    .split(",").map((s) => s.trim()).filter(Boolean);
  const lang = pickLang(available, t.iso3);
  const pageUrl = `${t.baseUrl}?lang=${lang}`;
  if (lang !== "en") {
    try {
      html = await fetchText(pageUrl);
    } catch (e) {
      return { iso3: t.iso3, count: 0, skipped: `fetch failed for lang=${lang} (${(e as Error).message})` };
    }
  }

  const parsed = parseConstitution(html, pageUrl);
  if (!parsed.provisions.length) return { iso3: t.iso3, count: 0, skipped: "no article-level sections parsed" };

  const provisions: Provision[] = parsed.provisions.map((p) => ({
    ...p,
    id: `${t.iso3}-const-${p.anchor || "na"}`,
    iso3: t.iso3,
    instrument_ids: t.instrument_ids,
    instrument_title: t.title,
    pillars: [...new Set(p.topics.flatMap((tp) => pillarsForTopic(tp.key, tree)))].sort(),
    source_key: "CONSTITUTE",
    source_name: "Constitute Project",
    license: "CC-BY",
    lang,
    official_language_text: lang === OFFICIAL_LANG[t.iso3],
  }));

  // Country-shrink guard, same principle as ingest-regulation.ts: a partial page
  // (upstream mid-revision, markup change) must not silently delete articles.
  const outPath = path.join(PROV_DIR, `${t.iso3}.json`);
  let prior = 0;
  try { prior = (JSON.parse(await fs.readFile(outPath, "utf8")).provisions ?? []).length; } catch { /* first run */ }
  if (!FORCE && prior && provisions.length < prior * SHRINK_TOLERANCE) {
    return {
      iso3: t.iso3, count: prior,
      skipped: `REFUSED: ${provisions.length} provisions would replace ${prior} on disk (>${Math.round((1 - SHRINK_TOLERANCE) * 100)}% loss). Re-run with --force once verified.`,
    };
  }

  const byPillar: Record<string, number> = {};
  for (const p of provisions) for (const pl of p.pillars) byPillar[pl] = (byPillar[pl] ?? 0) + 1;
  const unknownEntities = residualEntities(provisions.map((p) => `${p.label} ${p.text}`).join(" "));
  if (unknownEntities.length) {
    console.warn(`[provisions] ${t.iso3} carries undecoded entities: ${unknownEntities.join(" ")} — extend NAMED_ENTITIES`);
  }

  const doc = {
    generated_at,
    iso3: t.iso3,
    country: t.country,
    instrument_ids: t.instrument_ids,
    instrument_title: t.title,
    constitution_key: t.key,
    url: pageUrl,
    source_key: "CONSTITUTE",
    source_name: "Constitute Project",
    license: "CC-BY",
    attribution: "Constitute Project (constituteproject.org), CC-BY. Texto reproducido con atribución; cada artículo enlaza a su sección en la fuente.",
    lang,
    official_language: OFFICIAL_LANG[t.iso3] ?? null,
    is_translation: lang !== OFFICIAL_LANG[t.iso3],
    languages_available: available,
    provision_count: provisions.length,
    provisions_by_pillar: byPillar,
    orphan_text_blocks: parsed.orphan_blocks,
    undecoded_entities: unknownEntities,
    provisions,
  };
  await fs.mkdir(PROV_DIR, { recursive: true });
  await fs.writeFile(outPath, JSON.stringify(doc, null, 2) + "\n");
  return { iso3: t.iso3, count: provisions.length };
}

async function bakeProvisionsIndex(cells: CellFile[], generated_at: string) {
  const index = JSON.parse(await fs.readFile(path.join(REG_DIR, "_index.json"), "utf8"));
  const files = (await fs.readdir(PROV_DIR)).filter((f) => f.endsWith(".json") && !f.startsWith("_")).sort();
  const countries: any[] = [];
  const byPillar: Record<string, { provisions: number; countries: Set<string> }> = {};
  const unmapped = new Map<string, { label: string; n: number }>();
  let totalProvisions = 0;
  const instrumentIds = new Set<string>();

  for (const f of files) {
    const d = JSON.parse(await fs.readFile(path.join(PROV_DIR, f), "utf8"));
    totalProvisions += d.provision_count ?? 0;
    for (const id of d.instrument_ids ?? []) instrumentIds.add(id);
    for (const [pl, n] of Object.entries(d.provisions_by_pillar ?? {})) {
      const slot = (byPillar[pl] ??= { provisions: 0, countries: new Set() });
      slot.provisions += n as number;
      slot.countries.add(d.iso3);
    }
    for (const p of d.provisions ?? []) {
      if (p.pillars?.length) continue;
      for (const t of p.topics ?? []) {
        const u = unmapped.get(t.key) ?? { label: t.label, n: 0 };
        u.n++;
        unmapped.set(t.key, u);
      }
    }
    countries.push({
      iso3: d.iso3, country: d.country, constitution_key: d.constitution_key,
      instrument_ids: d.instrument_ids, url: d.url, lang: d.lang,
      is_translation: d.is_translation, provision_count: d.provision_count,
      provisions_by_pillar: d.provisions_by_pillar,
      file: `regulation/provisions/${f}`,
    });
  }

  const totalInstruments = cells.reduce((a, c) => a + (c.instruments?.length ?? 0), 0);
  const out = {
    generated_at,
    title_es: "Disposiciones — texto a nivel de artículo",
    description_es:
      "Artículos individuales de los instrumentos cuya fuente publica el texto artículo por artículo. Cada disposición " +
      "trae su encabezado tal como lo imprime la fuente, el texto literal, las etiquetas temáticas de la fuente y un " +
      "enlace profundo a esa sección exacta — para citar el artículo aplicable y mostrarlo, no para mandar al lector a " +
      "la portada de un congreso.",
    method_es:
      "Fuente: Constitute Project (CC-BY). Se conserva el encabezado literal ('Artículo 14bis', '16. Protection from…'), " +
      "el texto del artículo y su ancla de sección. `pillars` es clasificación editorial de Futuros sobre las etiquetas " +
      "temáticas de la fuente; `topics` son las etiquetas originales.",
    coverage: {
      instruments_with_provisions: instrumentIds.size,
      instruments_total: totalInstruments,
      pct_instruments: totalInstruments ? Math.round((instrumentIds.size / totalInstruments) * 1000) / 10 : 0,
      countries_with_provisions: countries.length,
      countries_total: index.countries?.length ?? 25,
      provision_count: totalProvisions,
      note_es:
        "El texto a nivel de artículo existe únicamente donde la fuente lo publica de forma legible por máquina. " +
        "Hoy eso son las constituciones (Constitute Project, CC-BY). Para leyes, decretos y estrategias las fuentes " +
        "publican título, referencia y resumen: esos instrumentos quedan con provisions:0 y su enlace apunta al " +
        "registro oficial. Nunca se infiere un número de artículo.",
    },
    pillar_map_note: PILLAR_MAP_NOTE,
    labels_note_es:
      "Sólo slugs: los nombres de eje se resuelven con paramName() (src/data/parameters.ts), la autoridad única.",
    by_pillar: (index.pillars ?? []).map((p: any) => ({
      pillar: p.slug,
      provision_count: byPillar[p.slug]?.provisions ?? 0,
      countries: byPillar[p.slug]?.countries.size ?? 0,
    })).sort((a: any, b: any) => b.provision_count - a.provision_count),
    unmapped_topics: [...unmapped.entries()]
      .map(([key, v]) => ({ key, label: v.label, provisions: v.n }))
      .sort((a, b) => b.provisions - a.provisions),
    countries,
  };
  await fs.writeFile(path.join(REG_DIR, "_provisions.json"), JSON.stringify(out, null, 2) + "\n");
  return out;
}

// ─── main ────────────────────────────────────────────────────────────────────
async function main() {
  const generated_at = new Date().toISOString();
  const cells = await readCells();
  if (!cells.length) {
    console.error("[provisions] no baked regulation cells found — run scripts/bake-regulation.ts first");
    process.exit(1);
  }

  if (!INDEX_ONLY) {
    if (!REINDEX) {
      const targets = constitutionTargets(cells)
        .filter((t) => !ONLY.length || ONLY.includes(t.iso3));
      if (!targets.length) console.warn("[provisions] no constitution targets matched — nothing to fetch");
      const tree = await loadTopicTree();
      let ok = 0;
      for (const t of targets) {
        const r = await bakeCountryProvisions(t, tree, generated_at);
        if (r.skipped) console.warn(`[provisions] ${t.iso3} ${r.skipped}`);
        else { ok++; console.log(`[provisions] ${t.iso3} ${String(r.count).padStart(4)} artículos · ${t.key}`); }
      }
      console.log(`[provisions] ${ok}/${targets.length} constitutions written`);
    }
    const idx = await bakeProvisionsIndex(cells, generated_at);
    console.log(
      `[provisions] ${idx.coverage.provision_count} provisions · ` +
      `${idx.coverage.countries_with_provisions}/${idx.coverage.countries_total} countries · ` +
      `${idx.unmapped_topics.length} topic keys with no eje`,
    );
    console.log("[provisions] by eje:");
    for (const p of idx.by_pillar) {
      console.log(`  ${String(p.pillar).padEnd(34)} ${String(p.provision_count).padStart(5)} art. · ${p.countries} países`);
    }
  }

  const { total, withProv } = await bakeInstrumentIndex(generated_at);
  console.log(
    `[instruments] ${total} instruments indexed → regulation/_instruments.json · ` +
    `${withProv} (${Math.round((withProv / total) * 1000) / 10}%) carry article-level detail`,
  );
}

main().catch((e) => { console.error("[provisions] fatal:", e); process.exit(1); });
