// Dash sanitizer — the em/en dash is the strongest single "AI tell" in shipped
// copy (see the de-AI sweep), so streamed answers scrub it deterministically:
//
//   (a) spaced separators " — ", " – ", " -- "         → ", "
//   (b) unspaced X—Y between word chars                → "X, Y"
//   (c) an UNSPACED en dash between two digits is a range (2024–2026) — kept
//   (d) line-leading "— " is a list dash               → "- "
//   (e) a dashes-only line (---) is a markdown hr — kept (falls out of (f))
//   (f) unspaced ASCII "--" (URLs, slugs) is never touched
//   (g) when the char before the would-be comma is already punctuation
//       [,;:.!?(] — or a line start — insert a plain space instead of ", ";
//       whitespace around a replaced dash is consumed, so no ",  " or " ,"
//       doubles can ever appear.
//   (h) a dash right after a table-cell pipe ("| — |", the GFM delimiter row
//       "| -- |") is a placeholder / delimiter, NOT a clause separator: the
//       em/en dash becomes a literal "-" cell and ASCII hyphens pass through
//       untouched, so tables never gain a bare comma cell or lose their
//       delimiter row.
//
// createDeltaSanitizer() is the streaming form: raw token deltas can split any
// target pattern (" -- " across two chunks, a digit–digit range awaiting its
// next digit), so the scanner holds back the shortest ambiguous suffix — a
// trailing whitespace run that may precede a dash, a pattern prefix (" -",
// " --"), or an undecided dash — and resolves it when the next chunk (or
// flush) arrives. sanitizeDashes() IS push(whole)+flush() on a fresh
// sanitizer, so for ANY split of a string into deltas,
// concat(push(...deltas), flush()) === sanitizeDashes(whole) by construction.
// Output is idempotent: only digit ranges and untouched ASCII hyphens survive.

const EM = "—";
const EN = "–";

const isWs = (c: string) => c === " " || c === "\t";
const isDigit = (c: string) => c >= "0" && c <= "9";

/** Rule (g): after these, the separator comma is dropped (space alone). */
const NO_COMMA_AFTER = new Set([",", ";", ":", ".", "!", "?", "("]);

export interface DeltaSanitizer {
  /** Sanitize one raw delta; returns the text safe to emit now (may be ""). */
  push(delta: string): string;
  /** Force-resolve the carried suffix at end of stream. */
  flush(): string;
}

export function createDeltaSanitizer(): DeltaSanitizer {
  // Unresolved raw suffix (whitespace run / pattern prefix / undecided dash).
  // Bounded by the longest whitespace run + 2 chars — for token streams that
  // is at most a few characters held for one delta.
  let carry = "";
  // Last char actually emitted ("" before any output) — drives the digit-range
  // lookbehind and rule (g) without ever retracting emitted text.
  let last = "";
  // True once a non-whitespace char was emitted on the current line — false
  // means a dash here is line-leading (rule d), not a separator.
  let lineHasContent = false;
  // A separator was decided: absorb the dash's surrounding whitespace (and any
  // piled-up dashes), then attach `sep` + one space to the next real content.
  let skipping = false;
  let sep = "";

  const decideSep = () => (!last || last === "\n" || NO_COMMA_AFTER.has(last) ? "" : ",");

  const scan = (buf: string, final: boolean): string => {
    let out = "";
    const emit = (s: string) => {
      for (let k = 0; k < s.length; k++) {
        const ch = s[k];
        if (ch === "\n") lineHasContent = false;
        else if (!isWs(ch)) lineHasContent = true;
      }
      if (s) last = s[s.length - 1];
      out += s;
    };

    let i = 0;
    const n = buf.length;
    while (i < n) {
      const c = buf[i];

      if (skipping) {
        if (isWs(c) || c === EM || c === EN) { i++; continue; }
        if (c === "-") {
          // A hyphen run inside a dash pile ("X — -- Y") is part of the pile:
          // absorb it when the run ends in whitespace / another dash / the end
          // of the stream, so the separator never leaks a visible " -- ". A
          // run attached to content ("-3%", "--verbose") is real text — it
          // terminates the skip and survives intact.
          let k = i;
          while (k < n && buf[k] === "-") k++;
          if (k >= n && !final) { carry = buf.slice(i); break; }
          const after = k < n ? buf[k] : "";
          if (after === "" || isWs(after) || after === "\n" || after === EM || after === EN) { i = k; continue; }
        }
        skipping = false;
        if (c === "\n") { emit(`${sep}\n`); i++; continue; }
        emit(`${sep} `);
        continue; // reprocess c as ordinary content
      }

      if (isWs(c)) {
        let j = i;
        while (j < n && isWs(buf[j])) j++;
        if (j >= n) {
          if (final) { emit(buf.slice(i)); break; }
          carry = buf.slice(i); // a dash may follow — hold the run
          break;
        }
        const d = buf[j];
        if (d === EM || d === EN) {
          if (!lineHasContent) {
            // Indented line-leading dash → list dash, indent preserved. A pile
            // of dashes ("—-", "– --") collapses to ONE list dash: the ASCII
            // hyphens it would otherwise emit could re-form a separator target
            // on a re-run, breaking idempotence.
            let k = j;
            while (k < n && (buf[k] === EM || buf[k] === EN || buf[k] === "-")) k++;
            if (k >= n && !final) { carry = buf.slice(i); break; }
            if (buf[k] === " ") { emit(`${buf.slice(i, j)}- `); i = k + 1; }
            else { emit(`${buf.slice(i, j)}-`); i = k; }
            continue;
          }
          // Rule (h): after a table-cell pipe the dash is a null-value
          // placeholder ("| — |"), not punctuation — rewrite it to a literal
          // ASCII "-" cell (dash ban upheld, cell preserved).
          if (last === "|") {
            emit(`${buf.slice(i, j)}-`);
            i = j + 1;
            continue;
          }
          // Spaced dash → separator; the held whitespace is consumed (`last`
          // predates it, so rule (g) sees the real preceding char).
          sep = decideSep();
          skipping = true;
          i = j + 1;
          continue;
        }
        if (d === "-") {
          // Possible " -- " — needs both hyphens AND the trailing space.
          // Rule (h): after a pipe, " -- " is a GFM delimiter cell — never the
          // separator target; fall through and emit it untouched.
          if (last !== "|") {
            if (!final && (j + 1 >= n || (buf[j + 1] === "-" && j + 2 >= n))) {
              carry = buf.slice(i);
              break;
            }
            if (buf[j + 1] === "-" && buf[j + 2] === " ") {
              sep = decideSep();
              skipping = true; // the trailing space is absorbed by the skip
              i = j + 2;
              continue;
            }
          }
        }
        emit(buf.slice(i, j)); // ordinary whitespace run
        i = j;
        continue;
      }

      if (c === EM || c === EN) {
        if (!lineHasContent) {
          // Same pile-collapsing as the indented form above.
          let k = i;
          while (k < n && (buf[k] === EM || buf[k] === EN || buf[k] === "-")) k++;
          if (k >= n && !final) { carry = buf.slice(i); break; }
          if (buf[k] === " ") { emit("- "); i = k + 1; }
          else { emit("-"); i = k; }
          continue;
        }
        // Rule (h): a dash glued to a table pipe ("|—") is a placeholder cell.
        if (last === "|") { emit("-"); i += 1; continue; }
        if (c === EN && isDigit(last)) {
          if (i + 1 >= n && !final) { carry = c; break; }
          if (i + 1 < n && isDigit(buf[i + 1])) { emit(EN); i += 1; continue; } // digit range — keep
        }
        sep = decideSep();
        skipping = true;
        i += 1;
        continue;
      }

      // Plain char — includes ASCII '-' reached without a preceding space,
      // which can never start a target pattern (hr lines, "--" in URLs/slugs).
      emit(c);
      i += 1;
    }
    return out;
  };

  return {
    push(delta: string): string {
      if (!delta && !carry) return "";
      const buf = carry + delta;
      carry = "";
      return scan(buf, false);
    },
    flush(): string {
      const buf = carry;
      carry = "";
      let out = scan(buf, true);
      if (skipping) {
        // End of stream while awaiting the separator's next content: the
        // comma still belongs to the text ("word —" → "word,").
        skipping = false;
        out += sep;
        if (sep) last = sep;
      }
      return out;
    },
  };
}

