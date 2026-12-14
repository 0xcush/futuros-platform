/**
 * xlsx.ts — minimal, dependency-free reader for the national-statistics anexos
 * (DANE, INEC, INE, central banks) that publish their real series only as Excel
 * or zipped Excel.
 *
 * No SheetJS: an .xlsx is a zip of XML, so we shell out to `unzip -p` (present on
 * macOS/Linux; ingestion runs locally / in the daemon, never in the Vercel build)
 * and parse the worksheet + sharedStrings XML directly. This is good enough for
 * the flat, labelled tables these offices publish — not a general Office parser.
 *
 * Honesty contract (shared with scripts/sources/*): a dead URL or unreadable file
 * yields [] / null, never a throw and never a fabricated cell.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BROWSER_UA, fetchText, sha1 } from "./lib";

/** Download a binary file (browser UA, follow redirects) to a temp path. null on failure.
 *  `timeoutMs` is optional so existing callers keep their current behavior; a
 *  caller that can hang a refresh (the UN Tourism xlsx) must pass one. */
export async function downloadTemp(url: string, ext = "bin", timeoutMs?: number): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": BROWSER_UA },
      redirect: "follow",
      ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
    } as any);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength < 100) return null; // empty / error page, not a real file
    const p = path.join(tmpdir(), `futuros-${sha1(url)}.${ext}`);
    writeFileSync(p, buf);
    return p;
  } catch { return null; }
}

/** Extract one member of a zip/xlsx to a UTF-8 string. null if absent/unreadable. */
export function unzipMember(file: string, member: string): string | null {
  try { return execFileSync("unzip", ["-p", file, member], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }); }
  catch { return null; }
}

/** Extract one member of a zip to a temp FILE (for the nested zip-of-xlsx case). */
export function unzipMemberToTemp(file: string, member: string, ext = "xlsx"): string | null {
  try {
    const buf = execFileSync("unzip", ["-p", file, member], { maxBuffer: 512 * 1024 * 1024 });
    if (!buf || buf.length < 100) return null;
    const p = path.join(tmpdir(), `futuros-${sha1(file + member)}.${ext}`);
    writeFileSync(p, buf);
    return p;
  } catch { return null; }
}

