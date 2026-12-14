// Markdown renderer for chat answers. Handles the answer shape the system
// prompt produces — paragraphs, headings, bullet/numbered lists, GFM tables —
// plus the inline [[cite:id]] tokens that underline the cited stat or phrase
// (the same CiteRef tooltip; no [SOURCE] chip). Self-contained and minimal:
// payloads are LLM output, never arbitrary HTML.

import { Fragment, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";
import { CiteRef } from "@/components/citations/CiteRef";
import { attachCiteSpans, type CiteSpan } from "@/lib/cite-claim";
import { createInlineScanner, stripInlineMarkdown, type InlineScanner, type InlineSeg } from "@/lib/inline-emphasis";
import { attachLawSpans, buildLawAliasIndex, type LawAlias, type LawCitationRef } from "@/lib/cite-law";
import { normalizeTableCites } from "@/lib/cite-table";
import { useChatStore } from "@/store/chatStore";
import type { Lang } from "@/i18n/I18nProvider";
import { ChatViz, sanitizeVizSpec } from "./ChatViz";
import { closeDanglingBold } from "@/lib/markdown-stream";
import { ChatPilots, parsePilots } from "./ChatPilots";
import { CHAT_STRINGS } from "./strings";

/** One question inside the clarify fence. `options` absent = a SPECIFYING
 *  question the user answers in their own words ("solo la frontera norte"),
 *  which is exactly the shape the old single-question wire could not carry. */
export interface ClarifyQuestion {
  question: string;
  options?: string[];
}

/** Clarify-back: the model emits a ```futuros:clarify``` fence when the question
 *  is genuinely ambiguous or complex, asking UP TO THREE short questions instead
 *  of silently guessing.
 *
 *  `questions` is the full ordered list the server normalizes onto every fence
 *  (`server/chat/clarify.ts`). `question`/`options` are the legacy mirror of the
 *  first option-bearing question, kept so a fence written by an older server (or
 *  replayed from a persisted session) still renders chips. */
export interface ClarifySpec {
  question?: string;
  options: string[];
  questions: ClarifyQuestion[];
}

const cleanOptions = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim()).slice(0, 4)
    : [];

/** Parse a clarify spec; null unless it carries at least one renderable question.
 *
 *  Legacy shape (`{question, options}` only) keeps its original contract: it must
 *  offer a real choice (≥2 options), because a bare question with no options and
 *  no `questions` list is indistinguishable from a malformed fence. The server
 *  guarantees ≥2 options wherever it emits the mirror. */
export function parseClarify(json: string): ClarifySpec | null {
  try {
    const o = JSON.parse(json) as { question?: unknown; options?: unknown; questions?: unknown };
    const questions: ClarifyQuestion[] = [];
    for (const raw of Array.isArray(o.questions) ? o.questions : []) {
      if (questions.length >= 3) break;
      if (typeof raw !== "object" || raw === null) continue;
      const q = (raw as { question?: unknown }).question;
      if (typeof q !== "string" || !q.trim()) continue;
      const options = cleanOptions((raw as { options?: unknown }).options);
      questions.push({ question: q.trim(), ...(options.length >= 2 ? { options } : {}) });
    }
    const legacyOptions = cleanOptions(o.options);
    const legacyQuestion = typeof o.question === "string" && o.question.trim() ? o.question.trim() : undefined;
    if (!questions.length) {
      if (legacyOptions.length < 2) return null;
      return {
        question: legacyQuestion,
        options: legacyOptions,
        questions: [{ question: legacyQuestion ?? "", options: legacyOptions }],
      };
    }
    const firstWithOptions = questions.find((q) => q.options?.length);
    return {
      question: legacyQuestion ?? firstWithOptions?.question,
      options: legacyOptions.length >= 2 ? legacyOptions : (firstWithOptions?.options ?? []),
      questions,
    };
  } catch {
    return null;
  }
}

/**
 * The clarify step, rendered as an interactive form rather than prose.
 *
 * Answers accumulate locally and are submitted ONCE, so a three-question fence
 * costs one turn instead of three: firing a whole new turn per chip was the
 * behaviour that made multi-question clarification unusable. The single
 * option-bearing question keeps its immediate-send feel (one click = the answer),
 * because there is nothing else to wait for.
 */
