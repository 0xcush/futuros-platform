#!/usr/bin/env bun
/**
 * Regenerate public/data/elections/_index.json from the per-country files
 * (including REGIONAL.json for multilateral summits). Run after editing any
 * country file:  bun scripts/gen-elections-index.mjs
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dirname, "..", "public", "data", "elections");

const files = readdirSync(DIR)
  .filter((f) => f.endsWith(".json") && f !== "_index.json")
  .sort();

const all = [];
const fileStems = [];
for (const f of files) {
  const stem = f.replace(/\.json$/, "");
  const data = JSON.parse(readFileSync(join(DIR, f), "utf8"));
  if (!Array.isArray(data.elections)) {
    console.error(`SKIP ${f}: no elections array`);
    continue;
  }
  fileStems.push(stem);
  for (const e of data.elections) {
    for (const k of ["id", "iso3", "level", "title", "date", "status"]) {
      if (!e[k]) throw new Error(`${f}: event missing "${k}": ${JSON.stringify(e).slice(0, 120)}`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) throw new Error(`${f}: bad date ${e.date} (${e.id})`);
    all.push(e);
  }
}

const ids = new Set();
for (const e of all) {
  if (ids.has(e.id)) throw new Error(`duplicate id: ${e.id}`);
  ids.add(e.id);
}

all.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

const by_country = {};
for (const e of all) by_country[e.iso3] = (by_country[e.iso3] ?? 0) + 1;

const index = {
  generated_at: new Date().toISOString().slice(0, 10),
  count: all.length,
  files: fileStems,
  by_country,
  entries: all.map((e) => ({
    id: e.id,
    iso3: e.iso3,
    level: e.level,
    title: e.title,
    date: e.date,
    status: e.status,
    ...(e.runoff_date ? { runoff_date: e.runoff_date } : {}),
    ...(e.official_url ? { official_url: e.official_url } : {}),
    ...(e.notes ? { notes: e.notes } : {}),
  })),
};

writeFileSync(join(DIR, "_index.json"), JSON.stringify(index, null, 2) + "\n");
console.log(`_index.json: ${all.length} events across ${fileStems.length} files`);
