#!/usr/bin/env node
/**
 * check-i18n — deterministic translation gate.
 *
 * The I18nProvider resolves a key as `dict[k] ?? dicts.es[k] ?? k`. Two consequences
 * drive every check below:
 *
 *   1. A key missing from en/pt silently renders SPANISH. Nothing throws, nothing warns,
 *      and the page looks fine to a Spanish-speaking reviewer. Only a gate catches it.
 *   2. A key missing from *every* locale renders the RAW KEY — the user literally reads
 *      "common.share" on the button. Because t() returns a truthy string in that case,
 *      the defensive `t("x") || "Fallback"` idiom never fires; the `||` is dead code.
 *
 * Usage:
 *   node scripts/check-i18n.mjs           # gate: exits 1 on any error
 *   node scripts/check-i18n.mjs --report  # full listing incl. warnings, still gates
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const I18N = path.join(ROOT, "src", "i18n");
const SRC = path.join(ROOT, "src");
const LANGS = ["es", "en", "pt"];
const SOURCE = "es";
const ALLOWLIST_PATH = path.join(I18N, "identical-allowlist.json");

const REPORT = process.argv.includes("--report");

const errors = [];
const warnings = [];
const err = (kind, msg) => errors.push({ kind, msg });
const warn = (kind, msg) => warnings.push({ kind, msg });

/* ---------------------------------------------------------------- load ---- */

function namespaceFiles(lang) {
  const dir = path.join(I18N, lang);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json") && f !== path.basename(ALLOWLIST_PATH));
}

const files = {};
for (const lang of LANGS) files[lang] = new Set(namespaceFiles(lang));
const allFiles = [...new Set(LANGS.flatMap((l) => [...files[l]]))].sort();

// I18nProvider globs ./{es,en,pt}/*.json and assigns in sorted path order, so when two
// namespaces define the same key the alphabetically LAST file wins. Mirror that exactly —
// a checker that used readdir order would name the wrong winner.
const dicts = {};
for (const lang of LANGS) {
  dicts[lang] = {};
  for (const f of [...files[lang]].sort()) {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(path.join(I18N, lang, f), "utf8"));
    } catch (e) {
      err("parse", `${lang}/${f} is not valid JSON: ${e.message}`);
      continue;
    }
    for (const [k, v] of Object.entries(parsed)) {
      const prev = dicts[lang][k];
      if (prev && prev.file !== f) {
        // Identical duplicates are harmless; divergent ones mean one namespace's copy is
        // silently unreachable and whoever edits the losing file sees no effect.
        if (prev.value === v) {
          warn("duplicate-key", `${lang}: "${k}" defined identically in ${prev.file} and ${f} — redundant`);
        } else {
          err(
            "duplicate-key-divergent",
            `${lang}: "${k}" defined differently in ${prev.file} (${JSON.stringify(prev.value)}) and ${f} ` +
              `(${JSON.stringify(v)}) — ${f} wins alphabetically, so the ${prev.file} copy never renders`,
          );
        }
      }
      dicts[lang][k] = { value: v, file: f };
    }
  }
}

/* ------------------------------------------------------- 1. file parity ---- */

for (const lang of LANGS) {
  for (const f of allFiles) {
    if (!files[lang].has(f)) err("missing-namespace", `${lang}/ is missing namespace file ${f}`);
  }
}

/* -------------------------------------------------------- 2. key parity ---- */

const sourceKeys = Object.keys(dicts[SOURCE]);

for (const lang of LANGS.filter((l) => l !== SOURCE)) {
  for (const k of sourceKeys) {
    if (!(k in dicts[lang])) {
      err("missing-key", `${lang}: "${k}" absent (defined in ${SOURCE}/${dicts[SOURCE][k].file}) — renders Spanish`);
    }
  }
  for (const k of Object.keys(dicts[lang])) {
    if (!(k in dicts[SOURCE])) {
      err("orphan-key", `${lang}: "${k}" has no ${SOURCE} counterpart (${lang}/${dicts[lang][k].file})`);
    }
  }
}