function ClarifyChips({ spec, onSelect, lang }: { spec: ClarifySpec; onSelect?: (o: string) => void; lang: Lang }) {
  const s = CHAT_STRINGS[lang];
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [customDraft, setCustomDraft] = useState<Record<number, string>>({});
  const single = spec.questions.length === 1 && !!spec.questions[0].options?.length;
  const answered = spec.questions.map((_, i) => (answers[i] ?? "").trim()).filter(Boolean);

  const submit = (composed: string) => {
    if (!onSelect || !composed.trim()) return;
    onSelect(composed.trim());
  };
  const pickOption = (qi: number, o: string) => {
    setCustomDraft((prev) => {
      if (!prev[qi]) return prev;
      const next = { ...prev };
      delete next[qi];
      return next;
    });
    setAnswers((prev) => ({ ...prev, [qi]: prev[qi] === o ? "" : o }));
  };
  const pickCustom = (qi: number, value: string, options?: string[]) => {
    setCustomDraft((prev) => ({ ...prev, [qi]: value }));
    if (options?.includes(value.trim())) return;
    setAnswers((prev) => ({ ...prev, [qi]: value }));
  };
  // Compose one message the model can read as the scoping it asked for: each
  // answered question restated with its answer, so nothing is ambiguous.
  const submitAll = () =>
    submit(
      spec.questions
        .map((q, i) => {
          const a = (answers[i] ?? "").trim();
          if (!a) return "";
          return q.question ? `${q.question.replace(/\s*[?？]\s*$/, "")}: ${a}` : a;
        })
        .filter(Boolean)
        .join(" · "),
    );

  return (
    <div className="my-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg-3)] px-3 py-2.5">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)] mb-2">{s.clarifyTitle}</p>
      <div className="flex flex-col gap-3">
        {spec.questions.map((q, qi) => (
          <div key={qi}>
            {q.question && <p className="mb-1.5 text-[13px] leading-snug text-[var(--ink-2)]">{q.question}</p>}
            {q.options?.length ? (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {q.options.map((o, k) => {
                    const picked = (answers[qi] ?? "") === o;
                    return (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={picked}
                        onClick={() => {
                          if (single) return submit(o);
                          pickOption(qi, o);
                        }}
                        disabled={!onSelect}
                        className={`rounded-full border px-2.5 py-1 text-[12.5px] disabled:opacity-60 ${
                          picked
                            ? "border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "border-[var(--hairline)] bg-[var(--paper)] text-[var(--ink-2)] enabled:hover:text-[var(--ink)] enabled:hover:border-[color-mix(in_srgb,var(--accent)_35%,transparent)]"
                        }`}
                      >
                        {o}
                      </button>
                    );
                  })}
                </div>
                <label className="mt-2 block">
                  <span className="mb-1 block font-mono text-[9.5px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                    {s.clarifyOwnAnswer}
                  </span>
                  <input
                    type="text"
                    value={customDraft[qi] ?? (answers[qi] && !q.options.includes(answers[qi]) ? answers[qi] : "")}
                    onChange={(e) => pickCustom(qi, e.target.value, q.options)}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      const custom = (customDraft[qi] ?? answers[qi] ?? "").trim();
                      if (!custom) return;
                      if (single) submit(custom);
                      else submitAll();
                    }}
                    disabled={!onSelect}
                    placeholder={s.clarifyFreeText}
                    className="w-full rounded-lg border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[color-mix(in_srgb,var(--accent)_45%,transparent)] focus:outline-none disabled:opacity-60"
                  />
                </label>
              </>
            ) : (
              // A specifying question legitimately carries no options: the user
              // narrows the scope in their own words. This is the "solo la
              // frontera norte" case, which used to be unrenderable.
              <input
                type="text"
                value={answers[qi] ?? ""}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [qi]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    submitAll();
                  }
                }}
                disabled={!onSelect}
                placeholder={s.clarifyFreeText}
                className="w-full rounded-lg border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[color-mix(in_srgb,var(--accent)_45%,transparent)] focus:outline-none disabled:opacity-60"
              />
            )}
          </div>
        ))}
      </div>
      {!single && (
        <button
          type="button"
          onClick={submitAll}
          disabled={!onSelect || answered.length === 0}
          className="mt-2.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--bg)] disabled:cursor-not-allowed disabled:opacity-40 enabled:hover:bg-[var(--accent-2)]"
        >
          {s.clarifyContinue}
        </button>
      )}
    </div>
  );
}

