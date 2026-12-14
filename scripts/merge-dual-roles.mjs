// Consolidate same-person/two-office duplicates into a single profile.
//
// Some people legitimately occupy two matrix slots (two persona files), e.g. a
// Chief Justice who heads both the Supreme and Constitutional courts, a
// central-bank governor who is also the financial regulator, or a dual-portfolio
// minister. This collapses each such pair into ONE profile: the more senior
// office stays primary; the second office is preserved as an `additional_roles`
// entry; all deep biographical data is additively unioned; the duplicate file +
// headshot are deleted; influence.to_slug edges are redirected to the survivor.
//
// Detection: group all persona files by normalized name (accents/titles/punct
// stripped). Any remaining same-name group (safe dups were already removed in
// #207) is a same-person/two-office case. Only handles 2-member groups; larger
// groups are reported and skipped for manual review.
//
// Exact-name grouping is deliberately conservative and MISSES the cases where
// the two records spell the person differently — 'Basilio "Bachi" Núñez
// Giménez' vs "Basilio Gustavo Núñez Giménez" is the same senator under two
// slugs (audit D-6). `--scan` surfaces those near-name candidates as a REPORT
// ONLY; nothing fuzzy is ever merged automatically. Hand-verified extras are
// merged by passing an explicit allowlist via `--pairs=<file>`.
//
// Operates on the CWD's public/data/personas — run inside the deploy worktree,
// then rebuild-persona-derived.mjs + commit.
//
// Usage:
//   node scripts/merge-dual-roles.mjs                 dry-run report (exact-name pairs)
//   node scripts/merge-dual-roles.mjs --scan          + near-name candidates for review
//   node scripts/merge-dual-roles.mjs --pairs=f.json  add hand-verified [[keep,remove],…]
//   node scripts/merge-dual-roles.mjs --apply         write the merges
//   node scripts/merge-dual-roles.mjs --date=YYYY-MM-DD  stamp last_updated (default: today)
import { readFileSync, writeFileSync, existsSync, rmSync, readdirSync, renameSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const PD = path.join(ROOT, "public/data/personas");
const IMGDIR = path.join(ROOT, "public/personas/img");
const MAN = path.join(ROOT, "public/data/personas-images.json");
const SHADOWS = path.join(ROOT, "public/data/shadows");
const ALIASES = path.join(PD, "_aliases.json");
const APPLY = process.argv.includes("--apply");
const SCAN = process.argv.includes("--scan");
const PAIRS_FILE = process.argv.find((a) => a.startsWith("--pairs="))?.slice(8);
const TODAY =
  process.argv.find((a) => a.startsWith("--date="))?.slice(7) ??
  new Date().toISOString().slice(0, 10);

const norm = (s) =>
  (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\b(dr|dra|sr|sra|lic|ing|mtro|mtra|prof|hon|sir|the|de|la|el)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Office seniority — higher wins the "primary" slot.
function seniority(id) {
  const tbl = [
    ["presidente-", 100], ["vicepresidente-", 95],
    ["min-", 80],
    ["jud-corte-suprema-", 72], ["jud-corte-const-", 70], ["jud-fiscal-", 68], ["jud-electoral-", 66], ["jud-", 64],
    ["reg-banco-central-", 60], ["reg-financiero-", 55], ["reg-telecom-", 52], ["reg-competencia-", 51],
    ["reg-datos-", 50], ["reg-digital-ia-", 49], ["reg-electoral-", 48], ["reg-", 47],
  ];
  for (const [pre, w] of tbl) if (id.startsWith(pre)) return w;
  return 40;
}
const facts = (p) =>
  (p.public_record?.length || 0) + (p.positions?.length || 0) + (p.influence?.length || 0) +
  (p.sources?.length || 0) + (p.education?.length || 0) + (p.career?.length || 0) +
  (p.awards?.length || 0) + (p.publications?.length || 0);

// additive union helpers
const uniqBy = (arr, keyFn) => {
  const seen = new Set(), out = [];
  for (const x of arr || []) { const k = keyFn(x); if (k == null) { out.push(x); continue; } if (seen.has(k)) continue; seen.add(k); out.push(x); }
  return out;
};
function mergeInto(primary, secondary, secId) {
  // record the secondary office as an additional role — unless it's the SAME
  // office under a different slot id (e.g. Panama has no central bank, so the
  // reg-banco-central and reg-financiero slots are literally the same post).
  primary.additional_roles = primary.additional_roles || [];
  const sameOffice = norm(secondary.title) === norm(primary.title);
  if (!sameOffice && !primary.additional_roles.some((r) => r.office_id === secId)) {
    primary.additional_roles.push({
      title: secondary.title, agency: secondary.agency,
      ...(secondary.extended_role || secondary.role ? { role: secondary.extended_role || secondary.role } : {}),
      ...(secondary.role_since ? { role_since: secondary.role_since } : {}),
      office_id: secId,
    });
  }
  // longer bio wins
  if ((secondary.bio?.length || 0) > (primary.bio?.length || 0)) primary.bio = secondary.bio;
  // `draft: true` means "skeleton, pending verification". If EITHER half of the
  // pair was verified, the consolidated profile is verified — otherwise merging
  // a verified named profile into a draft office slot silently re-flags a
  // sourced person as unverified (it happened to 5 of the 17 pairs).
  if (primary.draft && !secondary.draft) delete primary.draft;
  // additive unions
  primary.public_record = uniqBy([...(primary.public_record||[]), ...(secondary.public_record||[])], (e) => `${e.date}|${(e.title||"").slice(0,60)}`);
  primary.positions = uniqBy([...(primary.positions||[]), ...(secondary.positions||[])], (e) => `${e.parameter}|${(e.excerpt||"").slice(0,50)}`);
  primary.influence = uniqBy([...(primary.influence||[]), ...(secondary.influence||[])], (e) => `${e.to_slug||e.to_name}|${(e.relation||"").slice(0,40)}`);
  primary.sources = uniqBy([...(primary.sources||[]), ...(secondary.sources||[])], (e) => e.url || e.label);
  primary.education = uniqBy([...(primary.education||[]), ...(secondary.education||[])], (e) => `${e.institution}|${e.degree||""}`);
  primary.career = uniqBy([...(primary.career||[]), ...(secondary.career||[])], (e) => `${e.organization}|${e.role}`);
  primary.awards = uniqBy([...(primary.awards||[]), ...(secondary.awards||[])], (e) => `${e.title}|${e.year||""}`);
  primary.publications = uniqBy([...(primary.publications||[]), ...(secondary.publications||[])], (e) => `${e.title}`);
  primary.social_media = uniqBy([...(primary.social_media||[]), ...(secondary.social_media||[])], (e) => e.url || `${e.platform}|${e.handle}`);
  // The two records often spell the person differently ("Bryan Sykes" vs "Bryan
  // Patrick St. George Sykes", "Vasconcellos" vs "Vasconsellos"). Keeping only
  // the survivor's spelling silently drops the string a reader may search for,
  // so the loser's name is preserved as an alias rather than discarded. No
  // judgement is made about which spelling is canonical.
  const secName = (secondary.name || "").trim();
  primary.also_known_as = uniqBy(
    [...(primary.also_known_as||[]), ...(secondary.also_known_as||[]),
     ...(secName && norm(secName) !== norm(primary.name) ? [secName] : [])],
    (s) => norm(s),
  ).filter(Boolean);
  primary.parameter_affinity = [...new Set([...(primary.parameter_affinity||[]), ...(secondary.parameter_affinity||[])])];
  primary.unknowns = uniqBy([...(primary.unknowns||[]), ...(secondary.unknowns||[])], (s) => (s||"").slice(0,60));
  // fill missing scalars/role-specifics from secondary
  for (const k of ["birth_year","birth_place","languages","court","jurisdiction","regulator_agency","role_since","why_now","why_now_date","image"]) {
    if (primary[k] == null && secondary[k] != null) primary[k] = secondary[k];
  }
  // empty arrays cleanup
  for (const k of ["education","career","awards","publications","social_media","also_known_as","unknowns","additional_roles"]) {
    if (Array.isArray(primary[k]) && primary[k].length === 0) delete primary[k];
  }
  return primary;
}

// 1) build groups
const files = readdirSync(PD).filter((f) => f.endsWith(".json") && !f.startsWith("_"));
const all = [];
const byName = {};
for (const f of files) {
  const p = JSON.parse(readFileSync(path.join(PD, f), "utf8"));
  if (!p.name) continue;
  all.push(p);
  (byName[norm(p.name)] = byName[norm(p.name)] || []).push(p);
}
const groups = Object.values(byName).filter((g) => g.length > 1);
const big = groups.filter((g) => g.length > 2);
const pairs = groups.filter((g) => g.length === 2);
big.forEach((g) => console.log(`SKIP (>2 members, manual): ${g.map((p) => p.id).join(", ")}`));

// 2) plan merges
const removes = [], keepmap = {}, plan = [];
function planPair(primary, secondary) {
  if (keepmap[secondary.id] || removes.includes(primary.id)) return false;
  plan.push({ keep: primary.id, remove: secondary.id, name: primary.name });
  removes.push(secondary.id);
  keepmap[secondary.id] = primary.id;
  return true;
}
for (const g of pairs) {
  const sorted = [...g].sort((a, b) => seniority(b.id) - seniority(a.id) || facts(b) - facts(a));
  planPair(sorted[0], sorted[1]);
}
console.log(`\n${pairs.length} exact-name dual-role pairs to consolidate:`);
plan.forEach((p) => console.log(`  keep ${p.keep}  ←  merge+remove ${p.remove}   (${p.name})`));

// 2b) hand-verified extras. An explicit [[keepId, removeId], …] allowlist; the
// order in the file is authoritative (no seniority re-sort), because the whole
// point of the allowlist is that a human already made the call.
const byId = Object.fromEntries(all.map((p) => [p.id, p]));
if (PAIRS_FILE) {
  const extra = JSON.parse(readFileSync(path.resolve(ROOT, PAIRS_FILE), "utf8"));
  const added = [];
  for (const [keep, remove] of extra) {
    if (!byId[keep] || !byId[remove]) { console.log(`  SKIP allowlist pair (missing file): ${keep} / ${remove}`); continue; }
    if (planPair(byId[keep], byId[remove])) added.push(`  keep ${keep}  ←  merge+remove ${remove}   (${byId[keep].name})`);
  }
  console.log(`\n${added.length} hand-verified pair(s) from ${PAIRS_FILE}:`);
  added.forEach((l) => console.log(l));
}

// 2c) --scan: near-name candidates the exact-name grouping cannot see.
// REPORT ONLY. Nothing here is merged; feed the confirmed ones back via --pairs.
if (SCAN) {
  const tokens = (s) => new Set(norm(s).split(" ").filter((t) => t.length > 1));
  const bigrams = (s) => { const g = new Set(); const t = norm(s).replace(/ /g, ""); for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2)); return g; };
  const dice = (a, b) => { let hit = 0; for (const g of a) if (b.has(g)) hit++; return (2 * hit) / (a.size + b.size || 1); };
  const planned = new Set(plan.flatMap((p) => [`${p.keep}|${p.remove}`, `${p.remove}|${p.keep}`]));
  const cands = [];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      if (a.iso3 !== b.iso3) continue;               // same jurisdiction only
      if (norm(a.name) === norm(b.name)) continue;   // already handled exactly
      if (planned.has(`${a.id}|${b.id}`)) continue;
      const ta = tokens(a.name), tb = tokens(b.name);
      const subset = [...ta].every((t) => tb.has(t)) || [...tb].every((t) => ta.has(t));
      const sim = dice(bigrams(a.name), bigrams(b.name));
      if (!subset && sim < 0.9) continue;
      // A shared surname alone is not evidence — require ≥2 shared tokens.
      let shared = 0; for (const t of ta) if (tb.has(t)) shared++;
      if (shared < 2) continue;
      cands.push({ a, b, sim, subset });
    }
  }
  console.log(`\n--scan · ${cands.length} near-name candidate(s) — REVIEW BY HAND, none of these is merged:`);
  for (const c of cands.sort((x, y) => y.sim - x.sim)) {
    console.log(`  [${c.subset ? "token-subset" : "sim " + c.sim.toFixed(2)}] ${c.a.iso3}`);
    console.log(`     ${c.a.id.padEnd(38)} ${c.a.name}  ·  ${(c.a.title || "").slice(0, 80)}`);
    console.log(`     ${c.b.id.padEnd(38)} ${c.b.name}  ·  ${(c.b.title || "").slice(0, 80)}`);
  }
}

