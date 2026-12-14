/**
 * Client-side law-name detection for chat prose/tables.
 *
 * When the model names a law in text but omits [[cite:id]], underline the
 * phrase if it matches an alias of a regulation instrument already present in
 * this turn's citation payload (honesty: never invent links to instruments the
 * answer did not ground).
 */

import { lawIsoFromCitationId } from "@/components/chat/ChatLaws";

export type LawCiteSpan =
  | { kind: "text"; text: string }
  | { kind: "law"; id: string; claim: string };

export interface LawCitationRef {
  id: string;
  title?: string;
}

export interface LawAlias {
  id: string;
  /** Case-insensitive match string — longest aliases win. */
  needle: string;
}

const ACRONYM_RE = /\(([A-Z][A-Z0-9]{2,12})\)/g;
const LEY_NUM_RE = /(?:Ley|Lei|Decreto|Resolución|Resolucao)\s+N[°º]?\s*[\d./-]+/gi;
const CONPES_RE = /CONPES\s+\d+/gi;

/** Extract searchable aliases from a regulation instrument citation record. */
export function lawAliasesFromCitation(cite: LawCitationRef): LawAlias[] {
  if (!lawIsoFromCitationId(cite.id)) return [];
  const title = cite.title?.trim() ?? "";
  if (!title) return [];

  const out: LawAlias[] = [];
  const seen = new Set<string>();
  const push = (needle: string) => {
    const n = needle.trim();
    if (n.length < 3 || seen.has(n.toLowerCase())) return;
    seen.add(n.toLowerCase());
    out.push({ id: cite.id, needle: n });
  };

  push(title);

  for (const m of title.matchAll(ACRONYM_RE)) push(m[1]);

  for (const m of title.matchAll(LEY_NUM_RE)) push(m[0]);
  for (const m of title.matchAll(CONPES_RE)) push(m[0]);

  // Title before parenthetical: "LGPD (Lei …)" → also match bare LGPD at word edge
  const beforeParen = title.split("(")[0]?.trim();
  if (beforeParen && beforeParen.length <= 24) push(beforeParen);

  // Slug tail acronyms: BRA-…-lgpd-… → LGPD
  const slug = cite.id.split("-").pop() ?? "";
  if (/^[a-z]{2,12}$/i.test(slug) && slug.length >= 3) push(slug.toUpperCase());

  return out;
}

/** Build longest-first alias list for one turn's law citations. */
export function buildLawAliasIndex(citations: readonly LawCitationRef[]): LawAlias[] {
  const all: LawAlias[] = [];
  for (const c of citations) all.push(...lawAliasesFromCitation(c));
  return all.sort((a, b) => b.needle.length - a.needle.length);
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Split plain text into text / law-cite spans using grounded aliases only. */
export function attachLawSpans(text: string, aliases: readonly LawAlias[]): LawCiteSpan[] {
  if (!text || !aliases.length) return [{ kind: "text", text }];

  const parts: LawCiteSpan[] = [];
  let i = 0;
  while (i < text.length) {
    let best: { start: number; end: number; id: string; claim: string } | null = null;
    for (const a of aliases) {
      const re = new RegExp(`(?<![\\w/])${escapeRe(a.needle)}(?![\\w/])`, "i");
      re.lastIndex = i;
      const m = re.exec(text);
      if (!m || m.index < i) continue;
      const start = m.index;
      const end = start + m[0].length;
      if (!best || end - start > best.end - best.start || (end - start === best.end - best.start && start < best.start)) {
        best = { start, end, id: a.id, claim: m[0] };
      }
    }
    if (!best) {
      parts.push({ kind: "text", text: text.slice(i) });
      break;
    }
    if (best.start > i) parts.push({ kind: "text", text: text.slice(i, best.start) });
    parts.push({ kind: "law", id: best.id, claim: best.claim });
    i = best.end;
  }
  return parts;
}
