/** Shared markdown helpers for the research library (bake + /biblioteca). */

export function stripFrontmatter(raw: string): string {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!text.startsWith("---\n")) return text;
  const end = text.indexOf("\n---", 3);
  if (end < 0) return text;
  const after = text.slice(end + 4);
  return after.replace(/^\n+/, "");
}

/** Heading id used by the document TOC. Matches ChatMarkdown heading order. */
export function slugifyHeading(text: string): string {
  const s = text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return s || "seccion";
}

export interface ResearchHeading {
  id: string;
  text: string;
  level: number;
}

export function extractMarkdownHeadings(markdown: string): ResearchHeading[] {
  const body = stripFrontmatter(markdown);
  const seen = new Map<string, number>();
  const out: ResearchHeading[] = [];
  for (const line of body.split("\n")) {
    const m = /^(#{1,3})\s+(.+)$/.exec(line);
    if (!m) continue;
    const text = m[2].replace(/[*`]/g, "").trim();
    if (!text) continue;
    let id = slugifyHeading(text);
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    if (n > 1) id = `${id}-${n}`;
    out.push({ id, text, level: m[1].length });
  }
  return out;
}

/** Drop the leading H1 so the page title is not repeated in the body. */
export function stripLeadingH1(markdown: string): string {
  return markdown.replace(/^#\s+[^\n]+\n+/, "");
}
