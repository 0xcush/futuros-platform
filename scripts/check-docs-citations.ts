/**
 * Prebuild gate: every hardcoded citation count in `docs/` must still be the
 * number `public/data/citations.json` actually holds.
 *
 * WHY THIS EXISTS. The docs site (docs.futuros.xyz, VitePress out of `docs/`)
 * quotes the size of the citation corpus in ten places across three locales.
 * Those numbers are hand-written prose — no component, no dictionary, nothing
 * connecting them to the corpus — so they rot exactly the way the landing's
 * did. They had: through 2026-08 the docs advertised ~6.850 citations against a
 * live corpus of 15.098, a 2.2x understatement that survived because the corpus
 * more than doubled and no gate noticed. The numbers are correct again as of
 * 2026-09-04; this gate is what keeps them correct. It is the docs-side twin of
 * `scripts/check-landing-stats.ts`, which does the same job for
 * `public/landing.html`, and it is deliberately built the same way.
 *
 * WHAT IT CHECKS.
 *   1. SLOTS — every row in CHECKS below: the literal string still appears in
 *      its page, as many times as declared, with the number the data implies.
 *      Locale-aware: es/pt group thousands with a period, en with a comma, and
 *      the JSON response examples in `dev/public-api.md` print bare digits.
 *   2. SWEEP — any *other* citation-count-shaped claim anywhere under `docs/`
 *      must also match. This is what covers pages that do not exist yet: a new
 *      doc quoting a stale corpus size fails without anyone adding a row here.
 *   3. RETIRED — the specific stale figures the docs and landing used to carry
 *      (6.850, 6.855, 6.726) may not come back as citation claims.
 *
 * WHAT IT DOES NOT CHECK. Vintage labels ("a ago-2026"): the slots deliberately
 * stop before the date so that refreshing the corpus and its date does not trip
 * a confusing count failure. Prose claims with no number. Counts of things other
 * than citations and their distinct primary sources.
 *
 * SCOPE NOTE. This runs in the ROOT prebuild, not in `docs/package.json`'s
 * VitePress build — the docs Vercel project builds with Root Directory `docs`
 * and should not reach back across that boundary for `public/data/**`. Gating
 * here is sufficient: the required `Vercel – futuros` check runs the root build
 * on every PR, and docs only deploy on merge to `main`, which a red check blocks.
 *
 * WHEN IT FAILS. The message prints the literal the page carries and the literal
 * the data now supports, so the fix is a copy-paste into the page. As with the
 * landing, nothing here rewrites the docs: the page is the artifact of record.
 *
 *   bun run scripts/check-docs-citations.ts          # fail on drift
 *   bun run scripts/check-docs-citations.ts --warn   # report, exit 0
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DOCS = path.join(ROOT, "docs");
const CITATIONS = path.join(ROOT, "public", "data", "citations.json");

const WARN_ONLY = process.argv.includes("--warn");

/* ─── The numbers, derived ─────────────────────────────────────────────────
   Computed the same way `check-landing-stats.ts` computes them, so the two
   gates cannot disagree with each other about the size of the corpus. */

const citations = JSON.parse(await fs.readFile(CITATIONS, "utf8")) as {
  source?: string;
}[];

const COUNT = citations.length;
const SOURCES = new Set(citations.map((c) => c.source).filter(Boolean)).size;

/** es/pt group thousands with a period, en with a comma, JSON with neither. */
type Style = "es" | "en" | "pt" | "raw";
const SEP: Record<Style, string> = { es: ".", en: ",", pt: ".", raw: "" };
const fmt = (n: number, style: Style) =>
  SEP[style] ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, SEP[style]) : String(n);