/** Whole-text form of the dash spec above. Literally push+flush on a fresh
 *  sanitizer, so streaming and whole-text results agree for any chunking. */
export function sanitizeDashes(s: string): string {
  const z = createDeltaSanitizer();
  return z.push(s) + z.flush();
}

/** Post-truncation tail tidy — applied AFTER stripDanglingFence +
 *  stripDanglingCite on the truncation paths (wall-clock abort, max_tokens):
 *  (a) drops a final line that OPENS a table row ("| …") but never closed it
 *      (doesn't end with "|") — a row severed mid-cell. Only when an earlier
 *      line exists: when the severed row IS the whole text, dropping it would
 *      tidy the partial into an empty answer (a hard `empty` error) where
 *      "keep whatever streamed" is the contract;
 *  (b) if the remaining text still ends mid-sentence (last char is none of
 *      . ! ? : " | ) ` and the text doesn't end with a "]]" cite token or
 *      "%" — a closed fence, a complete table row, a cited/percentage line
 *      and a colon lead-in all count as clean endings) and the FINAL LINE's
 *      fragment after its last sentence terminator ([.!?] followed by
 *      whitespace, same definition as stripDanglingCite) is under 240 chars,
 *      trim back to that terminator. Never trims across a newline: every line
 *      before the final one was completed (a newline was emitted after it),
 *      so trimming past it would delete finished content — cited bullets,
 *      closed table rows — and visibly retract it via reset_text.
 *  Bounded on purpose: never trims more than the final line's fragment, and
 *  with no terminator in that line the text is returned unchanged. Pure +
 *  idempotent. */
export function tidyTruncatedTail(text: string): string {
  let t = text.replace(/\s+$/, "");
  const nl = t.lastIndexOf("\n");
  const lastLine = t.slice(nl + 1).trim();
  if (nl >= 0 && lastLine.startsWith("|") && !lastLine.endsWith("|")) {
    t = t.slice(0, nl).replace(/\s+$/, "");
  }
  if (!t || /(?:[.!?:"|)`]|\]\]|%)$/.test(t)) return t;
  const lineStart = t.lastIndexOf("\n") + 1;
  const line = t.slice(lineStart);
  const m = line.match(/[\s\S]*[.!?](?=\s)/);
  if (!m) return t;
  if (line.length - m[0].length >= 240) return t;
  return (t.slice(0, lineStart) + m[0]).replace(/\s+$/, "");
}
