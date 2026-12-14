#!/usr/bin/env bun
/**
 * bake-research-library.ts — index + per-document JSON for /biblioteca.
 *
 * Reads long-form markdown under research/** and outputs/briefings/*.md
 * (skip a folder if it does not exist yet). Writes:
 *
 *   public/data/research-library.json   index (no markdown)
 *   public/research/<slug>.json         metadata + full markdown
 *
 * No network. No LLM. Metrics are counted from the file itself. Source of
 * truth stays the markdown; these JSON files are bake output and are gitignored.
 *
 * Usage: bun run scripts/bake-research-library.ts
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { COUNTRIES } from "../src/data/geographies";
import { stripFrontmatter } from "../src/lib/research-markdown";
import type {
  ResearchDocument,
  ResearchIndexEntry,
  ResearchLibraryIndex,
  ResearchTipo,
} from "../src/types/research-library";

const ROOT = new URL("..", import.meta.url).pathname;

const SOURCES: { dir: string; tipo: ResearchTipo }[] = [
  { dir: "research/sectors", tipo: "sector" },
  { dir: "research/countries", tipo: "pais" },
  { dir: "research/peer-initiatives", tipo: "par" },
  { dir: "research/instruments", tipo: "instrumento" },
  { dir: "research/methods", tipo: "metodo" },
  { dir: "research/territories", tipo: "territorio" },
  { dir: "research/risks", tipo: "riesgo" },
  { dir: "outputs/briefings", tipo: "briefing" },
];

const DOI_RE = /10\.\d{4,}\/\S+/g;
const URL_RE = /https?:\/\/[^\s)\]>'"<>]+/gi;
const TABLE_SEP = /^\s*\|?\s*:?-{3,}/;

const RESUMEN_MAX = 320;

export interface CountryNameRow {
  iso3: string;
  names: string[];
}

export function countryNameRowsFrom(
  countries: readonly {
    iso3: string;
    name: string;
    name_en?: string;
    name_pt?: string;
    shortName?: string;
    shortName_en?: string;
    shortName_pt?: string;
  }[],
): CountryNameRow[] {
  return countries.map((c) => {
    const names = [
      c.name,
      c.name_en,
      c.name_pt,
      c.shortName,
      c.shortName_en,
      c.shortName_pt,
    ].filter((n): n is string => typeof n === "string" && n.trim().length > 1);
    const uniq = [...new Set(names)].sort((a, b) => b.length - a.length);
    return { iso3: c.iso3, names: uniq };
  });
}

export function slugFromFilename(filename: string): string {
  const base = filename.replace(/\.md$/i, "");
  return base.replace(/^\d{4}-\d{2}-\d{2}-/, "") || base;
}

export function dateFromFilename(filename: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(filename);
  return m ? m[1] : null;
}

function unquote(v: string): string {
  const t = v.trim();
  if (
    (t.startsWith('"') && t.endsWith('"') && t.length >= 2) ||
    (t.startsWith("'") && t.endsWith("'") && t.length >= 2)
  ) {
    return t.slice(1, -1);
  }
  return t;
}

function parseYamlValue(raw: string): unknown {
  const t = raw.trim();
  if (!t) return "";
  if (t.startsWith("[") && t.endsWith("]")) {
    try {
      return JSON.parse(t.replace(/'/g, '"'));
    } catch {
      return unquote(t);
    }
  }
  if (t === "true") return true;
  if (t === "false") return false;
  return unquote(t);
}

export function parseFrontmatter(raw: string): { fields: Record<string, unknown>; body: string } {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!text.startsWith("---\n")) return { fields: {}, body: text };
  const end = text.indexOf("\n---", 3);
  if (end < 0) return { fields: {}, body: text };
  const yaml = text.slice(4, end);
  let body = text.slice(end + 4);
  body = body.replace(/^\n+/, "");
  const fields: Record<string, unknown> = {};
  for (const line of yaml.split("\n")) {
    const m = /^([A-Za-z0-9_]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    fields[m[1]] = parseYamlValue(m[2]);
  }
  return { fields, body };
}

function isProseLine(t: string): boolean {
  if (!t) return false;
  if (/^#{1,6}\s/.test(t)) return false;
  if (/^[-_*]{3,}$/.test(t)) return false;
  if (/^\|/.test(t)) return false;
  if (/^```/.test(t)) return false;
  if (/^[-*+]\s/.test(t)) return false;
  if (/^\d+\.\s/.test(t)) return false;
  if (/^>/.test(t)) return false;
  return true;
}

export function clipResumen(text: string, max = RESUMEN_MAX): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  const kept = (sp > Math.floor(max * 0.6) ? cut.slice(0, sp) : cut).replace(/[.,;:]$/, "");
  return `${kept}…`;
}

export function firstParagraph(body: string): string {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  while (i < lines.length) {
    const t = lines[i].trim();
    if (!isProseLine(t)) {
      i++;
      continue;
    }
    const parts = [t];
    i++;
    while (i < lines.length) {
      const n = lines[i].trim();
      if (!n) break;
      if (!isProseLine(n)) break;
      parts.push(n);
      i++;
    }
    return clipResumen(parts.join(" "));
  }
  return "";
}

export function titleFrom(fields: Record<string, unknown>, body: string, fallback: string): string {
  const fm = fields.title;
  if (typeof fm === "string" && fm.trim()) return fm.trim();
  const m = /^#\s+(.+)$/m.exec(body);
  if (m) return m[1].replace(/[*`]/g, "").trim();
  return fallback;
}

export function dateFrom(fields: Record<string, unknown>, filename: string): string {
  const fm = fields.date;
  if (typeof fm === "string") {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(fm.trim());
    if (m) return m[1];
  }
  return dateFromFilename(filename) ?? "1970-01-01";
}

function stripTrailingPunct(s: string): string {
  return s.replace(/[.,;:`'"”)\]}>]+$/g, "");
}

export function uniqueUrls(text: string): string[] {
  const found = text.match(URL_RE) ?? [];
  const set = new Set<string>();
  for (const u of found) {
    const clean = stripTrailingPunct(u);
    if (clean.startsWith("http://") || clean.startsWith("https://")) set.add(clean);
  }
  return [...set].sort();
}

export function uniqueDois(text: string): string[] {
  const found = text.match(DOI_RE) ?? [];
  const set = new Set<string>();
  for (const d of found) {
    const clean = stripTrailingPunct(d);
    if (/^10\.\d{4,}\/\S+$/.test(clean)) set.add(clean);
  }
  return [...set].sort();
}

export function countTableRows(body: string): number {
  let n = 0;
  for (const line of body.split("\n")) {
    const t = line.trim();
    if (!t.startsWith("|")) continue;
    if (TABLE_SEP.test(t)) continue;
    n++;
  }
  return n;
}

export function wordCount(body: string): number {
  return body.trim().split(/\s+/).filter(Boolean).length;
}

export function detectCountries(text: string, rows: CountryNameRow[]): string[] {
  const hit = new Set<string>();
  for (const row of rows) {
    if (new RegExp(`(?<![A-Za-z0-9])${row.iso3}(?![A-Za-z0-9])`).test(text)) {
      hit.add(row.iso3);
      continue;
    }
    for (const name of row.names) {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "iu");
      if (re.test(text)) {
        hit.add(row.iso3);
        break;
      }
    }
  }
  return [...hit].sort();
}

function asStringArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((s) => s.trim());
  if (typeof v === "string" && v.trim()) return [v.trim()];
  return [];
}

export function etiquetasFrom(fields: Record<string, unknown>): string[] {
  const out: string[] = [];
  const push = (s: string) => {
    const t = s.trim();
    if (t && !out.includes(t)) out.push(t);
  };
  if (typeof fields.type === "string") push(fields.type);
  if (typeof fields.status === "string") push(fields.status);
  if (typeof fields.anillo === "string") push(`anillo-${fields.anillo}`);
  for (const p of asStringArray(fields.related_pillars)) push(`pilar-${p}`);
  for (const t of asStringArray(fields.tags)) push(t);
  return out;
}

export function paisesFrom(fields: Record<string, unknown>, text: string, rows: CountryNameRow[]): string[] {
  const fromFm = new Set<string>();
  for (const key of ["iso3", "country"] as const) {
    const v = fields[key];
    if (typeof v === "string") {
      const up = v.trim().toUpperCase();
      if (/^[A-Z]{3}$/.test(up) && rows.some((r) => r.iso3 === up)) fromFm.add(up);
    }
  }
  for (const iso of detectCountries(text, rows)) fromFm.add(iso);
  return [...fromFm].sort();
}

export function buildEntry(args: {
  relPath: string;
  filename: string;
  raw: string;
  tipo: ResearchTipo;
  rows: CountryNameRow[];
  slug: string;
}): ResearchDocument {
  const { fields, body } = parseFrontmatter(args.raw);
  const titulo = titleFrom(fields, body, args.slug);
  return {
    slug: args.slug,
    path: args.relPath.replace(/\\/g, "/"),
    titulo,
    fecha: dateFrom(fields, args.filename),
    tipo: args.tipo,
    resumen: firstParagraph(body),
    palabras: wordCount(body),
    fuentes: uniqueUrls(args.raw).length,
    dois: uniqueDois(args.raw).length,
    tablas: countTableRows(body),
    tiene_anexo_verificacion: body.includes("## Anexo de verificación"),
    tiene_revision_pares: body.includes("## Revisión de pares"),
    tiene_falsadores: body.includes("Qué falsaría"),
    paises: paisesFrom(fields, args.raw, args.rows),
    etiquetas: etiquetasFrom(fields),
    markdown: args.raw.replace(/\r\n/g, "\n"),
  };
}

function listMarkdown(absDir: string): string[] {
  if (!existsSync(absDir)) return [];
  return readdirSync(absDir)
    .filter((f) => f.endsWith(".md") && !f.startsWith(".") && f.toUpperCase() !== "CLAUDE.md")
    .sort();
}

function indexEntry(doc: ResearchDocument): ResearchIndexEntry {
  const { markdown: _md, ...rest } = doc;
  return rest;
}

export function bakeResearchLibrary(root = ROOT): { count: number; skipped: string[] } {
  const rows = countryNameRowsFrom(COUNTRIES);
  const skipped: string[] = [];
  const docs: ResearchDocument[] = [];
  const used = new Map<string, string>();

  for (const src of SOURCES) {
    const abs = join(root, src.dir);
    if (!existsSync(abs)) {
      skipped.push(src.dir);
      continue;
    }
    for (const filename of listMarkdown(abs)) {
      const relPath = `${src.dir}/${filename}`;
      const raw = readFileSync(join(abs, filename), "utf8");
      let slug = slugFromFilename(filename);
      const owner = used.get(slug);
      if (owner && owner !== relPath) slug = `${src.tipo}-${slug}`;
      used.set(slug, relPath);
      docs.push(
        buildEntry({
          relPath,
          filename,
          raw,
          tipo: src.tipo,
          rows,
          slug,
        }),
      );
    }
  }

  docs.sort((a, b) => b.fecha.localeCompare(a.fecha) || a.slug.localeCompare(b.slug));

  const docsOut = join(root, "public", "research");
  const indexOut = join(root, "public", "data", "research-library.json");
  // Clear only this bake's own output. A recursive wipe would also delete
  // public/research/pdf/, the versioned typeset papers, which Vite copies into
  // dist — they would 404 in production while existing happily in git.
  mkdirSync(docsOut, { recursive: true });
  for (const stale of readdirSync(docsOut, { withFileTypes: true })) {
    if (stale.isFile() && stale.name.endsWith(".json")) rmSync(join(docsOut, stale.name), { force: true });
  }
  mkdirSync(join(root, "public", "data"), { recursive: true });

  for (const doc of docs) {
    writeFileSync(join(docsOut, `${doc.slug}.json`), `${JSON.stringify(doc)}\n`);
  }

  const index: ResearchLibraryIndex = {
    count: docs.length,
    documents: docs.map(indexEntry),
  };
  writeFileSync(indexOut, `${JSON.stringify(index, null, 2)}\n`);
  return { count: docs.length, skipped };
}

if (import.meta.main) {
  const r = bakeResearchLibrary();
  const skip = r.skipped.length ? ` skipped=${r.skipped.join(",")}` : "";
  console.log(`[bake-research-library] wrote ${r.count} documents → public/data/research-library.json + public/research/${skip}`);
}
