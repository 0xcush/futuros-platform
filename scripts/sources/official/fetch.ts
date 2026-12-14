/**
 * First-party fetch + on-disk cache for official HTML/PDF bytes.
 * No Firecrawl dependency. Optional insecure TLS for broken .gob certs.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
export const OFFICIAL_CACHE_DIR = path.join(ROOT, ".cache", "official-docs");

const UA = "FuturosOfficialDocs/1.0 (+https://futuros.lat; research corpus; respect robots)";

export interface FetchOptions {
  insecure_tls?: boolean;
  /** Skip network if cache younger than this (ms). Default 6h. */
  max_age_ms?: number;
  /** Force re-download. */
  force?: boolean;
  timeout_ms?: number;
}

export interface CachedFetch {
  path: string;
  bytes: Buffer;
  from_cache: boolean;
  url: string;
  fetched_at: string;
}

function cacheKey(url: string): string {
  return createHash("sha256").update(url).digest("hex").slice(0, 24);
}

function metaPath(key: string): string {
  return path.join(OFFICIAL_CACHE_DIR, `${key}.meta.json`);
}

function bodyPath(key: string, url: string): string {
  const ext = guessExt(url);
  return path.join(OFFICIAL_CACHE_DIR, `${key}${ext}`);
}

function guessExt(url: string): string {
  const u = url.split("?")[0]!.toLowerCase();
  if (u.endsWith(".pdf")) return ".pdf";
  if (u.endsWith(".xlsx") || u.endsWith(".xls")) return ".xlsx";
  if (u.endsWith(".csv")) return ".csv";
  if (u.endsWith(".json")) return ".json";
  return ".html";
}

export async function fetchOfficial(url: string, opts: FetchOptions = {}): Promise<CachedFetch> {
  mkdirSync(OFFICIAL_CACHE_DIR, { recursive: true });
  const key = cacheKey(url);
  const body = bodyPath(key, url);
  const meta = metaPath(key);
  const maxAge = opts.max_age_ms ?? 6 * 60 * 60 * 1000;

  if (!opts.force && existsSync(body) && existsSync(meta)) {
    try {
      const m = JSON.parse(readFileSync(meta, "utf8")) as { fetched_at: string; url: string };
      const age = Date.now() - new Date(m.fetched_at).getTime();
      if (Number.isFinite(age) && age >= 0 && age < maxAge) {
        return {
          path: body,
          bytes: readFileSync(body),
          from_cache: true,
          url,
          fetched_at: m.fetched_at,
        };
      }
    } catch {
      /* re-fetch */
    }
  }

  const timeout = opts.timeout_ms ?? 120_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "user-agent": UA, accept: "*/*" },
      // Bun / undici: reject unauthorized can be toggled via env for insecure hosts
      ...(opts.insecure_tls ? ({ tls: { rejectUnauthorized: false } } as RequestInit) : {}),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    const ab = await res.arrayBuffer();
    const buf = Buffer.from(ab);
    const fetched_at = new Date().toISOString();
    writeFileSync(body, buf);
    writeFileSync(meta, JSON.stringify({ url, fetched_at, bytes: buf.length }, null, 2));
    return { path: body, bytes: buf, from_cache: false, url, fetched_at };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Shell-out curl fallback when undici TLS options are insufficient
 * (e.g. expired CUB certs). Only used when insecure_tls=true.
 */
export async function fetchOfficialCurl(url: string, opts: FetchOptions = {}): Promise<CachedFetch> {
  mkdirSync(OFFICIAL_CACHE_DIR, { recursive: true });
  const key = cacheKey(url);
  const body = bodyPath(key, url);
  const meta = metaPath(key);
  const { spawnSync } = await import("node:child_process");
  const args = ["-fsSL", "-A", UA, "--max-time", String(Math.ceil((opts.timeout_ms ?? 60_000) / 1000)), "-o", body];
  if (opts.insecure_tls) args.push("-k");
  args.push(url);
  const r = spawnSync("curl", args, { encoding: "utf8" });
  if (r.status !== 0) {
    throw new Error(`curl failed (${r.status}): ${r.stderr || r.stdout || "no output"}`);
  }
  const buf = readFileSync(body);
  const fetched_at = new Date().toISOString();
  writeFileSync(meta, JSON.stringify({ url, fetched_at, bytes: buf.length, via: "curl" }, null, 2));
  return { path: body, bytes: buf, from_cache: false, url, fetched_at };
}
