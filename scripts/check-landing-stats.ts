/**
 * Prebuild gate: every number printed on the marketing landing must still be
 * the number the data says.
 *
 * WHY THIS EXISTS. `public/landing.html` is a hand-edited Astro build artifact
 * — the highest-traffic page on the site and the only one with no component, no
 * dictionary and no test behind it. Its statistics were therefore free to rot,
 * and they did: the audit of 2026-08-13 found it advertising 6.726 citations
 * against a corpus of 6.855, and "300+ pilotos" against an index of 337. Nobody
 * had lied; the corpus had simply grown three times since the copy was written
 * and nothing connected the two. This gate is that connection.
 *
 * WHAT IT CHECKS.
 *   1. Every row in STATS below: the literal string still appears on the
 *      landing, exactly as many times as declared, and the number in it equals
 *      the number derived from `public/data/**` right now.
 *   2. The retired taxonomy nouns (dimensión / dimension / dimensão) do not come
 *      back. The ten sectoral units are EJES / AXES / EIXOS — see
 *      `state/TAXONOMY_GLOSSARY.md` §1, which is canonical for the copy.
 *
 * WHAT IT DOES NOT CHECK. Prose claims with no number, and the four strategic
 * pillars (`state/FOUR_PILLARS.md`), which are a different concept from the ten
 * ejes and legitimately keep the word "pilar" — glossary exclusion #1.
 *
 * WHEN IT FAILS. The message prints the literal on the page and the literal the
 * data now supports, so the fix is a copy-paste into `public/landing.html`. That
 * is deliberate: the landing is the artifact of record, and a script that
 * rewrote it would put the site's front page under a bake step nobody reviews.
 *
 *   bun run scripts/check-landing-stats.ts          # fail on drift
 *   bun run scripts/check-landing-stats.ts --warn   # report, exit 0
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, "public", "data");
const LANDING = path.join(ROOT, "public", "landing.html");

const WARN_ONLY = process.argv.includes("--warn");

const readJson = async <T>(...p: string[]): Promise<T> =>
  JSON.parse(await fs.readFile(path.join(...p), "utf8")) as T;

/* ─── The numbers, derived ─────────────────────────────────────────────────
   Each of these is computed the same way the corresponding surface computes
   it, so the gate cannot drift from the product either. */

const citations = await readJson<{ source?: string }[]>(DATA, "citations.json");
const parameters = await readJson<unknown[]>(DATA, "parameters.json");
const geographies = await readJson<{ level: string }[]>(DATA, "geographies.json");
const personas = await readJson<{ count: number }>(DATA, "personas", "_index.json");

// Distinct primary sources = distinct `source` labels across the citation
// corpus, which is what "fuentes primarias" names on the page.
const sources = new Set(citations.map((c) => c.source).filter(Boolean)).size;

// Regulatory instruments, summed over the per-pillar × per-country files the
// /governance/regulacion observatory reads.
const regFiles = (await fs.readdir(path.join(DATA, "regulation"))).filter((f) =>
  f.includes("__"),
);
let instruments = 0;
for (const f of regFiles) {
  const env = await readJson<{ instruments?: unknown[] }>(DATA, "regulation", f);
  instruments += env.instruments?.length ?? 0;
}

/** es/pt group thousands with a period, en with a comma. */
const group = (n: number, sep: "." | ",") =>
  String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep);

/**
 * A statistic on the page.
 *
 * `slot` is the markup AROUND the number as well as the number itself — for the
 * KPI row that means the figure together with its own Spanish label, which is
 * what makes each slot unique on a page carrying six of them. Two things follow:
 * the expected string is built FROM the derived value (so the check is "does the
 * page contain the string the data implies", not "does it contain a number that
 * happens to parse"), and the same template with the digits blanked out finds
 * whatever IS in that slot, so a failure can name the stale figure instead of
 * leaving the reader to grep for it.
 *
 * `%N%` marks each place a number appears. The KPI row prints a bare figure for
 * round values and a localized triple (es/en/pt) for grouped ones, so a template
 * carries either one `%N%` or three.
 */
interface Stat {
  id: string;
  /** What the number counts, for the failure message. */
  what: string;
  value: number;
  /** Markup template for the slot, with `%N%` where each figure goes. */
  slot: string;
  /** The figures, in template order, for a given value. */
  figures: (v: number) => string[];
  /** How many times the slot must occur. */
  times: number;
}

const A = ` data-astro-cid-j7pv25f6`;
const tri = (es: string, en: string, pt: string) =>
  `<span class="es"${A}>${es}</span><span class="en"${A}>${en}</span><span class="pt"${A}>${pt}</span>`;
/** A KPI whose figure needs no thousands separator: one bare number + its label. */
const kpiPlain = (es: string, en: string, pt: string) =>
  `<span class="kpi__num"${A}>%N%</span><div class="kpi__lbl"${A}>${tri(es, en, pt)}</div>`;