const SUBHEAD_CLS = "subhead mt-6 mb-2";
// Inline emphasis is scanned, not pair-matched: `src/lib/inline-emphasis.ts`
// carries bold/italic state across the span boundaries that citation tokens
// introduce, so a delimiter is always consumed and never printed. That module
// also holds the two deliberate non-emphasis cases — arithmetic (`5 * 3`) and
// identifier underscores (`wb_gdp_pc`, `…__SLV`).
/** Markdown links from LLM output, allowlist-style: internal `/…` paths use
 *  SPA navigation and close the chat modal (the route change is invisible
 *  behind it otherwise); `https://` opens a new tab; anything else renders as
 *  the raw markdown text, inert. The second-char check rejects `//evil.com`
 *  AND `/\evil.com` — browsers normalize backslashes for http(s), so a
 *  backslash path is protocol-relative in disguise (middle-click/context-menu
 *  navigation never runs onClick, so the raw href must be safe by itself). */
function SmartLink({ href, label }: { href: string; label: string }) {
  const router = useRouter();
  const closePanel = useChatStore((s) => s.closePanel);
  const cls = "text-[var(--accent)] underline decoration-[color-mix(in_srgb,var(--accent)_40%,transparent)] underline-offset-2 hover:decoration-[var(--accent)]";
  if (href.startsWith("/") && !/^\/[/\\]/.test(href)) {
    return (
      <a
        href={href}
        className={cls}
        onClick={(e) => {
          e.preventDefault();
          closePanel();
          void router.history.push(href);
        }}
      >
        {label}
      </a>
    );
  }
  if (href.startsWith("https://")) {
    return (
      <a href={href} className={cls} target="_blank" rel="noopener noreferrer">
        {label}
      </a>
    );
  }
  return <Fragment>{`[${label}](${href})`}</Fragment>;
}

/** Render one scanner segment run. Emphasis is carried by the segment, not by
 *  the delimiters — which the scanner has already consumed. */
function renderSegs(segs: readonly InlineSeg[], keyBase: string): ReactNode[] {
  return segs.map((seg, i) => {
    const key = `${keyBase}-g${i}`;
    if (seg.kind === "code") {
      return (
        <code key={key} className="font-mono text-[0.85em] px-1 py-0.5 rounded bg-[var(--paper-2)] border border-[var(--hairline)]">
          {seg.text}
        </code>
      );
    }
    let node: ReactNode =
      seg.kind === "link" ? <SmartLink href={seg.href} label={seg.label} /> : <Fragment>{seg.text}</Fragment>;
    if (seg.italic) node = <em>{node}</em>;
    if (seg.bold) node = <strong className="text-[var(--ink)]">{node}</strong>;
    return <Fragment key={key}>{node}</Fragment>;
  });
}

/** `nextChar` is the first character of whatever follows `text` in the same
 *  paragraph; a delimiter sitting at the end of a chunk needs it to know
 *  whether it opens. */
function formatInline(text: string, keyBase: string, scanner: InlineScanner, nextChar = ""): ReactNode[] {
  return renderSegs(scanner.scan(text, nextChar), keyBase);
}

function renderLawOrPlain(
  chunk: string,
  keyBase: string,
  lawAliases: readonly LawAlias[],
  scanner: InlineScanner,
  nextChar = "",
): ReactNode[] {
  if (!chunk) return [];
  if (!lawAliases.length) return formatInline(chunk, keyBase, scanner, nextChar);
  const out: ReactNode[] = [];
  const parts = attachLawSpans(chunk, lawAliases);
  for (let li = 0; li < parts.length; li++) {
    const part = parts[li];
    const follows = parts[li + 1];
    const lead = !follows ? nextChar : (follows.kind === "text" ? follows.text : follows.claim).charAt(0);
    if (part.kind === "text") {
      if (part.text) out.push(...formatInline(part.text, `${keyBase}-lt${li}`, scanner, lead));
      continue;
    }
    out.push(
      <CiteRef key={`${keyBase}-law${li}`} id={part.id} figure={{ value: stripInlineMarkdown(part.claim) }}>
        {formatInline(part.claim, `${keyBase}-lc${li}`, scanner, lead)}
      </CiteRef>,
    );
  }
  return out;
}

/** First character a span contributes — what the scanner needs as lookahead. */
function leadCharOf(span: CiteSpan | undefined): string {
  if (!span) return "";
  return (span.kind === "text" ? span.text : span.claim).charAt(0);
}

