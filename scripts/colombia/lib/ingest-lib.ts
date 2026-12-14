/**
 * ingest-lib.ts — the shared spine of the Colombia real-data ingestion lane.
 *
 * Every `scripts/colombia/ingest-*.ts` script is the same four steps: fetch an
 * upstream API through a disk cache, map its rows onto a typed shape, write a
 * baked JSON under `public/data/colombia/real/`, and register the citation that
 * backs it. This module is those four steps, so an ingest script contains only
 * the part that is actually specific to its source.
 *
 * Three properties the whole lane depends on:
 *
 *   - **Idempotent.** {@link writeBaked} rewrites a file only when its *rows*
 *     changed. A re-run that fetches identical data leaves the file
 *     byte-identical, timestamp included, so `git status` stays clean and a
 *     diff always means the upstream actually moved. `--restamp` forces the
 *     timestamp forward when you want to record "checked, still current".
 *   - **Honest about failure.** {@link fetchJson} returns a discriminated
 *     result rather than throwing. A dead API produces a recorded `unavailable`
 *     outcome and a MANIFEST caveat — never an invented row.
 *   - **Cited.** {@link upsertCitations} merges into `citations-real.json` by
 *     id, so scripts running in any order converge on one registry instead of
 *     clobbering each other.
 *
 * No new dependencies: bun's global `fetch`, `node:crypto`, `node:fs`.
 */

import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Repo root, resolved from this file so scripts work from any cwd. */
export const ROOT = path.resolve(__dirname, "..", "..", "..");
/** Where baked real-data files land. */
export const REAL_DIR = path.join(ROOT, "public", "data", "colombia", "real");
/** The real-data citation registry. Never `citations-colombia.json` (fixture lane). */
export const CITATIONS_REAL = path.join(ROOT, "public", "data", "colombia", "citations-real.json");
/** Gitignored raw-response cache. */
export const CACHE_DIR = path.join(__dirname, "..", ".cache");

/** `--refresh` bypasses the disk cache; `--restamp` forces timestamps forward. */
export const REFRESH = process.argv.includes("--refresh");
export const RESTAMP = process.argv.includes("--restamp");

/* ─── The five affected departments ──────────────────────────────────────── */

/** DIVIPOLA department code → name, matching `src/types/colombia.ts`. */
export const AFFECTED_DEPTS: Record<string, string> = {
  "27": "Chocó",
  "66": "Risaralda",
  "63": "Quindío",
  "17": "Caldas",
  "76": "Valle del Cauca",
};

export const AFFECTED_DEPT_CODES = Object.keys(AFFECTED_DEPTS);

/**
 * The mainshock, as an ingestion parameter rather than a fact.
 *
 * Scripts use this to window their queries (SECOP from this date, sitreps from
 * this date). The *observed* seismic values live in `seismic-events.json` and
 * come from USGS — this constant is only the search window, so nothing here is
 * ever presented as a measurement.
 */
export const EVENT_DATE = "2026-08-10";
export const EVENT_WINDOW_START = "2026-08-01";
export const EVENT_WINDOW_END = "2026-09-01";

/* ─── Fetch with a disk cache ────────────────────────────────────────────── */

/**
 * A fetch outcome. `ok` carries the parsed body; `unavailable` carries a human
 * reason that goes straight into the MANIFEST caveat for that dataset.
 */
export type FetchResult<T> =
  | { ok: true; data: T; fromCache: boolean; url: string }
  | { ok: false; reason: string; url: string };

function cacheKey(url: string): string {
  return createHash("sha1").update(url).digest("hex").slice(0, 20);
}

/**
 * GET a JSON API through the disk cache, with bounded retries.
 *
 * Retries only transient conditions (network error, 5xx, 429). A 4xx is a
 * permanent answer — an unapproved API key, a decommissioned version — and is
 * returned immediately as `unavailable` so the caller can record why.
 */
