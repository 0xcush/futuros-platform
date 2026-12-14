/**
 * Prebuild gate for the persona corpus: **no profile may be unreachable.**
 *
 * Audit D-5: 50 of 1,384 profiles carried an `iso3` outside the canonical 25
 * (Barbados, the Bahamas, and one Miami-based columnist filed under `USA`).
 * The /personas country `<select>` is built from `COUNTRIES`, so none of them
 * could be selected by any filter — complete, sourced government rosters that
 * no visitor could reach, while the page claimed to cover "las 25 economías".
 * They were not deleted; they were tiered. This gate makes the tiering binding
 * so the same silent gap cannot open again.
 *
 * The contract:
 *   1. iso3 inside the 25 ⇒ NO `scope` field. "core" stays implicit, so a
 *      `scope` value always means "deliberately outside the 25".
 *   2. iso3 outside the 25 ⇒ an explicit `scope` from SCOPE_TIERS. A profile
 *      is either in the roster or explicitly tiered; there is no third state.
 *   3. A tiered profile must be renderable: its iso3 resolves through
 *      EXTRA_COUNTRY_NAMES, or it is flagged `multilateral` (which the UI
 *      labels instead of a country). Otherwise the card prints a raw code.
 *   4. `_index.json` must echo `scope` — the filter reads the index, not the
 *      individual files, so a tier missing there is still unreachable.
 *   5. Slug coherence: a name-shaped slug must share a token with the profile
 *      name. Five files had been overwritten with a different person and kept
 *      the old slug, so the public URL named someone who was not on the page
 *      (/personas/jaime-vargas served Ecuador's defence minister, Gian Carlo
 *      Loffredo). Office-slot ids (min-*, jud-*, reg-*, leg-*, draft-*, …) are
 *      exempt by construction — they name a post, not a person.
 *
 * Retired slugs live in `public/data/personas/_aliases.json` (old id → survivor
 * id), written by merge-dual-roles.mjs and the re-slug pass.
 *
 * Usage: bun run scripts/check-persona-scope.ts [--warn]
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COUNTRIES, EXTRA_COUNTRY_NAMES } from "@/data/geographies";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PD = path.join(ROOT, "public", "data", "personas");

const WARN_ONLY = process.argv.includes("--warn");

/**
 * Tiers for profiles deliberately kept outside the 25-economy roster.
 * "observer" describes their status in the **Futuros roster**, not in CARICOM —
 * Barbados and the Bahamas are full CARICOM member states.
 */
export const SCOPE_TIERS = {
  "caricom-observer":
    "CARICOM member state outside the Futuros 25-economy roster; complete government roster kept for regional coalition work.",
  multilateral:
    "Regional or multilateral institution lead, not a national government post.",
  "regional-media":
    "Regional commentator or journalist; not a government office-holder of the country in `iso3`.",
} as const;

type ScopeTier = keyof typeof SCOPE_TIERS;

/** Ids that name a post rather than a person; slug/name coherence cannot apply. */
const OFFICE_SLOT_ID = /^(presidente|vicepresidente|min|jud|reg|leg|alcalde|draft)-/;

const norm = (s: string) =>
  (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const CORE_ISO = new Set(COUNTRIES.map((c) => c.iso3));
const problems: string[] = [];

const files = (await fs.readdir(PD)).filter((f) => f.endsWith(".json") && !f.startsWith("_"));
const scopeById = new Map<string, string>();

for (const f of files) {
  const p = JSON.parse(await fs.readFile(path.join(PD, f), "utf8"));
  const id: string = p.id ?? f.replace(/\.json$/, "");

  if (id !== f.replace(/\.json$/, "")) {
    problems.push(`${f}: filename and \`id\` disagree ("${id}") — the fetch is by filename, so the record is unreachable`);
  }

  const inCore = CORE_ISO.has(p.iso3);

  // 1 + 2 — every profile is either in the 25, or explicitly tiered.
  if (inCore && p.scope) {
    problems.push(`${id}: iso3 ${p.iso3} is one of the 25 but carries scope="${p.scope}" — "core" must stay implicit`);
  }
  if (!inCore) {
    if (!p.scope) {
      problems.push(
        `${id}: iso3 ${p.iso3} is outside the 25 and carries no \`scope\` — it cannot be selected by any filter. ` +
          `Tier it (${Object.keys(SCOPE_TIERS).join(" | ")}) or move it into the roster.`,
      );
    } else if (!(p.scope in SCOPE_TIERS)) {
      problems.push(`${id}: unknown scope "${p.scope}" — expected one of ${Object.keys(SCOPE_TIERS).join(" | ")}`);
    } else {
      scopeById.set(id, p.scope as ScopeTier);
      // 3 — a tiered profile must render a name, not a raw ISO code.
      if (!EXTRA_COUNTRY_NAMES[p.iso3] && p.multilateral !== true) {
        problems.push(
          `${id}: scope="${p.scope}" but iso3 ${p.iso3} resolves to no display name — ` +
            `add it to EXTRA_COUNTRY_NAMES in src/data/geographies.ts (label roster only; never widens COUNTRIES)`,
        );
      }
    }
  }

  // 5 — the slug must not name a different person than the profile does.
  if (!OFFICE_SLOT_ID.test(id) && p.name) {
    const nameTokens = new Set(norm(p.name).split(" ").filter((t) => t.length > 2));
    const slugTokens = norm(id).split(" ").filter((t) => t.length > 2);
    if (slugTokens.length && !slugTokens.some((t) => nameTokens.has(t))) {
      problems.push(
        `${id}: slug shares no token with "${p.name}" — the public URL names someone who is not on the page. ` +
          `Re-slug the file and record the old id in _aliases.json.`,
      );
    }
  }
}

// 4 — the index the filter actually reads must echo every tier.
const index = JSON.parse(await fs.readFile(path.join(PD, "_index.json"), "utf8"));
const indexById = new Map<string, any>((index.entries ?? []).map((e: any) => [e.id, e]));
for (const [id, tier] of scopeById) {
  const e = indexById.get(id);
  if (!e) {
    problems.push(`${id}: tiered scope="${tier}" but absent from _index.json — run scripts/rebuild-persona-derived.mjs`);
  } else if (e.scope !== tier) {
    problems.push(`${id}: _index.json scope="${e.scope ?? "(none)"}" ≠ record scope="${tier}" — index is stale`);
  }
}
for (const e of index.entries ?? []) {
  if (e.scope && !scopeById.has(e.id)) {
    problems.push(`${e.id}: _index.json carries scope="${e.scope}" that the persona record does not — index is stale`);
  }
}

const tally = [...scopeById.values()].reduce<Record<string, number>>((a, t) => ((a[t] = (a[t] ?? 0) + 1), a), {});
const tallyStr = Object.entries(tally).map(([t, n]) => `${t} ${n}`).join(", ") || "none";

if (problems.length) {
  console.error(`✗ check-persona-scope: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  if (!WARN_ONLY) process.exit(1);
  console.error("  (--warn: not failing the build)");
} else {
  console.log(`✓ check-persona-scope: ${files.length} profiles, ${scopeById.size} tiered (${tallyStr}), 0 unreachable`);
}
