// Tiny markdown renderer — no dependency. Handles: h2, h3, paragraphs,
// unordered lists, ordered lists, bold/italic/code inline. Sufficient for
// the proposal body shape we author. Not a general-purpose Markdown engine.

import { Fragment, useMemo, type ReactNode } from "react";

interface MarkdownLiteProps {
  source: string;
  className?: string;
}

function renderInline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > lastIdx) out.push(<Fragment key={`${keyBase}-t-${idx++}`}>{text.slice(lastIdx, m.index)}</Fragment>);
    const tok = m[0];
    if (tok.startsWith("**")) {
      out.push(<strong key={`${keyBase}-b-${idx++}`}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith("`")) {
      out.push(
        <code
          key={`${keyBase}-c-${idx++}`}
          className="font-mono text-[0.85em] px-1 py-0.5 rounded bg-[var(--paper-2)] border border-[var(--hairline)]"
        >
          {tok.slice(1, -1)}
        </code>,
      );
    } else {
      out.push(<em key={`${keyBase}-i-${idx++}`}>{tok.slice(1, -1)}</em>);
    }
    lastIdx = m.index + tok.length;
  }
  if (lastIdx < text.length) out.push(<Fragment key={`${keyBase}-rest`}>{text.slice(lastIdx)}</Fragment>);
  return out;
}

export function MarkdownLite({ source, className = "" }: MarkdownLiteProps) {
  const blocks = useMemo(() => {
    const lines = source.replace(/\r\n/g, "\n").split("\n");
    const out: ReactNode[] = [];
    let i = 0;
    let para: string[] = [];
    let key = 0;

    const flushPara = () => {
      if (para.length === 0) return;
      const text = para.join(" ").trim();
      if (text) {
        out.push(
          <p key={`p-${key++}`} className="text-[var(--ink)] text-[14px] leading-7 mb-3">
            {renderInline(text, `p-${key}`)}
          </p>,
        );
      }
      para = [];
    };

    while (i < lines.length) {
      const line = lines[i];
      if (/^\s*$/.test(line)) {
        flushPara();
        i++;
        continue;
      }
      if (line.startsWith("## ")) {
        flushPara();
        out.push(
          <h2
            key={`h2-${key++}`}
            className="font-mono text-[12px] uppercase tracking-[0.2em] text-[var(--accent)] mt-7 mb-3"
          >
            {line.slice(3).trim()}
          </h2>,
        );
        i++;
        continue;
      }
      if (line.startsWith("### ")) {
        flushPara();
        out.push(
          <h3 key={`h3-${key++}`} className="text-[15px] text-[var(--ink)] font-medium mt-5 mb-2">
            {line.slice(4).trim()}
          </h3>,
        );
        i++;
        continue;
      }
      if (/^\s*[-*]\s+/.test(line)) {
        flushPara();
        const items: string[] = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
          i++;
        }
        out.push(
          <ul key={`ul-${key++}`} className="list-disc pl-5 mb-4 space-y-1.5 text-[14px] leading-6 text-[var(--ink)]">
            {items.map((it, k) => (
              <li key={k}>{renderInline(it, `li-${k}`)}</li>
            ))}
          </ul>,
        );
        continue;
      }
      if (/^\s*\d+\.\s+/.test(line)) {
        flushPara();
        const items: string[] = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
          i++;
        }
        out.push(
          <ol
            key={`ol-${key++}`}
            className="list-decimal pl-5 mb-4 space-y-1.5 text-[14px] leading-6 text-[var(--ink)]"
          >
            {items.map((it, k) => (
              <li key={k}>{renderInline(it, `oli-${k}`)}</li>
            ))}
          </ol>,
        );
        continue;
      }
      para.push(line);
      i++;
    }
    flushPara();
    return out;
  }, [source]);

  return <div className={className}>{blocks}</div>;
}
