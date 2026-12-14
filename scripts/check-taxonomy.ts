/**
 * check-taxonomy — fail if UI copy still uses the retired nouns for the ten
 * sectoral measures, or still points nav at /governance.
 *
 * Banned in user-facing copy (src/i18n + src components/routes, not comments):
 *   diez parámetros · ten dimensions · dez dimens · href="/governance"
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "..");

const BANNED: { re: RegExp; label: string }[] = [
  { re: /diez parámetros/i, label: "diez parámetros" },
  { re: /ten dimensions/i, label: "ten dimensions" },
  { re: /dez dimens/i, label: "dez dimens" },
  { re: /href=["']\/governance(?:\/|"|')/, label: 'href="/governance"' },
  { re: /\bto=["']\/governance(?:\/|"|')/, label: 'to="/governance"' },
];

const SKIP_DIR = new Set(["node_modules", "dist", ".git", "public"]);
const SKIP_FILE = new Set(["check-taxonomy.ts"]);

function walk(dir: string, acc: string[]): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIR.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, acc);
    else if (/\.(tsx?|json|mjs)$/.test(name) && !SKIP_FILE.has(name)) acc.push(full);
  }
  return acc;
}

const roots = [join(ROOT, "src"), join(ROOT, "server")];
const files = roots.flatMap((d) => walk(d, []));

let failures = 0;
for (const file of files) {
  const rel = relative(ROOT, file);
  // Route tree + data fetches may still mention /governance as the alias path.
  const aliasOk =
    rel.includes("routes/__tree.tsx") ||
    rel.includes("routes/_stream-") ||
    rel.includes("lib/document-title") ||
    rel.includes("lib/queries.ts") ||
    rel.includes("source-registry.ts");
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    const trimmed = line.trimStart();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
    for (const { re, label } of BANNED) {
      if (!re.test(line)) continue;
      if ((label === 'href="/governance"' || label === 'to="/governance"') && aliasOk) continue;
      if (label === 'href="/governance"' && /\/data\/governance/.test(line)) continue;
      console.error(`✗ ${rel}:${i + 1} still has ${label}`);
      failures++;
    }
  });
}

if (failures) {
  console.error(`taxonomy check failed: ${failures} hit(s)`);
  process.exit(1);
}
console.log(`✓ taxonomy: no retired nouns /governance nav hrefs in ${files.length} files`);
