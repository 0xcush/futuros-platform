/**
 * One shared inline-markdown scanner for every surface that renders model or
 * corpus prose: chat answers, cited country/state history, citation chips.
 *
 * Why a scanner and not a pair-matching regex. Citation tokens split a
 * paragraph into spans (`attachCiteSpans`), so an emphasis run routinely OPENS
 * in one span and CLOSES in another — `**60.1/100[[cite:x]]**` becomes
 * `"… en **"` + claim + `"**, …"`. A regex that has to see `**…**` inside one
 * string finds an unbalanced delimiter on each side and emits it as text; that
 * is how raw asterisks kept reaching the screen after every point fix.
 *
 * The scanner carries bold/italic state ACROSS calls, so a delimiter is a
 * state toggle, never text. The rule this module exists to enforce:
 *
 *   A markdown delimiter is NEVER rendered. An unclosed `**` styles the rest
 *   of the paragraph; it does not print an asterisk.
 *
 * The two exceptions are deliberate, because they are not emphasis at all:
 * arithmetic (`5 * 3`, whitespace on both sides) and identifier underscores
 * (`wb_gdp_pc`, a word character on the outer side).
 */

export type EmphasisState = { bold: boolean; italic: boolean };

export type InlineSeg =
  | { kind: "text"; text: string; bold: boolean; italic: boolean }
  | { kind: "code"; text: string }
  | { kind: "link"; label: string; href: string; bold: boolean; italic: boolean };

/** `[label](href)` anchored at the current cursor. */
const LINK_AT_RE = /^\[([^\]\n]+)\]\(([^)\s]+)\)/;

const isWordChar = (ch: string): boolean => ch !== "" && /[A-Za-z0-9_]/.test(ch);
const isSpaceChar = (ch: string): boolean => ch === "" || /\s/.test(ch);

export interface InlineScanner {
  /** Live emphasis state — a caller wrapping a cite claim reads it directly. */
  readonly state: EmphasisState;
  /**
   * Scan one chunk. `nextChar` is the first character of whatever follows this
   * chunk in the original paragraph (the cite claim, the trail, the next text
   * span); a trailing delimiter needs it to know it can open.
   */
  scan(text: string, nextChar?: string): InlineSeg[];
}

export function createInlineScanner(): InlineScanner {
  const state: EmphasisState = { bold: false, italic: false };
  // Last character of real CONTENT seen, across chunks. Consumed delimiters do
  // not update it: after `**60.1/100` the closing `**` must see `0`, not `*`.
  let lastChar = "";

  function scan(text: string, nextChar = ""): InlineSeg[] {
    const segs: InlineSeg[] = [];
    let buf = "";

    const flush = () => {
      if (!buf) return;
      segs.push({ kind: "text", text: buf, bold: state.bold, italic: state.italic });
      buf = "";
    };
    const push = (seg: InlineSeg, tail: string) => {
      flush();
      segs.push(seg);
      if (tail) lastChar = tail[tail.length - 1];
    };

    let i = 0;
    while (i < text.length) {
      const ch = text[i];

      if (ch === "`") {
        const end = text.indexOf("`", i + 1);
        if (end > i) {
          const body = text.slice(i + 1, end);
          push({ kind: "code", text: body }, body);
          i = end + 1;
          continue;
        }
      } else if (ch === "[") {
        const link = LINK_AT_RE.exec(text.slice(i));
        if (link) {
          push(
            { kind: "link", label: link[1], href: link[2], bold: state.bold, italic: state.italic },
            link[1],
          );
          i += link[0].length;
          continue;
        }
      } else if (ch === "*" || ch === "_") {
        let run = 1;
        while (text[i + run] === ch) run++;
        // `**` is bold, a single mark is italic; a longer run is consumed two
        // characters at a time so `***x***` still resolves instead of leaking.
        const len = run >= 2 ? 2 : 1;
        const prev = i > 0 ? text[i - 1] : lastChar;
        const next = text[i + len] ?? nextChar;
        // Underscores ride inside machine ids (`wb_gdp_pc`, `…__SLV`). A word
        // character on the OUTER side means identifier, not emphasis.
        const canOpen = !isSpaceChar(next) && !(ch === "_" && isWordChar(prev));
        const canClose = !isSpaceChar(prev) && !(ch === "_" && isWordChar(next));
        const active = len === 2 ? state.bold : state.italic;

        if (active ? canClose : canOpen) {
          flush();
          if (len === 2) state.bold = !state.bold;
          else state.italic = !state.italic;
          i += len;
          continue;
        }
        // An ORPHAN marker: it hugs a word the way emphasis does but has no run
        // to toggle — a closer whose opener was reflowed away, a stray `**` the
        // model emitted alone. Drop it. Asterisks are never content here, and
        // printing one is the visible bug this module exists to end.
        if (ch === "*" && (canOpen || canClose)) {
          flush();
          i += len;
          continue;
        }
        // Genuinely not emphasis: arithmetic (`5 * 3`), an identifier's own
        // underscores (`wb_gdp_pc`). Emit the whole run so it survives a copy.
        buf += text.slice(i, i + run);
        lastChar = ch;
        i += run;
        continue;
      }

      buf += ch;
      lastChar = ch;
      i++;
    }

    flush();
    return segs;
  }

  return { state, scan };
}

/**
 * Plain-text projection: the same scan, delimiters dropped. For places that
 * need the prose without markup (aria labels, exports, length budgets).
 */
export function stripInlineMarkdown(text: string): string {
  return createInlineScanner()
    .scan(text)
    .map((s) => (s.kind === "link" ? s.label : s.text))
    .join("");
}