function renderInline(text: string, keyBase: string, lawAliases: readonly LawAlias[]): ReactNode[] {
  const spans = attachCiteSpans(text);
  // ONE scanner for the whole paragraph: emphasis routinely opens in a text
  // span and closes after the cited figure, so the state has to survive the
  // span boundary. That is what keeps a lone `**` off the screen.
  const scanner = createInlineScanner();
  const out: ReactNode[] = [];
  let skipTextPrefix = 0;
  let boldAroundCite: { prefix: string; suffix: string } | null = null;

  for (let s = 0; s < spans.length; s++) {
    const part = spans[s];

    if (part.kind === "text") {
      let chunk = part.text;
      if (skipTextPrefix > 0) {
        chunk = chunk.slice(skipTextPrefix);
        skipTextPrefix = 0;
      }

      const next = spans[s + 1];
      const after = spans[s + 2];
      if (next?.kind === "cite" && after?.kind === "text") {
        const openIdx = chunk.lastIndexOf("**");
        const closeIdx = after.text.indexOf("**");
        if (openIdx >= 0 && closeIdx >= 0) {
          const prefix = chunk.slice(0, openIdx);
          if (prefix) {
            out.push(...renderLawOrPlain(prefix, `${keyBase}-s${s}-pre`, lawAliases, scanner, "*"));
          }
          boldAroundCite = { prefix: chunk.slice(openIdx + 2), suffix: after.text.slice(0, closeIdx) };
          skipTextPrefix = closeIdx + 2;
          continue;
        }
      }

      if (chunk) out.push(...renderLawOrPlain(chunk, `${keyBase}-s${s}`, lawAliases, scanner, leadCharOf(next)));
      continue;
    }

    const nextLead = part.trail.charAt(0) || leadCharOf(spans[s + 1]);
    const claimNodes = formatInline(part.claim, `${keyBase}-c${s}`, scanner, nextLead);
    const bold = boldAroundCite;
    boldAroundCite = null;
    const children = bold
      ? [
          <strong key={`${keyBase}-cb${s}`} className="text-[var(--ink)]">
            {bold.prefix ? <Fragment key={`${keyBase}-bp${s}`}>{bold.prefix}</Fragment> : null}
            {claimNodes}
            {bold.suffix ? <Fragment key={`${keyBase}-bs${s}`}>{bold.suffix}</Fragment> : null}
          </strong>,
        ]
      : claimNodes;

    out.push(
      <CiteRef
        key={`${keyBase}-cite${s}`}
        id={part.ids[0]}
        ids={part.ids}
        figure={{ value: stripInlineMarkdown(part.claim) }}
      >
        {children}
      </CiteRef>,
    );
    // The trail is prose from the same markdown source as any text span — it
    // can carry **bold** or a link now that it holds more than a stray ")".
    if (part.trail) {
      out.push(...renderLawOrPlain(part.trail, `${keyBase}-tr${s}`, lawAliases, scanner, leadCharOf(spans[s + 1])));
    }
  }
  return out;
}

function splitCells(row: string): string[] {
  return row.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
}

/** Subtle in-answer marker for an unclosed viz/pilots/clarify fence on the FINAL
 *  (non-streaming) render — the answer was cut short mid-block. It replaces the
 *  orphaned block so we never dump its partial JSON as text. */
function truncMarker(key: number, lang: Lang): ReactNode {
  return (
    <p key={`trunc${key}`} className="my-2 flex items-center gap-1.5 text-[10.5px] text-[var(--ink-3)]">
      <span aria-hidden>⚠</span>
      <span>{CHAT_STRINGS[lang].truncatedContent}</span>
    </p>
  );
}