export async function fetchJson<T = unknown>(
  url: string,
  opts: { attempts?: number; timeoutMs?: number; headers?: Record<string, string>; label?: string } = {},
): Promise<FetchResult<T>> {
  const { attempts = 3, timeoutMs = 90_000, headers = {}, label = "" } = opts;
  const cacheFile = path.join(CACHE_DIR, `${cacheKey(url)}.json`);

  if (!REFRESH) {
    try {
      const raw = await fs.readFile(cacheFile, "utf8");
      const cached = JSON.parse(raw) as { url: string; body: T };
      console.log(`  [cache] ${label || url.slice(0, 90)}`);
      return { ok: true, data: cached.body, fromCache: true, url };
    } catch {
      /* cache miss — fall through to the network */
    }
  }

  let lastReason = "unknown";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { accept: "application/json", "user-agent": "futuros-odisea/1.5 (colombia crisis suite)", ...headers },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const snippet = (await res.text().catch(() => "")).slice(0, 200);
        lastReason = `HTTP ${res.status} ${res.statusText}${snippet ? ` — ${snippet}` : ""}`;
        // 4xx is a permanent answer; don't burn retries on it.
        if (res.status >= 400 && res.status < 500 && res.status !== 429) break;
      } else {
        const body = (await res.json()) as T;
        await fs.mkdir(CACHE_DIR, { recursive: true });
        await fs.writeFile(cacheFile, JSON.stringify({ url, fetched_at: new Date().toISOString(), body }), "utf8");
        console.log(`  [live]  ${label || url.slice(0, 90)}`);
        return { ok: true, data: body, fromCache: false, url };
      }
    } catch (err) {
      lastReason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    }
    if (attempt < attempts) await new Promise((r) => setTimeout(r, 1500 * attempt));
  }
  console.warn(`  [DOWN]  ${label || url.slice(0, 90)} → ${lastReason}`);
  return { ok: false, reason: lastReason, url };
}

/* ─── Socrata (datos.gov.co) ─────────────────────────────────────────────── */

export const SOCRATA_HOST = "https://www.datos.gov.co";

/**
 * Query a datos.gov.co Socrata dataset with SoQL.
 *
 * Keyless: the portal allows anonymous reads at a throttled rate, which is
 * ample for the row counts here. `$limit` defaults to Socrata's max page.
 */
export async function socrata<T = Record<string, string>>(
  datasetId: string,
  params: Record<string, string>,
  label?: string,
): Promise<FetchResult<T[]>> {
  const qs = new URLSearchParams(params).toString();
  const url = `${SOCRATA_HOST}/resource/${datasetId}.json?${qs}`;
  return fetchJson<T[]>(url, { label: label ?? `socrata:${datasetId}` });
}

/**
 * Page through a Socrata dataset until exhausted or `max` rows are collected.
 *
 * Socrata caps a single response at 50k rows; the registries here (REPS,
 * school sites) exceed that for five departments, so paging is not optional.
 */
export async function socrataPaged<T = Record<string, string>>(
  datasetId: string,
  params: Record<string, string>,
  opts: { pageSize?: number; max?: number; label?: string } = {},
): Promise<FetchResult<T[]>> {
  const { pageSize = 20_000, max = 200_000, label } = opts;
  const out: T[] = [];
  for (let offset = 0; offset < max; offset += pageSize) {
    const page = await socrata<T>(
      datasetId,
      { ...params, $limit: String(pageSize), $offset: String(offset) },
      `${label ?? datasetId} +${offset}`,
    );
    if (!page.ok) return offset === 0 ? page : { ok: true, data: out, fromCache: false, url: page.url };
    out.push(...page.data);
    if (page.data.length < pageSize) break;
  }
  return { ok: true, data: out, fromCache: false, url: `${SOCRATA_HOST}/resource/${datasetId}.json` };
}

/** SoQL `in(...)` list with the quoting Socrata expects. */
export function soqlIn(values: string[]): string {
  return `(${values.map((v) => `'${v.replace(/'/g, "''")}'`).join(", ")})`;
}

/* ─── Baked output ───────────────────────────────────────────────────────── */

