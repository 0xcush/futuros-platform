#!/usr/bin/env bun
/**
 * check-traced.ts — citations gate.
 *
 * Enforces Q8 ("every number traces to a primary source within 2 clicks") at
 * pre-build time. Greps the surfaces that render claim numbers — block
 * components, the country-overview header, and the whole Colombia suite
 * (src/components/colombia/** + src/routes/colombia.*.tsx) — for raw numeric
 * formatters and fails the build if any are not wrapped in a <Traced/> element.
 *
 * Two pattern sets, one mechanism:
 *   • blocks lane: `fmtNumber(...)` / `formatVal(...)` — the two formatters all
 *     claim numbers flow through there.
 *   • colombia lane: `X.format(...)` (Intl.NumberFormat instances),
 *     `.toLocaleString(...)`, and `fmtXxx(...)`/`formatXxx(...)` helper calls —
 *     the three shapes all claim numbers flow through in that tree. Date
 *     formatting (any line mentioning `Date`) and formatter *definitions*
 *     (`return|const … new Intl.NumberFormat`) are plumbing, not renders, and
 *     are skipped: the render call sites are what get checked.
 *
 * Allow-listed patterns (must be on the same line as the offending call):
 *   • `display={fmtNumber(...)}`     — already inside <Traced display={…} />
 *   • `// @traced-axis`              — derived value (axis tick, delta, rate, share)
 *                                      computed from figures cited adjacently on the
 *                                      same surface — the operands wear the chips
 *   • `// @traced-sim`              — synthetic output that is never a sourced claim:
 *                                      simulator results, or demo-lane fixture figures
 *                                      rendered behind the DATOS DE DEMOSTRACIÓN banner
 *   • `// @traced-meta`              — meta self-score (validator confidence, not data)
 *
 * Usage:
 *   bun run scripts/check-traced.ts
 * Exits 0 on pass, 1 on fail.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;

interface Target {
  path: string;
  /** Basename filter — only scan files whose name matches (route dirs hold non-colombia files too). */
  filter?: RegExp;
  /** Which pattern set applies to this target. */
  patterns: "blocks" | "colombia";
  /**
   * Scan only .tsx (colombia lane): JSX is the only render surface there; .ts
   * modules are formatter plumbing whose .tsx call sites are what get flagged.
   */
  tsxOnly?: boolean;
}

const TARGETS: Target[] = [
  { path: "src/components/blocks", patterns: "blocks" },
  { path: "src/components/CountryOverviewSection.tsx", patterns: "blocks" },
  { path: "src/components/colombia", patterns: "colombia", tsxOnly: true },
  { path: "src/routes", filter: /^colombia\./, patterns: "colombia", tsxOnly: true },
];