/** A KPI whose figure is grouped, and therefore localized: es · en · pt. */
const kpiGrouped = (es: string, en: string, pt: string) =>
  `<span class="kpi__num"${A}>${tri("%N%", "%N%", "%N%")}</span><div class="kpi__lbl"${A}>${tri(es, en, pt)}</div>`;
/** es/pt group with a period, en with a comma — the order the triple is written in. */
const grouped = (v: number) => [group(v, "."), group(v, ","), group(v, ".")];
const plain = (v: number) => [String(v)];

const STATS: Stat[] = [
  {
    id: "sources",
    what: "distinct citation.source labels in public/data/citations.json",
    value: sources,
    slot: kpiPlain("fuentes primarias", "primary sources", "fontes primárias"),
    figures: plain,
    times: 1,
  },
  {
    id: "countries",
    what: 'geographies.json entries at level "country"',
    value: geographies.filter((g) => g.level === "country").length,
    slot: kpiPlain("países", "countries", "países"),
    figures: plain,
    times: 1,
  },
  {
    id: "axes",
    what: "rows in public/data/parameters.json (the ten ejes)",
    value: parameters.length,
    slot: kpiPlain("ejes", "axes", "eixos"),
    figures: plain,
    times: 1,
  },
  {
    id: "citations",
    what: "records in public/data/citations.json",
    value: citations.length,
    slot: kpiGrouped("citas verificables", "verifiable citations", "citações verificáveis"),
    figures: grouped,
    times: 1,
  },
  {
    id: "personas",
    what: "profiles in public/data/personas/_index.json",
    value: personas.count,
    slot: kpiGrouped(
      "perfiles de decisores",
      "decision-maker profiles",
      "perfis de decisores",
    ),
    figures: grouped,
    times: 1,
  },
  {
    id: "instruments",
    what: `regulatory instruments across ${regFiles.length} public/data/regulation/*__*.json files`,
    value: instruments,
    slot: kpiGrouped(
      "instrumentos regulatorios",
      "regulatory instruments",
      "instrumentos regulatórios",
    ),
    figures: grouped,
    times: 1,
  },
];

/* ─── The retired nouns ────────────────────────────────────────────────────
   Guarded as whole words so "dimensión" inside a quoted source title would be
   caught deliberately rather than by accident — there is none today, and if one
   arrives it is a decision, not a typo. */
const RETIRED: { word: RegExp; instead: string }[] = [
  { word: /\bdimensiones?\b/i, instead: "eje / ejes" },
  { word: /\bdimensions?\b/i, instead: "axis / axes" },
  { word: /\bdimensões|\bdimensão\b/i, instead: "eixo / eixos" },
];

/* ─── Run ──────────────────────────────────────────────────────────────────── */

const html = await fs.readFile(LANDING, "utf8");
const problems: string[] = [];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

for (const s of STATS) {
  const figures = s.figures(s.value);
  let i = 0;
  const expected = s.slot.replace(/%N%/g, () => figures[i++]!);
  const hits = html.split(expected).length - 1;
  if (hits === s.times) continue;

  // Same slot with the digits blanked out: what IS on the page, so the fix is a
  // copy-paste rather than a hunt through 70KB of one minified line.
  const probe = new RegExp(escapeRe(s.slot).replace(/%N%/g, "([\\d.,]+)"), "g");
  const found = [...html.matchAll(probe)].map((m) => m.slice(1).join(" · "));
  problems.push(
    `${s.id}: the landing must say ${figures.join(" · ")} (${s.value} — ${s.what}) ` +
      `in ${s.times} place(s), found ${hits}` +
      (found.length ? ` — that slot currently says ${found.join(", ")}` : " — slot not found at all"),
  );
}

// Strip <script> and <style> before the taxonomy sweep: the inline PostHog
// bundle and the CSS carry neither copy nor the words we are guarding, and a
// minified script is exactly where a false positive would come from.
const copy = html
  .replace(/<script[\s\S]*?<\/script>/g, "")
  .replace(/<style[\s\S]*?<\/style>/g, "");
for (const r of RETIRED) {
  const m = copy.match(r.word);
  if (m)
    problems.push(
      `taxonomy: "${m[0]}" is retired copy for the ten sectoral units — use ${r.instead} ` +
        `(state/TAXONOMY_GLOSSARY.md §1)`,
    );
}

if (/Odisea Labs/i.test(copy)) {
  problems.push('brand: "Odisea Labs" must not appear on the landing — remove it from copy and footer');
}
if (/odisea\.xyz/i.test(copy)) {
  problems.push('contact: odisea.xyz must not appear on the landing — use hola@futuros.xyz');
}

if (problems.length) {
  const label = WARN_ONLY ? "⚠ check-landing-stats" : "✗ check-landing-stats";
  for (const p of problems) console.error(`${label}: ${p}`);
  console.error(
    `${label}: ${problems.length} problem(s) in public/landing.html — edit the page, it is the artifact of record`,
  );
  if (!WARN_ONLY) process.exit(1);
} else {
  console.log(
    `✓ check-landing-stats: ${STATS.length} statistics match the data (${STATS.map((s) => `${s.id}=${s.value}`).join(", ")})`,
  );
}