/**
 * A hardcoded count in a docs page.
 *
 * `slot` is the markup AROUND the number as well as the number itself, which is
 * what makes it unique in a page that may quote several figures. `%C%` marks the
 * citation count, `%S%` the distinct-source count, and `%-%` a prose separator
 * (em dash, colon or comma, with its spacing) — `check-emdash-drift` owns which
 * punctuation the copy uses, this gate owns the number, so a house-voice sweep
 * that turns `— ` into `: ` must not read as a stale count. The expected string is built
 * FROM the derived value — the check is "does the page contain the string the
 * data implies", not "does it contain a number that happens to parse" — and the
 * same template with the digits blanked finds whatever IS in the slot, so a
 * failure names the stale figure instead of leaving the reader to grep for it.
 */
interface Check {
  id: string;
  /** Path relative to `docs/`. */
  file: string;
  /** What the number counts, for the failure message. */
  what: string;
  /** Template for the slot, with `%C%` / `%S%` where the figures go and `%-%`
   *  where any prose separator is acceptable. */
  slot: string;
  style: Style;
  /** How many times the slot must occur in the file. */
  times: number;
}

const CITES = "records in public/data/citations.json";
const SRCS = "distinct citation.source labels in public/data/citations.json";

const CHECKS: Check[] = [
  /* ── Spanish (canonical) ── */
  {
    id: "es/index",
    file: "index.md",
    what: CITES,
    slot: "`public/data/citations.json` (%C% registros",
    style: "es",
    times: 1,
  },
  {
    id: "es/index:sources",
    file: "index.md",
    what: SRCS,
    slot: "sobre %S% fuentes primarias distintas",
    style: "es",
    times: 1,
  },
  {
    id: "es/procedencia",
    file: "plataforma/procedencia.md",
    what: CITES,
    slot: "`public/data/citations.json`%-%**%C% registros**",
    style: "es",
    times: 1,
  },
  {
    id: "es/procedencia:sources",
    file: "plataforma/procedencia.md",
    what: SRCS,
    slot: "**%S% fuentes primarias distintas**",
    style: "es",
    times: 1,
  },
  {
    id: "es/pipeline-de-datos",
    file: "plataforma/pipeline-de-datos.md",
    what: CITES,
    slot: "el registro central de citas (%C% registros",
    style: "es",
    times: 1,
  },
  {
    id: "es/public-api",
    file: "dev/public-api.md",
    what: `${CITES}, as printed in the /api/v1/meta example`,
    slot: `"citations": %C%`,
    style: "raw",
    times: 1,
  },

  /* ── English ── */
  {
    id: "en/index",
    file: "en/index.md",
    what: CITES,
    slot: "`public/data/citations.json` (%C% records",
    style: "en",
    times: 1,
  },
  {
    id: "en/index:sources",
    file: "en/index.md",
    what: SRCS,
    slot: "across %S% distinct primary sources",
    style: "en",
    times: 1,
  },
  {
    id: "en/procedencia",
    file: "en/plataforma/procedencia.md",
    what: CITES,
    slot: "`public/data/citations.json`%-%**%C% records**",
    style: "en",
    times: 1,
  },
  {
    id: "en/public-api",
    file: "en/dev/public-api.md",
    what: `${CITES}, as printed in the /api/v1/meta example`,
    slot: `"citations": %C%`,
    style: "raw",
    times: 1,
  },

  /* ── Portuguese ── */
  {
    id: "pt/index",
    file: "pt/index.md",
    what: CITES,
    slot: "`public/data/citations.json` (%C% registros",
    style: "pt",
    times: 1,
  },
  {
    id: "pt/index:sources",
    file: "pt/index.md",
    what: SRCS,
    slot: "sobre %S% fontes primárias distintas",
    style: "pt",
    times: 1,
  },
  {
    id: "pt/procedencia",
    file: "pt/plataforma/procedencia.md",
    what: CITES,
    slot: "`public/data/citations.json`%-%**%C% registros**",
    style: "pt",
    times: 1,
  },
  {
    id: "pt/public-api",
    file: "pt/dev/public-api.md",
    what: `${CITES}, as printed in the /api/v1/meta example`,
    slot: `"citations": %C%`,
    style: "raw",
    times: 1,
  },
];

