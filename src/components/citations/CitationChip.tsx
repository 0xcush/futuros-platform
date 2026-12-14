import { type ReactNode } from "react";
import { CiteRef } from "./CiteRef";
import { attachCiteSpans } from "../../lib/cite-claim";
import { createInlineScanner, stripInlineMarkdown, type InlineSeg } from "../../lib/inline-emphasis";

/**
 * Wrap a figure or phrase so THE TEXT ITSELF is the citation — a light
 * underline, never a `[SOURCE]` chip. Hover / focus / tap shows the same
 * provenance card `<CiteRef/>` always used. `short` is a no-op kept so the
 * existing call sites typecheck while they pass the body as children.
 */
export function CitationChip({
  id,
  ids,
  strict,
  children,
}: {
  id: string;
  ids?: string[];
  short?: boolean;
  strict?: boolean;
  children: ReactNode;
}) {
  const figure = typeof children === "string" ? { value: children } : undefined;
  return (
    <CiteRef id={id} ids={ids} strict={strict} figure={figure}>
      {children}
    </CiteRef>
  );
}

/**
 * Render markdown-ish prose with inline `[[cite:ID]]` tokens attached to the
 * preceding stat (underlined). There is no chip fallback — a token with
 * nothing to attach is dropped so `[CEPAL]` never reappears.
 *
 * The single implementation for every cited-prose surface: citation chips,
 * country history, state history. Emphasis goes through the shared scanner
 * (`lib/inline-emphasis`), whose state survives the span boundaries the cite
 * tokens introduce — so a `**` that opens before a cited figure and closes
 * after it styles the figure instead of printing asterisks around it.
 */
export function MarkdownWithCitations({ source, strict }: { source: string; strict?: boolean }) {
  const parts = attachCiteSpans(source);
  const scanner = createInlineScanner();
  const lead = (i: number): string => {
    const p = parts[i];
    return !p ? "" : (p.kind === "text" ? p.text : p.claim).charAt(0);
  };

  const nodes: ReactNode[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.kind === "text") {
      nodes.push(<Segs key={i} segs={scanner.scan(p.text, lead(i + 1))} />);
      continue;
    }
    const claim = <Segs segs={scanner.scan(p.claim, p.trail.charAt(0) || lead(i + 1))} />;
    const trail = p.trail ? <Segs segs={scanner.scan(p.trail, lead(i + 1))} /> : null;
    nodes.push(
      <span key={i}>
        <CiteRef id={p.ids[0]} ids={p.ids} strict={strict} figure={{ value: stripInlineMarkdown(p.claim) }}>
          {claim}
        </CiteRef>
        {trail}
      </span>,
    );
  }

  return <p className="text-sm leading-relaxed text-ink">{nodes}</p>;
}

function Segs({ segs }: { segs: readonly InlineSeg[] }) {
  return (
    <>
      {segs.map((seg, i) => {
        if (seg.kind === "code") return <code key={i} className="font-mono text-[0.9em]">{seg.text}</code>;
        const body = seg.kind === "link" ? seg.label : seg.text;
        let node: ReactNode = <>{body}</>;
        if (seg.italic) node = <em>{node}</em>;
        if (seg.bold) node = <strong className="text-ink">{node}</strong>;
        return <span key={i}>{node}</span>;
      })}
    </>
  );
}