if (!APPLY) { console.log(`\nDRY RUN — re-run with --apply to write changes.`); process.exit(0); }

// 3) merge secondary → primary, write primary
for (const { keep, remove } of plan) {
  const primary = JSON.parse(readFileSync(path.join(PD, `${keep}.json`), "utf8"));
  const secondary = JSON.parse(readFileSync(path.join(PD, `${remove}.json`), "utf8"));
  const merged = mergeInto(primary, secondary, remove);
  merged.last_updated = TODAY;
  writeFileSync(path.join(PD, `${keep}.json`), JSON.stringify(merged, null, 2));
}

// 4) redirect influence.to_slug across ALL remaining files, drop self-edges
const removeSet = new Set(removes);
let refFiles = 0, refEdges = 0;
for (const f of readdirSync(PD)) {
  if (!f.endsWith(".json") || f.startsWith("_")) continue;
  const id = f.replace(".json", "");
  if (removeSet.has(id)) continue;
  const fp = path.join(PD, f);
  const p = JSON.parse(readFileSync(fp, "utf8"));
  let changed = false;
  for (const e of p.influence || []) {
    if (e.to_slug && keepmap[e.to_slug]) { e.to_slug = keepmap[e.to_slug]; changed = true; refEdges++; }
  }
  if (changed) {
    const before = p.influence.length;
    p.influence = uniqBy(p.influence.filter((e) => e.to_slug !== id), (e) => `${e.to_slug||e.to_name}|${(e.relation||"").slice(0,40)}`);
    if (p.influence.length !== before) {/* self/dup edges pruned */}
    writeFileSync(fp, JSON.stringify(p, null, 2));
    refFiles++;
  }
}