/**
 * The envelope every Colombia data file carries — the same one the fixtures
 * use (`ColombiaFixtureMeta` in `src/types/colombia.ts`), so a UI can swap a
 * fixture path for a real path and nothing else.
 *
 * `synthetic` is always `false` here. The real lane has no synthetic files; if
 * a source is unavailable the file is written with zero rows and a caveat, not
 * with invented ones.
 */
export interface RealFileMeta {
  synthetic: false;
  generated_at: string;
  source_note: string;
  count: number;
  citations: string[];
  /** How the rows were obtained on the run that produced this file. */
  ingest: IngestOutcome;
}

/**
 * What actually happened upstream, recorded next to the data.
 *
 * `live` — the query ran and returned rows for the intended window.
 * `live_empty` — the query ran and legitimately returned nothing. This is a
 *   real result and is baked as such; an empty emergency-procurement window is
 *   itself a finding.
 * `fallback_window` — the intended window returned nothing usable, so a
 *   comparable window was baked instead to prove the pipeline. Always paired
 *   with a MANIFEST caveat naming the substitution.
 * `manual_cited` — not an API at all: a figure transcribed from an official
 *   statement, carrying its citation.
 * `unavailable` — the source could not be reached. Zero rows, reason recorded.
 */
export type IngestStatus = "live" | "live_empty" | "fallback_window" | "manual_cited" | "unavailable";

export interface IngestOutcome {
  status: IngestStatus;
  /** Upstream endpoints actually called, for reproduction. */
  endpoints: string[];
  /** ISO timestamp of the retrieval this file's rows came from. */
  retrieved_at: string;
  /** Why the status is what it is. Feeds the MANIFEST caveat column. */
  note: string;
}

export type RealFile<K extends string, T> = RealFileMeta & Record<K, T[]>;

/** Fields that must not, by themselves, cause a rewrite. */
const VOLATILE = new Set(["generated_at", "retrieved_at"]);

function stripVolatile(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripVolatile);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (!VOLATILE.has(k)) out[k] = stripVolatile(v);
    }
    return out;
  }
  return value;
}

/**
 * Write a baked file under `public/data/colombia/real/`, idempotently.
 *
 * If the substantive content is unchanged from what is on disk, the existing
 * file is left exactly as it is — same bytes, same `generated_at`. That is what
 * makes "run the ingest twice, get an identical tree" true rather than
 * aspirational, and it means any diff in this directory is a real upstream
 * change worth reviewing. `--restamp` opts into refreshing the timestamps on an
 * unchanged file, to record a verification pass.
 */
export async function writeBaked<K extends string, T>(
  fileName: string,
  key: K,
  rows: T[],
  meta: Omit<RealFileMeta, "synthetic" | "generated_at" | "count">,
): Promise<{ written: boolean; path: string; count: number }> {
  const target = path.join(REAL_DIR, fileName);
  const next = {
    synthetic: false as const,
    generated_at: new Date().toISOString(),
    source_note: meta.source_note,
    count: rows.length,
    citations: meta.citations,
    ingest: meta.ingest,
    [key]: rows,
  } as RealFile<K, T>;

  let previous: unknown = null;
  try {
    previous = JSON.parse(await fs.readFile(target, "utf8"));
  } catch {
    /* first write */
  }

  if (previous && !RESTAMP) {
    const same = JSON.stringify(stripVolatile(previous)) === JSON.stringify(stripVolatile(next));
    if (same) {
      console.log(`  = ${fileName} unchanged (${rows.length} rows)`);
      return { written: false, path: target, count: rows.length };
    }
  }

  await fs.mkdir(REAL_DIR, { recursive: true });
  await fs.writeFile(target, serialize(next, key, rows), "utf8");
  console.log(`  → ${fileName} written (${rows.length} rows, ${meta.ingest.status})`);
  return { written: true, path: target, count: rows.length };
}

