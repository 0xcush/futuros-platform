import { Fragment, type ReactNode } from "react";

/**
 * Brief inline text: `**bold**` and `*italic*`, nothing else. The text comes
 * from our own server/prensa/content JSON (never user input) and is rendered
 * as React text nodes, so no markup in it can ever become HTML.
 */
export function parseInline(text: string): Array<{ kind: "text" | "strong" | "em"; value: string }> {
  const out: Array<{ kind: "text" | "strong" | "em"; value: string }> = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push({ kind: "text", value: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ kind: "strong", value: m[1] });
    else out.push({ kind: "em", value: m[2]! });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", value: text.slice(last) });
  return out;
}

export function Inline({ text }: { text: string }): ReactNode {
  return (
    <>
      {parseInline(text).map((p, i) =>
        p.kind === "strong" ? (
          <strong key={i}>{p.value}</strong>
        ) : p.kind === "em" ? (
          <em key={i}>{p.value}</em>
        ) : (
          <Fragment key={i}>{p.value}</Fragment>
        ),
      )}
    </>
  );
}