/* ------------------------------------------------- 3. value sanity ---- */

for (const lang of LANGS) {
  for (const [k, { value, file }] of Object.entries(dicts[lang])) {
    if (typeof value !== "string") {
      err("non-string", `${lang}/${file}: "${k}" is ${typeof value}, not a string — strip() drops it, so it renders the raw key`);
    } else if (value.trim() === "") {
      err("empty-value", `${lang}/${file}: "${k}" is empty — strip() drops it, so it falls back to ${SOURCE}`);
    }
  }
}

/* ------------------------------------------ 4. placeholder parity ---- */

const placeholders = (s) =>
  typeof s === "string" ? [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort() : [];

// interpolate() is a no-op when t() is called without a params object, so a key that is
// never interpolated renders its braces verbatim in every language by design (these are
// usually documented URL/path templates). Divergent token *names* there are cosmetic, not
// broken output — only gate on keys that are actually interpolated somewhere.
const interpolatedKeys = new Set();
for (const file of walk(SRC)) {
  if (path.relative(ROOT, file).includes("i18n/I18nProvider")) continue;
  fs.readFileSync(file, "utf8").replace(/\bt\(\s*(['"`])([^'"`\n]*?)\1\s*,/g, (_, __, key) => {
    if (!key.includes("${")) interpolatedKeys.add(key);
    return "";
  });
}

for (const k of sourceKeys) {
  const want = placeholders(dicts[SOURCE][k].value);
  for (const lang of LANGS.filter((l) => l !== SOURCE)) {
    if (!(k in dicts[lang])) continue;
    const got = placeholders(dicts[lang][k].value);
    if (want.join(",") === got.join(",")) continue;
    const msg =
      `${lang}/${dicts[lang][k].file}: "${k}" has {${got.join("},{")}} but ${SOURCE} has {${want.join("},{")}}`;
    if (interpolatedKeys.has(k)) {
      err("placeholder-mismatch", `${msg} — unmatched tokens render literally as "{name}" to the user`);
    } else {
      warn("placeholder-drift", `${msg} — never interpolated, so cosmetic; keep token names aligned anyway`);
    }
  }
}

/* ---------------------------- 5. t() call sites resolve to a real key ---- */

function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, acc);
    else if (/\.tsx?$/.test(entry.name)) acc.push(p);
  }
  return acc;
}

const known = new Set(sourceKeys);
const dynamicSites = [];
const staticSites = new Map();

// I18nProvider *defines* t() and documents the idiom in prose — it is never a call site.
const isProvider = (rel) => rel.includes("i18n/I18nProvider");