/**
 * Above this row count, rows are written one per line instead of fully indented.
 *
 * The registry files run to thousands of rows; indenting every field triples
 * them (schools.json: 3.1 MB → 1.4 MB). One row per line keeps `git diff`
 * line-addressable — a changed facility is still one changed line — while
 * dropping the payload the browser has to pull. The repo already minifies its
 * large baked files (`search-index.json`, `scores.json`); this is the same
 * trade with the diff readability kept.
 */
const COMPACT_ROWS_ABOVE = 500;

function serialize<K extends string, T>(payload: RealFile<K, T>, key: K, rows: T[]): string {
  if (rows.length <= COMPACT_ROWS_ABOVE) return `${JSON.stringify(payload, null, 2)}\n`;

  const { [key]: _rows, ...envelope } = payload as Record<string, unknown>;
  const head = JSON.stringify(envelope, null, 2).replace(/\n}$/, "");
  const body = rows.map((row) => `    ${JSON.stringify(row)}`).join(",\n");
  return `${head},\n  ${JSON.stringify(key)}: [\n${body}\n  ]\n}\n`;
}

/* ─── Citations ──────────────────────────────────────────────────────────── */

/** A source record backing a real figure. Mirrors `ColombiaCitation`. */
export interface RealCitation {
  id: string;
  source: string;
  title: string;
  url?: string;
  year: number;
  retrieved_at: string;
  note?: string;
  /** Licence/terms of the upstream dataset, as published by the source. */
  license?: string;
  /** Baked files this citation backs — the reverse index the checker uses. */
  covers?: string[];
}

/**
 * Merge citation records into `citations-real.json` by id.
 *
 * Merge rather than replace: ingest scripts run independently and in any order,
 * and each one owns only its own ids. Sorted output keeps the diff readable.
 */
export async function upsertCitations(entries: RealCitation[]): Promise<void> {
  let existing: RealCitation[] = [];
  let generatedAt = new Date().toISOString();
  try {
    const parsed = JSON.parse(await fs.readFile(CITATIONS_REAL, "utf8")) as {
      citations?: RealCitation[];
      generated_at?: string;
    };
    existing = parsed.citations ?? [];
    generatedAt = parsed.generated_at ?? generatedAt;
  } catch {
    /* first write */
  }

  const byId = new Map(existing.map((c) => [c.id, c]));
  for (const entry of entries) byId.set(entry.id, { ...byId.get(entry.id), ...entry });
  const citations = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));

  const next = {
    synthetic: false as const,
    generated_at: generatedAt,
    source_note:
      "Fuentes primarias de los archivos bajo public/data/colombia/real/. Cada entrada corresponde a una API pública consultada por scripts/colombia/ingest-*.ts. No editar a mano: lo escriben los scripts de ingesta.",
    count: citations.length,
    citations,
  };

  // Same idempotence rule as the baked files: only rewrite on real change.
  let previous: unknown = null;
  try {
    previous = JSON.parse(await fs.readFile(CITATIONS_REAL, "utf8"));
  } catch {
    /* first write */
  }
  if (previous && !RESTAMP && JSON.stringify(stripVolatile(previous)) === JSON.stringify(stripVolatile(next))) {
    console.log(`  = citations-real.json unchanged (${citations.length} entries)`);
    return;
  }
  next.generated_at = new Date().toISOString();
  await fs.writeFile(CITATIONS_REAL, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  console.log(`  → citations-real.json (${citations.length} entries)`);
}

/* ─── Small helpers ──────────────────────────────────────────────────────── */

/** Socrata returns every column as a string; parse to a number or `null`. */
export function num(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** Title-case a SHOUTED registry name without mangling its accents. */
export function titleCase(value: string): string {
  return value
    .toLocaleLowerCase("es-CO")
    .replace(/(^|[\s(/-])([\p{L}])/gu, (_m, sep: string, ch: string) => sep + ch.toLocaleUpperCase("es-CO"));
}

/** Great-circle distance in km, used for epicenter proximity. */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return Math.round(2 * R * Math.asin(Math.sqrt(h)) * 10) / 10;
}
