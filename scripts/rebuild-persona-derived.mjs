// Rebuild the derived files the UI actually fetches, from the persona JSON
// files (source of truth) + the on-disk image directory. Self-contained — no
// Python / parent-repo dependency.
//
// Regenerates (writing ONLY files whose content actually changes):
//   public/data/personas/_index.json          (preserves existing entry order)
//   public/data/shadows/<id>.json             (flips canned stubs on draft change)
//   public/data/shadows/_index.json
//   public/data/personas-images.json          (preserves existing entries verbatim)
//
// Safe to run repeatedly. Rich/real shadows (daemon analysis) are never
// clobbered — only canned stubs are flipped between draft / non-draft state.
// Existing image-manifest entries are preserved verbatim; only new/removed
// images change. Format matches the Python writer (indent 2, no trailing NL).
//
// Usage: node scripts/rebuild-persona-derived.mjs [--date=YYYY-MM-DD]

import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PERSONAS = path.join(ROOT, "public/data/personas");
const SHADOWS = path.join(ROOT, "public/data/shadows");
const IMG_DIR = path.join(ROOT, "public/personas/img");
const IMG_MANIFEST = path.join(ROOT, "public/data/personas-images.json");

const TODAY =
  process.argv.find((a) => a.startsWith("--date="))?.split("=")[1] ??
  new Date().toISOString().slice(0, 10);

const VERIFY_BLOCKER = "perfil necesita verificación adicional";

const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const canon = (o) => JSON.stringify(o, null, 2);

let writes = 0;
function writeIfChanged(p, obj) {
  const next = canon(obj);
  if (existsSync(p)) {
    try {
      if (canon(JSON.parse(readFileSync(p, "utf8"))) === next) return false;
    } catch {
      /* fall through and overwrite malformed */
    }
  }
  writeFileSync(p, next, "utf8");
  writes++;
  return true;
}

// ── load personas ──────────────────────────────────────────────────────────
const personaFiles = readdirSync(PERSONAS).filter(
  (f) => f.endsWith(".json") && !f.startsWith("_"),
);
const personas = new Map();
for (const f of personaFiles) {
  const p = readJson(path.join(PERSONAS, f));
  personas.set(p.id, p);
}

function lastEventDate(p) {
  let d = "";
  for (const e of p.public_record ?? []) if ((e.date ?? "") > d) d = e.date ?? "";
  return d;
}

function indexEntry(p) {
  const e = {
    id: p.id,
    name: p.name,
    iso3: p.iso3,
    layer: p.layer,
    role: p.role,
    title: p.title,
    agency: p.agency,
    parameter_affinity: p.parameter_affinity ?? [],
  };
  if (p.multilateral) e.multilateral = true;
  // Out-of-roster tier (audit D-5). The /personas filter reads THIS file, not
  // the individual profiles, so a tier that stops here is still unreachable.
  // Records inside the 25 carry no `scope` — see scripts/check-persona-scope.ts.
  if (p.scope) e.scope = p.scope;
  const le = lastEventDate(p);
  if (le) e.last_event_date = le;
  if (p.draft) e.draft = true;
  if (p.former) e.former = true;
  if (p.role_since) e.role_since = p.role_since;
  if (p.extended_role) e.extended_role = p.extended_role;
  if (p.party) e.party = p.party;
  if (p.chamber) e.chamber = p.chamber;
  if (p.committee) e.committee = p.committee;
  if (p.company) e.company = p.company;
  return e;
}

// ── _index.json — preserve existing order, update fields in place ────────────
let prevOrder = [];
let prevIndexDate = TODAY;
if (existsSync(path.join(PERSONAS, "_index.json"))) {
  const idx = readJson(path.join(PERSONAS, "_index.json"));
  prevOrder = (idx.entries ?? []).map((e) => e.id);
  prevIndexDate = idx.generated_at ?? TODAY;
}
const seen = new Set();
const entries = [];
for (const id of prevOrder) {
  if (personas.has(id) && !seen.has(id)) {
    entries.push(indexEntry(personas.get(id)));
    seen.add(id);
  }
}
for (const id of [...personas.keys()].sort()) {
  if (!seen.has(id)) {
    entries.push(indexEntry(personas.get(id)));
    seen.add(id);
  }
}
// keep the old date if the entry set is byte-identical (avoid gratuitous churn)
const prevIdxEntries = existsSync(path.join(PERSONAS, "_index.json"))
  ? readJson(path.join(PERSONAS, "_index.json")).entries
  : null;
const idxUnchanged = prevIdxEntries && canon(prevIdxEntries) === canon(entries);
writeIfChanged(path.join(PERSONAS, "_index.json"), {
  count: entries.length,
  generated_at: idxUnchanged ? prevIndexDate : TODAY,
  entries,
});

// ── shadows ──────────────────────────────────────────────────────────────────
function isCannedStub(s) {
  return (
    (s.red_flags?.length ?? 0) === 0 &&
    (s.active_hooks?.length ?? 0) === 0 &&
    s.mandate_days_left == null &&
    (s.blockers?.length ?? 0) <= 1 &&
    (s.boosts?.length ?? 0) <= 1 &&
    s.posture_volatility === 0.3
  );
}
function draftStub(p) {
  return {
    slug: p.id,
    name: p.name,
    country: p.iso3,
    layer: p.layer,
    readiness: 40,
    top_blocker: VERIFY_BLOCKER,
    blockers: [{ reason: "datos públicos limitados", delta: -10 }],
    boosts: [],
    red_flags: [],
    mandate_days_left: null,
    days_since_update: 0,
    active_hooks: [],
    posture_volatility: 0.3,
    relationship_status: "cold",
    role: p.role,
    institution: p.agency,
    computed_at: TODAY,
  };
}
function liveStub(p) {
  return {
    ...draftStub(p),
    readiness: 55,
    top_blocker: null,
    blockers: [],
    boosts: [{ reason: "rol institucional clave", delta: 8 }],
  };
}