/* ─── The sweep ────────────────────────────────────────────────────────────
   Catches count-shaped claims the table does not know about — a page added
   later, or a second mention inside a page already listed. Each pattern is
   anchored on something that makes the number unambiguously a citation count
   (the registry filename, the `citations` JSON field, a bold "N registros"),
   because an unanchored "any 5-digit number" sweep over prose is a false-
   positive machine. `expect` says which derived value the capture must equal. */

const GROUPED = String.raw`\d{1,3}(?:[.,]\d{3})+|\d{4,}`;

const SWEEPS: { id: string; re: RegExp; expect: () => number; what: string }[] = [
  {
    id: "registry-adjacent count",
    re: new RegExp(
      String.raw`citations\.json\`?[^\n]{0,140}?\b(${GROUPED})\b\s*(?:registros|records|citações|citas|citations)`,
      "gi",
    ),
    expect: () => COUNT,
    what: CITES,
  },
  {
    id: "bold count",
    re: new RegExp(
      String.raw`\*\*(${GROUPED})\s*(?:registros|records|citações|citas|citations)\*\*`,
      "gi",
    ),
    expect: () => COUNT,
    what: CITES,
  },
  {
    id: "meta JSON field",
    re: /"citations"\s*:\s*(\d+)/g,
    expect: () => COUNT,
    what: `${CITES}, as printed in an /api/v1/meta example`,
  },
  {
    id: "primary-source count",
    re: /\b(\d{2,5})\s*(?:fuentes primarias|fontes primárias|distinct primary sources)/gi,
    expect: () => SOURCES,
    what: SRCS,
  },
];

/* ─── The retired figures ──────────────────────────────────────────────────
   The corpus sizes the docs and landing used to advertise. Word-bounded on
   purpose: `\b` means the León ADM1 population 426850 (and any other number
   that merely ENDS in these digits) is not a match. Guarded only when a
   citation noun follows, so quoting one of these as some other quantity stays
   legal — it is the *claim* that is retired, not the integer.

   HISTORY IS EXEMPT. `plataforma/pipeline-de-datos.md` legitimately narrates
   the 2026-08-13 audit that "found the landing advertising 6,726 citations
   against a corpus of 6,855" — in all three locales. That sentence is true,
   dated, and is the reason `check-landing-stats` exists; rewriting it to say
   15.098 would falsify the record. So a retired figure is allowed when its line
   frames it as history: an audit word (audit / auditoría / auditoria) AND a
   year. Anything else is read as a live claim and fails. If you are adding a
   historical citation figure, say which audit and when, and this gate will let
   it through — that framing is what makes it honest rather than stale.

   The exemption is deliberately NOT applied to the SWEEPS above: those are
   anchored on live-claim shapes (the registry filename, a bold count, the meta
   JSON field), which historical prose does not take. Strict there, forgiving
   here. */

const RETIRED = ["6.850", "6,850", "6850", "6.855", "6,855", "6.726", "6,726"];
const RETIRED_RE = new RegExp(
  String.raw`\b(${RETIRED.map((r) => r.replace(".", String.raw`\.`)).join("|")})\b` +
    String.raw`\s*(?:registros|records|citações|citas|citations|fuentes|fontes|sources)`,
  "gi",
);
/** An audit word and a year on the same line = the figure is being narrated. */
const HISTORICAL = (line: string) => /audit/i.test(line) && /\b20\d{2}\b/.test(line);

/* ─── Run ──────────────────────────────────────────────────────────────────── */

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** What `%-%` accepts: the separators the docs voice has actually used. */
const SEP_RE = String.raw`\s*(?:\u2014|\u2013|:|,)\s*`;

/** The slot as a regex: figures pinned to the data, separator left free. */
const slotRe = (slot: string, style: Style, digits?: string) =>
  new RegExp(
    escapeRe(slot)
      .replace(/%C%|%S%/g, (t) =>
        digits ?? escapeRe(fmt(t === "%C%" ? COUNT : SOURCES, style)),
      )
      .replace(/%-%/g, SEP_RE),
    "g",
  );