/** List member paths inside a zip/xlsx (for discovering an inner xlsx by pattern). */
export function zipList(file: string): string[] {
  try {
    const out = execFileSync("unzip", ["-Z1", file], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    return out.split(/\r?\n/).filter(Boolean);
  } catch { return []; }
}

function xmlDecode(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");
}

/** "B17" → 1 (zero-based column index). */
function colIndex(ref: string): number {
  const m = ref.match(/^([A-Z]+)/); if (!m) return -1;
  let n = 0; for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Resolve a worksheet's part path from its visible name (name → r:id → Target). */
function sheetTargetPath(file: string, sheetName: string): string | null {
  const wb = unzipMember(file, "xl/workbook.xml");
  const rels = unzipMember(file, "xl/_rels/workbook.xml.rels");
  if (!wb || !rels) return null;
  let rid = "";
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const tag = m[0];
    const nm = tag.match(/\bname="([^"]*)"/); const id = tag.match(/r:id="([^"]*)"/);
    if (nm && id && xmlDecode(nm[1]) === sheetName) { rid = id[1]; break; }
  }
  if (!rid) return null;
  const tgt = rels.match(new RegExp(`Id="${rid}"[^>]*?Target="([^"]*)"`)) ||
              rels.match(new RegExp(`Target="([^"]*)"[^>]*?Id="${rid}"`));
  if (!tgt) return null;
  let t = tgt[1].replace(/^\//, "").replace(/^\.\.\//, "");
  if (!t.startsWith("xl/")) t = "xl/" + t;
  return t;
}

/** Visible sheet names, in workbook order. */
export function xlsxSheetNames(file: string): string[] {
  const wb = unzipMember(file, "xl/workbook.xml");
  if (!wb) return [];
  return [...wb.matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map((m) => xmlDecode(m[1]));
}

/** Read a worksheet (by visible name) into a row-major grid of string cells. */
export function xlsxSheet(file: string, sheetName: string): string[][] {
  const target = sheetTargetPath(file, sheetName);
  if (!target) return [];
  const xml = unzipMember(file, target);
  if (!xml) return [];
  const ss: string[] = [];
  const ssx = unzipMember(file, "xl/sharedStrings.xml");
  if (ssx) for (const si of ssx.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    let s = ""; for (const t of si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)) s += t[1];
    ss.push(xmlDecode(s));
  }
  const grid: string[][] = [];
  for (const rowM of xml.matchAll(/<row\b[^>]*\br="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const r = parseInt(rowM[1], 10) - 1;
    const cells: string[] = grid[r] || (grid[r] = []);
    for (const cM of rowM[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cM[1]; const body = cM[2] ?? "";
      const refM = attrs.match(/\br="([A-Z]+\d+)"/);
      const ci = refM ? colIndex(refM[1]) : cells.length;
      const t = (attrs.match(/\bt="([^"]+)"/) || [])[1] || "n";
      let val = "";
      if (t === "s") { const v = body.match(/<v>([\s\S]*?)<\/v>/); if (v) val = ss[parseInt(v[1], 10)] ?? ""; }
      else if (t === "inlineStr" || t === "str") {
        const it = body.match(/<t[^>]*>([\s\S]*?)<\/t>/); const vv = body.match(/<v>([\s\S]*?)<\/v>/);
        val = xmlDecode(it ? it[1] : (vv ? vv[1] : ""));
      } else { const v = body.match(/<v>([\s\S]*?)<\/v>/); if (v) val = v[1]; }
      if (ci >= 0) cells[ci] = val;
    }
  }
  return grid;
}

// ── grid helpers ─────────────────────────────────────────────────────────────
const YEAR_RE = /(?:19|20)\d{2}/;

/** Row index whose first (or `col`-th) cell exactly equals `label` (case-insensitive). */
export function findRowByLabel(grid: string[][], label: string, col = 0): number {
  const want = label.trim().toLowerCase();
  for (let r = 0; r < grid.length; r++) if ((grid[r]?.[col] ?? "").trim().toLowerCase() === want) return r;
  return -1;
}

/** Nearest row above `before` holding ≥minYears year-like cells (the header row). */
export function yearHeaderAbove(grid: string[][], before: number, minYears = 3): number {
  for (let r = before - 1; r >= 0; r--) {
    const n = (grid[r] ?? []).filter((c) => YEAR_RE.test(String(c))).length;
    if (n >= minYears) return r;
  }
  return -1;
}

/** Zip a year-header row against a data row → sorted {year,value}[] (parses "2017*" too). */
export function pairYears(years: string[] = [], vals: string[] = []): Array<{ year: number; value: number }> {
  const out: Array<{ year: number; value: number }> = [];
  const n = Math.max(years.length, vals.length);
  for (let c = 0; c < n; c++) {
    const ym = String(years[c] ?? "").match(YEAR_RE);
    if (!ym) continue;
    const v = parseFloat(String(vals[c] ?? "").replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(v)) continue;
    out.push({ year: parseInt(ym[0], 10), value: v });
  }
  out.sort((a, b) => a.year - b.year);
  return out;
}

/** Discover the current file URL by grepping a landing page for an href matching `pat`. */
export async function discoverHref(landing: string, pat: RegExp, base?: string): Promise<string | null> {
  const html = await fetchText(landing, { ua: BROWSER_UA, timeoutMs: 60_000 });
  if (!html) return null;
  const origin = base ?? new URL(landing).origin;
  for (const m of html.matchAll(/href="([^"]+\.(?:xlsx|xls|zip|pdf))"/gi)) {
    const href = m[1];
    if (!pat.test(href)) continue;
    if (/^https?:\/\//i.test(href)) return href;
    return origin + (href.startsWith("/") ? href : "/" + href);
  }
  return null;
}