export function ChatMarkdown({
  source,
  onClarify,
  lang = "es",
  streaming = false,
  lawCitations,
}: {
  source: string;
  onClarify?: (option: string) => void;
  lang?: Lang;
  streaming?: boolean;
  /** Regulation instruments grounded in this turn — used to underline bare law names. */
  lawCitations?: readonly LawCitationRef[];
}) {
  const lawAliases = useMemo(() => buildLawAliasIndex(lawCitations ?? []), [lawCitations]);
  // Parse once per (source, streaming, lang, onClarify). A completed prior turn
  // keeps its cached blocks instead of re-parsing on every streaming token of the
  // *active* turn — the mobile-jank fix (pairs with React.memo(ChatMessage)).
  const rendered = useMemo<ReactNode[]>(() => {
  // While the answer streams, an opener whose closer hasn't arrived yet would
  // otherwise render as literal asterisks — see closeDanglingBold().
  const lines = (streaming ? closeDanglingBold(source) : source).replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  let para: string[] = [];

  const flushPara = () => {
    if (!para.length) return;
    const text = para.join(" ").trim();
    if (text)
      blocks.push(
        <p key={`p${key++}`} className="text-[14px] leading-6 text-[var(--ink)] mb-2.5">
          {renderInline(text, `p${key}`, lawAliases)}
        </p>,
      );
    para = [];
  };

  const isTableSep = (l: string) => /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(l) && l.includes("-");

  while (i < lines.length) {
    const line = lines[i];

    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flushPara();
      blocks.push(<div key={`brk${key++}`} className="h-4" aria-hidden />);
      i++;
      continue;
    }

    if (/^\s*$/.test(line)) {
      flushPara();
      i++;
      continue;
    }

    // Grounded visualization: ```futuros:viz { …json… } ``` (inline or multi-line).
    // The model emits these for rankings/trends/comparisons; every datapoint
    // carries its citation_id. Malformed / mid-stream (no close yet) → skip
    // silently; the required prose lead carries the answer.
    if (line.trim().startsWith("```futuros:viz")) {
      flushPara();
      const head = line.trim().slice("```futuros:viz".length).trim();
      const pushViz = (json: string) => {
        try {
          // Parse then coerce: valid JSON of the wrong SHAPE (points as an
          // object, a label that is an array) would otherwise throw inside the
          // viz components' render phase, past any try/catch here.
          const spec = sanitizeVizSpec(JSON.parse(json));
          if (spec) blocks.push(<ChatViz key={`viz${key++}`} spec={spec} onAsk={onClarify} />);
        } catch {
          /* drop — prose lead is the fallback */
        }
      };
      // Inline form: ```futuros:viz {…} ```
      if (head.endsWith("```")) {
        pushViz(head.slice(0, -3).trim());
        i++;
        continue;
      }
      // Multi-line: find the closing fence.
      let close = -1;
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j].trim() === "```" || lines[j].trim().startsWith("```")) {
          close = j;
          break;
        }
      }
      if (close === -1) {
        // Unclosed fence. While streaming the block is still arriving → hide the
        // tail. On the FINAL render it means the answer was cut short mid-block
        // (client Stop, severed stream): everything from the opener onward is
        // the partial JSON body, so replace the whole tail with a truncation
        // marker — never dump the partial JSON as prose.
        if (!streaming) blocks.push(truncMarker(key++, lang));
        i = lines.length;
        continue;
      }
      pushViz([head, ...lines.slice(i + 1, close)].join("\n").trim());
      i = close + 1;
      continue;
    }

    // Clarify-back: ```futuros:clarify {"question":"…","options":[…]} ``` — the
    // model asks one scoped question as chips instead of guessing. Same fence
    // machinery as viz; incomplete/mid-stream → hide until closed.
    if (line.trim().startsWith("```futuros:clarify")) {
      flushPara();
      const head = line.trim().slice("```futuros:clarify".length).trim();
      const pushClarify = (json: string) => {
        const spec = parseClarify(json);
        if (spec) blocks.push(<ClarifyChips key={`clr${key++}`} spec={spec} onSelect={onClarify} lang={lang} />);
      };
      if (head.endsWith("```")) {
        pushClarify(head.slice(0, -3).trim());
        i++;
        continue;
      }
      let close = -1;
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j].trim() === "```" || lines[j].trim().startsWith("```")) {
          close = j;
          break;
        }
      }
      if (close === -1) {
        // See the viz branch: hide while streaming, replace the orphaned tail
        // with a truncation marker on the final render.
        if (!streaming) blocks.push(truncMarker(key++, lang));
        i = lines.length;
        continue;
      }
      pushClarify([head, ...lines.slice(i + 1, close)].join("\n").trim());
      i = close + 1;
      continue;
    }

    // Proactive "cómo mejorar" closing: ```futuros:pilots {"lead":"…","pilots":[…]} ```
    // — 1–3 pilot slugs from tool results, rendered as linked cards validated
    // against the pilot index. Same fence machinery as viz/clarify; incomplete
    // or mid-stream → hide until closed.
    if (line.trim().startsWith("```futuros:pilots")) {
      flushPara();
      const head = line.trim().slice("```futuros:pilots".length).trim();
      const pushPilots = (json: string) => {
        const spec = parsePilots(json);
        if (spec) blocks.push(<ChatPilots key={`pil${key++}`} spec={spec} lang={lang} />);
      };
      if (head.endsWith("```")) {
        pushPilots(head.slice(0, -3).trim());
        i++;
        continue;
      }
      let close = -1;
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j].trim() === "```" || lines[j].trim().startsWith("```")) {
          close = j;
          break;
        }
      }
      if (close === -1) {
        // See the viz branch: hide while streaming, replace the orphaned tail
        // with a truncation marker on the final render.
        if (!streaming) blocks.push(truncMarker(key++, lang));
        i = lines.length;
        continue;
      }
      pushPilots([head, ...lines.slice(i + 1, close)].join("\n").trim());
      i = close + 1;
      continue;
    }

    // GFM table: header row, separator row, then body rows.
    if (line.trim().startsWith("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      flushPara();
      const header = splitCells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(splitCells(lines[i]));
        i++;
      }
      const table = normalizeTableCites(header, rows);
      blocks.push(
        <div key={`tbl${key++}`} className="overflow-x-auto mb-3 -mx-1">
          <table className="w-full text-[13px] border-collapse">
            <thead>
              <tr>
                {table.header.map((h, k) => (
                  <th key={k} className="text-left font-mono text-[11px] uppercase tracking-wider text-[var(--ink-2)] border-b border-[var(--hairline)] px-2 py-1.5">
                    {renderInline(h, `th${key}-${k}`, lawAliases)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, rk) => (
                <tr key={rk}>
                  {r.map((c, ck) => (
                    <td key={ck} className="border-b border-[var(--hairline-2)] px-2 py-1.5 text-[var(--ink)] align-top">
                      {renderInline(c, `td${key}-${rk}-${ck}`, lawAliases)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (/^#{1,4}\s/.test(line)) {
      flushPara();
      const text = line.replace(/^#{1,4}\s+/, "");
      blocks.push(
        <h4 key={`h${key++}`} className={SUBHEAD_CLS}>
          {renderInline(text, `h${key}`, lawAliases)}
        </h4>,
      );
      i++;
      continue;
    }

    // Bold-line-as-heading: the system prompt mandates bold labels, so most real
    // subheaders arrive as `**Etiqueta:**` paragraphs, not `##`. A line that is
    // ENTIRELY one bold token is promoted to the canonical subhead (trailing
    // colon dropped, whether inside or outside the token); any other content on
    // the line keeps it a paragraph. Guards: the prompt ALSO mandates bolding
    // key figures, and a bolded headline stat or a bolded whole-sentence
    // verdict alone on its line is emphasis, not a section label — never
    // demote it to an 11px label. A label never contains a figure/cite token
    // and never ends with sentence punctuation.
    const boldLine = /^\*\*([^*]{2,80})\*\*:?\s*$/.exec(line.trim());
    const boldLabel =
      boldLine &&
      !/\d/.test(boldLine[1]) && // "USD 21.800 M", "78,3%" are figures, not labels
      !boldLine[1].includes("[[cite:") && // a cited token is a claim, not a label
      !/[.!?]$/.test(boldLine[1].trim()) // a full sentence is a verdict, not a label
        ? boldLine
        : null;
    if (boldLabel) {
      flushPara();
      blocks.push(
        <h4 key={`h${key++}`} className={SUBHEAD_CLS}>
          {renderInline(boldLabel[1].replace(/:\s*$/, ""), `h${key}`, lawAliases)}
        </h4>,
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
      blocks.push(
        <ul key={`ul${key++}`} className="list-disc pl-5 mb-2.5 space-y-1 text-[14px] leading-6 text-[var(--ink)]">
          {items.map((it, k) => <li key={k}>{renderInline(it, `li${key}-${k}`, lawAliases)}</li>)}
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
      blocks.push(
        <ol key={`ol${key++}`} className="list-decimal pl-5 mb-2.5 space-y-1 text-[14px] leading-6 text-[var(--ink)]">
          {items.map((it, k) => <li key={k}>{renderInline(it, `oli${key}-${k}`, lawAliases)}</li>)}
        </ol>,
      );
      continue;
    }

    para.push(line);
    i++;
  }
  flushPara();
  return blocks;
  }, [source, streaming, lang, onClarify, lawAliases]);

  return <div className="chat-markdown">{rendered}</div>;
}