// Patterns that, when found in a line, indicate a numeric claim being
// rendered. Each is a regex applied per line.
const PATTERN_SETS: Record<"blocks" | "colombia", Array<{ name: string; re: RegExp }>> = {
  blocks: [
    // All claim numbers in the blocks lane flow through one of these formatters.
    // Wrapping the formatter call in <Traced display={fmtNumber(...)} /> waives the
    // violation (see ALLOW_MARKERS — `display=` on the same line).
    { name: "fmtNumber-call", re: /\bfmtNumber\s*\(/ },
    { name: "formatVal-call", re: /\bformatVal\s*\(/ },
  ],
  colombia: [
    // All claim numbers in the Colombia tree flow through one of these shapes.
    { name: "intl-format-call", re: /\.format\s*\(/ },
    { name: "toLocaleString-call", re: /\.toLocaleString\s*\(/ },
    { name: "fmt-helper-call", re: /\b(?:fmt|format)[A-Z]\w*\s*\(/ },
  ],
};

const ALLOW_MARKERS = [
  "@traced-axis",
  "@traced-sim",
  "@traced-meta",
  // The expression builds the display string handed to <Traced display={…}/>
  // adjacently (the citation attaches at that render) — not an untraced render.
  "@traced-display",
  "display=", // already inside <Traced ... display={...} />
];

interface Violation {
  file: string;
  line: number;
  text: string;
  pattern: string;
}

function listFiles(target: string, filter?: RegExp, tsxOnly?: boolean): string[] {
  const abs = join(ROOT, target);
  let s;
  try {
    s = statSync(abs);
  } catch {
    return [];
  }
  if (s.isFile()) return [abs];
  if (!s.isDirectory()) return [];
  const out: string[] = [];
  for (const entry of readdirSync(abs)) {
    const p = join(abs, entry);
    const st = statSync(p);
    if (st.isDirectory()) {
      // Tests render nothing on a user surface.
      if (entry === "__tests__") continue;
      if (!filter) out.push(...listFiles(relative(ROOT, p), undefined, tsxOnly));
    } else if (
      (entry.endsWith(".tsx") || (!tsxOnly && entry.endsWith(".ts"))) &&
      !/\.test\.tsx?$/.test(entry) &&
      (!filter || filter.test(entry))
    ) {
      out.push(p);
    }
  }
  return out;
}

function scanFile(path: string, patterns: "blocks" | "colombia"): Violation[] {
  const src = readFileSync(path, "utf8");
  const lines = src.split(/\r?\n/);
  const violations: Violation[] = [];

  // Track multi-line context: if a `<Traced` element opens on a previous line
  // and the closing `>` hasn't been seen yet, we're inside its props block.
  let insideTracedProps = false;

  // Colombia lane: track the body of a lowercase-const / return arrow-function
  // formatter definition whose `=>` ends the line — the body lines are plumbing
  // (`const num = (n) =>\n  n.toLocaleString(...)`), not renders. State clears at
  // the end of the statement (`;`) or as soon as JSX appears.
  let insideFmtDefBody = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (patterns === "colombia") {
      if (insideFmtDefBody) {
        if (line.includes("<")) {
          insideFmtDefBody = false; // JSX — a render, stop suppressing
        } else {
          const ends = /;\s*$/.test(line);
          if (ends) insideFmtDefBody = false;
          continue;
        }
      } else if (
        /^\s*(?:const\s+[a-z]\w*\s*=|return)\s*(?:\([^<>]*\)|[\w$]+)\s*(?::\s*[^=<>]+)?=>\s*$/.test(
          line,
        )
      ) {
        insideFmtDefBody = true;
        continue;
      }
    }

    if (insideTracedProps) {
      // any `>` on this line closes the props block (very simple heuristic)
      if (/>/.test(line)) insideTracedProps = false;
    } else {
      // detect `<Traced` opening that doesn't close on the same line
      if (/<Traced\b/.test(line) && !/>/.test(line.split("<Traced").pop() ?? "")) {
        insideTracedProps = true;
      }
    }

    if (insideTracedProps) continue;

    for (const { name, re } of PATTERN_SETS[patterns]) {
      if (!re.test(line)) continue;
      // Allow markers on the same line waive the violation.
      if (ALLOW_MARKERS.some((m) => line.includes(m))) continue;
      // Skip non-source contexts: import lines, comment-only lines, type annotations.
      if (/^\s*\/\//.test(line)) continue;
      if (/^\s*\*/.test(line)) continue;
      if (/^\s*import\b/.test(line)) continue;
      // `function formatVal(...)` is the definition itself — allow.
      if (/^\s*function\s+formatVal\b/.test(line)) continue;
      // d3-attached `.text((d) => fmtNumber(...))` is SVG content tied to its row's
      // citation_id (HeatmapBlock). Allow with explicit comment requirement.
      if (/\.text\(/.test(line) && /fmtNumber/.test(line)) continue;
      if (patterns === "colombia") {
        // Date/time formatting is a timestamp, not a numeric claim. Every date
        // render in the tree mentions `Date` on the line (new Date(...),
        // Intl.DateTimeFormat) or calls a fmt/format helper named after time.
        if (/Date/.test(line)) continue;
        if (/\b(?:fmt|format)\w*(?:Day|Date|Time|Hours)/.test(line)) continue;
        // Formatter *definitions* are plumbing, not renders: the checked surface
        // is the call site. Covers `return new Intl.NumberFormat(...).format(n)`
        // bodies, `const fmt = new Intl.NumberFormat(...)` memoizations, and
        // `function formatCop(...)` / `const fmtCount = (n) => ...` signatures.
        if (/^\s*(?:return\b|(?:export\s+)?const\s+\w+\s*=).*new\s+Intl\.NumberFormat/.test(line)) continue;
        if (/^\s*(?:export\s+)?(?:function\s+|const\s+)(?:fmt|format)\w*\s*[=(]/.test(line)) continue;
        // A plain-expression `return …` with no JSX on the line is a helper body
        // (e.g. `return (n) => fmt.format(n);`), never a rendered claim.
        if (/^\s*return\b[^<]*$/.test(line)) continue;
        // A line that IS an anonymous arrow formatter (`(n) => n.toLocaleString(…)`,
        // typically inside useCallback/useMemo) is a formatter definition, not a
        // render — its call sites are on the checked surfaces.
        if (/^\s*\([^)]*\)(?::\s*[^=]+)?\s*=>/.test(line)) continue;
        // Closing line of a multi-line `return new Intl.NumberFormat(lang, {…}).format(n)`
        // definition body: `}).format(n);` at statement level.
        if (/^\s*\}\)\.format\([^)]*\);?\s*$/.test(line)) continue;
      }

      violations.push({
        file: relative(ROOT, path),
        line: i + 1,
        text: line.trim(),
        pattern: name,
      });
    }
  }

  return violations;
}

function main(): number {
  const files = TARGETS.flatMap((t) =>
    listFiles(t.path, t.filter, t.tsxOnly).map((f) => ({ file: f, patterns: t.patterns })),
  );
  if (files.length === 0) {
    console.error("check-traced: no target files matched");
    return 1;
  }

  let totalViolations = 0;
  const byFile = new Map<string, Violation[]>();
  for (const { file: f, patterns } of files) {
    const vs = scanFile(f, patterns);
    if (vs.length === 0) continue;
    totalViolations += vs.length;
    byFile.set(relative(ROOT, f), vs);
  }

  if (totalViolations === 0) {
    console.log(
      `✓ check-traced: ${files.length} file(s) scanned, 0 untraced numeric claims.`,
    );
    return 0;
  }

  console.error(`✗ check-traced: ${totalViolations} untraced numeric claim(s) found:\n`);
  for (const [file, vs] of byFile) {
    console.error(`  ${file}`);
    for (const v of vs) {
      console.error(`    L${v.line}  [${v.pattern}]  ${v.text}`);
    }
    console.error("");
  }
  console.error(
    "Wrap the value in <Traced cite=\"…\" display={…} /> or, if it is " +
      "an axis tick / simulator output / meta self-score, add an allow " +
      "marker on the same line (// @traced-axis | @traced-sim | @traced-meta).",
  );
  return 1;
}

const code = main();
process.exit(code);