/** The slot as prose, for the failure message. */
const fill = (slot: string, style: Style) =>
  slot
    .replace(/%C%/g, fmt(COUNT, style))
    .replace(/%S%/g, fmt(SOURCES, style))
    .replace(/%-%/g, ": ");

const problems: string[] = [];

/** Every markdown page under docs/, minus VitePress internals and deps. */
const walk = async (dir: string): Promise<string[]> => {
  const out: string[] = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".vitepress" || e.name === "public")
      continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(full)));
    else if (e.name.endsWith(".md")) out.push(full);
  }
  return out;
};

const pages = await walk(DOCS);
const text = new Map<string, string>();
for (const p of pages) text.set(p, await fs.readFile(p, "utf8"));

/* 1 — the declared slots. */
for (const c of CHECKS) {
  const full = path.join(DOCS, c.file);
  const body = text.get(full);
  if (body === undefined) {
    problems.push(`${c.id}: docs/${c.file} does not exist — the check is stale, fix or remove its row`);
    continue;
  }

  const expected = fill(c.slot, c.style);
  const hits = [...body.matchAll(slotRe(c.slot, c.style))].length;
  if (hits === c.times) continue;

  // Same slot with the digits blanked: what IS on the page, so the fix is a
  // copy-paste rather than a hunt.
  const found = [...body.matchAll(slotRe(c.slot, c.style, "([\\d.,]+)"))].map((m) =>
    m.slice(1).join(" · "),
  );
  problems.push(
    `${c.id}: docs/${c.file} must say "${expected}" (${c.what}${
      c.slot.includes("%-%") ? "; the — / : / , separator is free, the figure is not" : ""
    }) in ${c.times} place(s), found ${hits}` +
      (found.length
        ? ` — that slot currently says ${found.map((f) => `"${f}"`).join(", ")}`
        : " — slot not found at all"),
  );
}

/* 2 — the sweep, over every page. */
for (const [full, body] of text) {
  const rel = path.relative(DOCS, full);
  for (const s of SWEEPS) {
    for (const m of body.matchAll(s.re)) {
      const raw = m[1]!;
      const n = Number(raw.replace(/[.,]/g, ""));
      const want = s.expect();
      if (n === want) continue;
      const line = body.slice(0, m.index).split("\n").length;
      problems.push(
        `sweep/${s.id}: docs/${rel}:${line} claims ${raw} where the data says ` +
          `${fmt(want, rel.startsWith("en/") ? "en" : "es")} (${want} — ${s.what}) — "${m[0].trim()}"`,
      );
    }
  }

  /* 3 — retired figures, unless the line frames them as history. */
  const lines = body.split("\n");
  for (const m of body.matchAll(RETIRED_RE)) {
    const line = body.slice(0, m.index).split("\n").length;
    if (HISTORICAL(lines[line - 1] ?? "")) continue;
    problems.push(
      `retired: docs/${rel}:${line} brings back a retired corpus figure — "${m[0].trim()}". ` +
        `The corpus is ${fmt(COUNT, "es")} records over ${SOURCES} sources; ${RETIRED.slice(0, 3).join(" / ")} ` +
        `is the pre-2026-09 claim the docs were corrected away from.`,
    );
  }
}

if (problems.length) {
  const label = WARN_ONLY ? "⚠ check-docs-citations" : "✗ check-docs-citations";
  for (const p of problems) console.error(`${label}: ${p}`);
  console.error(
    `${label}: ${problems.length} problem(s) in docs/ — edit the page, it is the artifact of record ` +
      `(citations.json currently holds ${COUNT} records over ${SOURCES} sources)`,
  );
  if (!WARN_ONLY) process.exit(1);
} else {
  console.log(
    `✓ check-docs-citations: ${CHECKS.length} hardcoded counts across ${pages.length} pages ` +
      `match the data (citations=${COUNT}, sources=${SOURCES})`,
  );
}