// 5) delete duplicate files; TRANSFER the headshot when the survivor has none
// (3 of the 17 pairs would otherwise have thrown away the only licensed photo
// of the person, because the loser slug was the one the image sweep resolved).
let deleted = 0, imgDeleted = 0, imgMoved = 0, shadowsDeleted = 0;
const imgByIdExt = {};
if (existsSync(IMGDIR)) for (const f of readdirSync(IMGDIR)) imgByIdExt[f.replace(/\.[^.]+$/, "")] = f;
const man = existsSync(MAN) ? JSON.parse(readFileSync(MAN, "utf8")) : null;
for (const id of removes) {
  const fp = path.join(PD, `${id}.json`);
  if (existsSync(fp)) { rmSync(fp); deleted++; }
  // The shadow is keyed on the persona id and is unreachable the moment the
  // persona is gone; leaving it behind is how the corpus accumulated orphans.
  const sp = path.join(SHADOWS, `${id}.json`);
  if (existsSync(sp)) { rmSync(sp); shadowsDeleted++; }
  const img = imgByIdExt[id];
  if (!img || !existsSync(path.join(IMGDIR, img))) continue;
  const keep = keepmap[id];
  if (!imgByIdExt[keep]) {
    const ext = img.replace(/^.*(\.[^.]+)$/, "$1");
    renameSync(path.join(IMGDIR, img), path.join(IMGDIR, `${keep}${ext}`));
    imgByIdExt[keep] = `${keep}${ext}`;
    // carry the source_url / credit / license provenance over with the file
    if (man?.entries?.[id]) man.entries[keep] = { ...man.entries[id], id: keep, src: `personas/img/${keep}${ext}` };
    imgMoved++;
  } else {
    rmSync(path.join(IMGDIR, img)); imgDeleted++;
  }
}