for (const file of walk(SRC)) {
  const rel = path.relative(ROOT, file);
  if (isProvider(rel)) continue;
  fs.readFileSync(file, "utf8")
    .split("\n")
    .forEach((line, i) => {
      const at = `${rel}:${i + 1}`;
      // t("literal") / t('literal') / t(`literal`) with no interpolation
      for (const m of line.matchAll(/\bt\(\s*(['"`])([^'"`\n]*?)\1/g)) {
        const key = m[2];
        if (key.includes("${")) continue;
        if (!staticSites.has(key)) staticSites.set(key, at);
      }
      // t(`prefix.${expr}`) or t(variable) — cannot be checked statically
      if (/\bt\(\s*`[^`]*\$\{/.test(line) || /\bt\(\s*[A-Za-z_$][\w.[\]]*\s*[,)]/.test(line)) {
        dynamicSites.push(at);
      }
    });
}

for (const [key, at] of staticSites) {
  if (!known.has(key)) {
    err(
      "unresolvable-key",
      `${at}: t("${key}") matches no entry in any locale — the user reads the literal text "${key}"`,
    );
  }
}

/* ------------------------ 6. the dead `t(...) || "fallback"` idiom ---- */

for (const file of walk(SRC)) {
  const rel = path.relative(ROOT, file);
  if (isProvider(rel)) continue;
  fs.readFileSync(file, "utf8")
    .split("\n")
    .forEach((line, i) => {
      if (/\bt\(\s*['"`][^'"`\n]+['"`]\s*\)\s*\|\|/.test(line)) {
        err(
          "dead-fallback",
          `${rel}:${i + 1}: \`t(...) || …\` — t() returns the key itself when unresolved, so it is always ` +
            `truthy and the fallback is unreachable. Define the key instead.`,
        );
      }
    });
}

/* ------------- 7. the two recurring code smells behind most defects ---- */

// The locale classes below are ERRORS: their remediation wave has landed and the codebase is at
// zero, so any new one is a regression and must fail the build rather than join a backlog.
// `spanish-field-read` stays a warning — ~220 sites remain, pending the data-layer waves that
// give those records an _en/_pt sibling to read. Flip it once that lands.

const SERVER = path.join(ROOT, "server");
const codeRoots = [SRC, SERVER].filter((d) => fs.existsSync(d));

// (a) `.foo_es` read straight into JSX — the single most common defect in the audit. The whole
//     point of pickLocalized()/pilotName() is that the caller never names a language directly.
const LOCALIZED_PICKERS = /pickLocalized|pilotName|pilotPitch|paramName|countryName|useMetricL10n/;

for (const root of codeRoots) {
  for (const file of walk(root)) {
    const rel = path.relative(ROOT, file);
    if (isProvider(rel)) continue;
    const lines = fs.readFileSync(file, "utf8").split("\n");
    const usesPicker = LOCALIZED_PICKERS.test(lines.join("\n"));
    lines.forEach((line, i) => {
      if (line.trimStart().startsWith("//") || line.trimStart().startsWith("*")) return;
      const m = /\.(\w+_es)\b/.exec(line);
      if (!m) return;
      warn(
        "spanish-field-read",
        `${rel}:${i + 1}: reads \`.${m[1]}\` directly — EN/PT readers get Spanish. Use pickLocalized()` +
          (usesPicker ? " (already imported in this file)." : "."),
      );
    });
  }
}

// (b) A locale that is a string literal, or omitted entirely. Hardcoding "es" breaks EN/PT;
//     hardcoding "en-US" breaks ES/PT; omitting it follows the *OS* locale, so two users who
//     both chose EN can see different output.
const LOCALE_CALL = /\.(toLocaleString|toLocaleDateString|toLocaleTimeString)\s*\(|\bIntl\.(NumberFormat|DateTimeFormat)\s*\(/;

for (const root of codeRoots) {
  for (const file of walk(root)) {
    const rel = path.relative(ROOT, file);
    fs.readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (!LOCALE_CALL.test(line)) return;
        if (line.trimStart().startsWith("//") || line.trimStart().startsWith("*")) return;
        const literal = /(?:toLocale\w*|NumberFormat|DateTimeFormat)\s*\(\s*(['"])([a-z]{2}(?:-[A-Za-z0-9]+)*)\1/.exec(line);
        if (literal) {
          err("hardcoded-locale", `${rel}:${i + 1}: locale pinned to "${literal[2]}" — wrong for the other two languages.`);
        } else if (/(?:toLocale\w*|NumberFormat|DateTimeFormat)\s*\(\s*\)/.test(line)) {
          err("os-locale", `${rel}:${i + 1}: no locale argument — output follows the reader's OS, not the selected language.`);
        }
      });
  }
}

/* ------------------------------- 8. untranslated (identical to source) ---- */

let allowlist = {};
if (fs.existsSync(ALLOWLIST_PATH)) {
  try {
    allowlist = JSON.parse(fs.readFileSync(ALLOWLIST_PATH, "utf8"));
  } catch (e) {
    err("parse", `identical-allowlist.json is not valid JSON: ${e.message}`);
  }
}

// Identity across languages is *expected* for proper nouns, acronyms, units and pure format
// strings ("Futuros", "tier", "{a} · {b}", "SDMX-CSV (ISO 17369)"). Only flag values that carry
// real prose: at least two words of 4+ letters once placeholders are stripped. This is a warning
// class, not a gate — a human decides what belongs in identical-allowlist.json.
const hasProse = (s) => {
  if (typeof s !== "string") return false;
  const bare = s.replace(/\{\w+\}/g, " ");
  return (bare.match(/[a-záéíóúüñãõçâêôà]{4,}/gi) || []).length >= 2;
};

const identical = { en: [], pt: [] };
for (const k of sourceKeys) {
  const src = dicts[SOURCE][k].value;
  if (!hasProse(src)) continue;
  for (const lang of ["en", "pt"]) {
    if (!(k in dicts[lang])) continue;
    if (dicts[lang][k].value !== src) continue;
    if ((allowlist[lang] || []).includes(k)) continue;
    identical[lang].push(`${lang}/${dicts[lang][k].file}: "${k}" = ${JSON.stringify(src.slice(0, 70))}`);
  }
}
for (const lang of ["en", "pt"]) {
  for (const line of identical[lang]) warn("untranslated", line);
}

/* ------------------------------------------------------------- report ---- */

const group = (rows) => {
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.kind)) by.set(r.kind, []);
    by.get(r.kind).push(r.msg);
  }
  return by;
};

console.log(`check-i18n — ${LANGS.join("/")} · ${allFiles.length} namespaces · ${sourceKeys.length} keys`);
console.log(
  `  ${staticSites.size} static t() call sites checked, ${dynamicSites.length} dynamic sites unverifiable`,
);

for (const [kind, msgs] of group(errors)) {
  console.log(`\nERROR ${kind} (${msgs.length})`);
  for (const m of REPORT ? msgs : msgs.slice(0, 20)) console.log(`  ${m}`);
  if (!REPORT && msgs.length > 20) console.log(`  … ${msgs.length - 20} more (--report for all)`);
}

for (const [kind, msgs] of group(warnings)) {
  console.log(`\nWARN ${kind} (${msgs.length})`);
  for (const m of REPORT ? msgs : msgs.slice(0, 10)) console.log(`  ${m}`);
  if (!REPORT && msgs.length > 10) console.log(`  … ${msgs.length - 10} more (--report for all)`);
}

console.log(`\n${errors.length} error(s), ${warnings.length} warning(s)`);
if (errors.length) {
  console.log("Translation gate FAILED.");
  process.exit(1);
}

// Say what this gate does NOT cover, every time it passes.
//
// This matters because it already failed that way once: nine remediation waves read
// "Translation gate passed" and concluded the platform was translated, while 215 direct `_es`
// reads — since confirmed to render Spanish on /atlas, the parameter page and the pilot dossier —
// sat in the warning column. A green line that means "no KEY is broken" gets read as "nothing is
// untranslated". The two are very different claims, and only the narrower one is checked here.
const spanishReads = warnings.filter((w) => w.kind === "spanish-field-read").length;
const untranslatedVals = warnings.filter((w) => w.kind === "untranslated").length;
console.log("\nTranslation gate passed — keys, placeholders and locale-aware formatting are sound.");
console.log("This gate checks the MECHANISM, not the CONTENT. It does not and cannot see:");
console.log(
  `  · ${spanishReads} renderers reading a Spanish data field directly (a localized sibling may or may not exist)`,
);
console.log(`  · ${untranslatedVals} locale values identical to Spanish (some correct, some not)`);
console.log("  · any data corpus that ships without an _en/_pt sibling at all");
console.log("  · whether a translation is accurate, idiomatic, or the right register");
console.log("Run `bun run check:i18n -- --report` for the inventory. Green here != translated.");
