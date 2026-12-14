import type { ReactNode } from "react";

/**
 * Inline highlighter — wraps numbers, percentages, currency, durations, and
 * physical units in an accent-colored span so quantitative facts stand out.
 * Regex-only by design: no Markdown parsing, no allocation when no match.
 */
export function highlightFacts(text: string): ReactNode {
  if (!text) return text;
  const re = /(\d{1,3}(?:[.,]\d+)?\s?%|US\$\s?\d[\d.,]*\s?(?:M|B|K|millones?|mil|mn|bn)?|\$\s?\d[\d.,]*\s?(?:M|B|K)?|\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?|\b\d{4}\b|\b\d+(?:[.,]\d+)?\s?(?:x|×|h|hrs?|días?|meses|años?|MW|GW|kWh|MWh|km|m²|ha)\b)/gi;
  const parts: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(
      <span key={`${m.index}-${m[0]}`} className="font-mono text-[var(--accent-2)] tabular-nums">
        {m[0]}
      </span>,
    );
    last = m.index + m[0].length;
  }
  if (last === 0) return text;
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}