// 6) prune image manifest
if (man) {
  if (man.entries) for (const id of removes) delete man.entries[id];
  writeFileSync(MAN, JSON.stringify(man, null, 2));
}

// 7) record the redirect so the retired public URLs do not 404
const aliases = existsSync(ALIASES) ? JSON.parse(readFileSync(ALIASES, "utf8")) : { generated_at: TODAY, aliases: {} };
for (const [from, to] of Object.entries(keepmap)) aliases.aliases[from] = to;
// collapse chains (a→b→c becomes a→c) so a single lookup always resolves
for (const from of Object.keys(aliases.aliases)) {
  let to = aliases.aliases[from], hops = 0;
  while (aliases.aliases[to] && hops++ < 10) to = aliases.aliases[to];
  aliases.aliases[from] = to;
}
aliases.generated_at = TODAY;
aliases.aliases = Object.fromEntries(Object.entries(aliases.aliases).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(ALIASES, JSON.stringify(aliases, null, 2));

console.log(`\nmerge-dual-roles: merged+deleted ${deleted} profiles (+${shadowsDeleted} shadows), ${imgMoved} headshots moved to the survivor, ${imgDeleted} deleted; redirected ${refEdges} influence edges in ${refFiles} files; ${Object.keys(aliases.aliases).length} slug aliases recorded`);