let flippedToLive = 0;
let flippedToDraft = 0;
const shadowIndex = [];
for (const e of entries) {
  const p = personas.get(e.id);
  const spath = path.join(SHADOWS, `${e.id}.json`);
  let s;
  if (!existsSync(spath)) {
    s = p.draft ? draftStub(p) : liveStub(p);
  } else {
    s = readJson(spath);
    // Only canned stubs are touched — rich/real daemon shadows (which keep a
    // human-readable role, real mandate clocks, custom blockers) are left
    // exactly as-is.
    if (isCannedStub(s)) {
      // Sync identity fields so a placeholder→real-name change propagates.
      s.name = p.name;
      s.country = p.iso3;
      s.layer = p.layer;
      s.role = p.role;
      s.institution = p.agency;
      const showsDraft = s.top_blocker === VERIFY_BLOCKER;
      if (!p.draft && showsDraft) {
        s = { ...liveStub(p), computed_at: TODAY };
        flippedToLive++;
      } else if (p.draft && !showsDraft) {
        s = { ...draftStub(p), computed_at: TODAY };
        flippedToDraft++;
      }
    }
  }
  writeIfChanged(spath, s);
  shadowIndex.push({
    slug: s.slug,
    name: s.name,
    country: s.country,
    layer: s.layer,
    readiness: s.readiness,
    top_blocker: s.top_blocker ?? null,
    mandate_days_left: s.mandate_days_left ?? null,
    days_since_update: s.days_since_update ?? null,
    relationship_status: s.relationship_status ?? "cold",
    computed_at: s.computed_at,
  });
}
const prevShadowIdx = existsSync(path.join(SHADOWS, "_index.json"))
  ? readJson(path.join(SHADOWS, "_index.json"))
  : null;
const shadowIdxUnchanged =
  prevShadowIdx && canon(prevShadowIdx.entries) === canon(shadowIndex);
writeIfChanged(path.join(SHADOWS, "_index.json"), {
  generated_at: shadowIdxUnchanged ? prevShadowIdx.generated_at : TODAY,
  count: shadowIndex.length,
  entries: shadowIndex,
});

// ── images manifest — preserve existing entries verbatim ─────────────────────
const imgOnDisk = new Map(); // id -> "personas/img/<id>.<ext>"
for (const f of readdirSync(IMG_DIR)) {
  const m = f.match(/^(.+)\.(jpg|jpeg|png|webp|svg|gif)$/i);
  if (m) imgOnDisk.set(m[1], `personas/img/${f}`);
}
const prevManifest = existsSync(IMG_MANIFEST) ? readJson(IMG_MANIFEST) : {};
const prevImg = prevManifest.entries ?? {};
const imgEntries = {};
let found = 0;
let notFound = 0;
for (const id of personas.keys()) {
  const prev = prevImg[id];
  const onDisk = imgOnDisk.has(id);
  const prevValid =
    prev &&
    (prev.status === "ok" || prev.status === "cached") &&
    prev.src &&
    imgOnDisk.get(id) === prev.src;
  if (onDisk && prevValid) {
    imgEntries[id] = prev; // verbatim — no churn for the 193 existing
    found++;
  } else if (onDisk) {
    // new image (or src/ext changed) — inherit any provenance the prev had
    imgEntries[id] = {
      id,
      src: imgOnDisk.get(id),
      status: "cached",
      ts: prev?.ts ?? `${TODAY}T00:00:00.000Z`,
      ...(prev?.source_url ? { source_url: prev.source_url } : {}),
      ...(prev?.source_title ? { source_title: prev.source_title } : {}),
      ...(prev?.source_page ? { source_page: prev.source_page } : {}),
      ...(prev?.credit ? { credit: prev.credit } : {}),
      ...(prev?.lang ? { lang: prev.lang } : {}),
    };
    found++;
  } else {
    imgEntries[id] = prev?.status === "not_found" ? prev : { id, status: "not_found", ts: prev?.ts ?? `${TODAY}T00:00:00.000Z` };
    notFound++;
  }
}
const newManifest = {
  generated_at: prevManifest.generated_at ?? `${TODAY}T00:00:00.000Z`,
  count: personas.size,
  found,
  not_found: notFound,
  errored: 0,
  entries: imgEntries,
};
// bump manifest date only if entries changed
const prevEntriesCanon = canon(prevImg);
if (canon(imgEntries) !== prevEntriesCanon) {
  newManifest.generated_at = `${TODAY}T00:00:00.000Z`;
}
writeIfChanged(IMG_MANIFEST, newManifest);

console.log(
  `[rebuild] ${writes} file(s) changed | _index ${entries.length} | shadows ${shadowIndex.length} ` +
    `(${flippedToLive} →live, ${flippedToDraft} →draft) | images ${found} found / ${notFound} missing`,
);
