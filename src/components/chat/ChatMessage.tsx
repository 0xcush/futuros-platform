import { memo, type MouseEvent as ReactMouseEvent } from "react";
import { useRouter } from "@tanstack/react-router";
import type { ChatCitation } from "@server/chat/types";
import type { Lang } from "@/i18n/I18nProvider";
import { useChatStore, type ChatTurn, type Feedback } from "@/store/chatStore";
import { ChatMarkdown } from "./ChatMarkdown";
import { AnswerActions } from "./AnswerActions";
import { CiteAppendix } from "./CiteAppendix";
import { ChatLaws, lawIsoFromCitationId } from "./ChatLaws";
import { ChatNews } from "./ChatNews";
import { ChatPersonas } from "./ChatPersonas";
import { CHAT_STRINGS, errorMessage } from "./strings";
import { shouldShowAnswerFollowups } from "./answer-substance";
import { hasActiveReasoningFence, stripReasoningFenceDisplay } from "@/lib/reasoning-fence";

interface Props {
  turn: ChatTurn;
  lang: Lang;
  /** True only for the assistant turn currently being streamed. */
  streaming: boolean;
  /** True for the newest turn. Retry affordances only render here: the store's
   *  retry re-asks the LAST question and drops everything after it, so a Retry
   *  on an older errored turn would silently re-ask the wrong question and
   *  destroy the newer exchanges. */
  isLast: boolean;
  /** The question this assistant turn answers (preceding user content). */
  question: string;
  /** Session citations, for the sources footer / exports. */
  citations: ChatCitation[];
  /** Page/section-aware starters. Used as the follow-up row on the
   *  newest turn when the server produced none, so a finished answer is never a
   *  dead end — and so the route pools, which used to be visible only inside an
   *  EMPTY panel, are reachable during a live conversation. */
  suggested?: string[];
  /** Assistant turns before this one that were long substantive answers. */
  priorSubstantiveCount?: number;
  onFollowup: (q: string) => void;
  onRetry: () => void;
  onFeedback: (turnId: string, v: Feedback) => void;
}

/** the corpus came back empty for part of this question and the server
 *  filed a ticket. Saying "no tenemos ese dato" and then showing the reader
 *  where that hole is now tracked is the whole point. Its own component so the
 *  router hook is only mounted on the rare turn that actually has a gap. */
function GapChip({ gap, lang }: { gap: NonNullable<ChatTurn["gap"]>; lang: Lang }) {
  const s = CHAT_STRINGS[lang];
  const router = useRouter();
  const closePanel = useChatStore((st) => st.closePanel);
  return (
    <a
      href="/vacios"
      title={s.gapChipHint}
      onClick={(e: ReactMouseEvent) => {
        e.preventDefault();
        closePanel();
        void router.history.push("/vacios");
      }}
      className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--paper-2)] px-2.5 py-1 text-[10.5px] text-[var(--ink-2)] hover:border-[color-mix(in_srgb,var(--accent)_35%,transparent)] hover:text-[var(--ink)]"
    >
      <span className="text-[var(--accent)]" aria-hidden>◇</span>
      <span>{s.gapChip}</span>
      {gap.persisted === false && (
        <span className="font-mono text-[9.5px] uppercase tracking-wider text-[var(--ink-3)]">· {s.gapNotPersisted}</span>
      )}
      <span aria-hidden>→</span>
    </a>
  );
}

function ChatMessageInner({ turn, lang, streaming, isLast, question, citations, suggested, priorSubstantiveCount = 0, onFollowup, onRetry, onFeedback }: Props) {
  const s = CHAT_STRINGS[lang];

  if (turn.role === "user") {
    return (
      <div className="flex flex-col items-end gap-1">
        {turn.mode === "briefing" && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-[var(--accent)]">
            ▤ {s.briefingMode}
          </span>
        )}
        {/* data-ph-mask masks this text in any replay that isn't already
            excluded by the transcript container's ph-no-capture — the reader's
            typed question is PII and must never stream to PostHog. */}
        <div data-ph-mask className="max-w-[85%] rounded-2xl rounded-br-sm bg-[var(--accent-soft)] border border-[color-mix(in_srgb,var(--accent)_25%,transparent)] px-3.5 py-2 text-[14px] leading-6 text-[var(--ink)]">
          {turn.content}
        </div>
      </div>
    );
  }

  const reasoningLeak = streaming && hasActiveReasoningFence(turn.content);
  const answerBody = stripReasoningFenceDisplay(turn.content);
  const shadowBody = turn.shadow ? stripReasoningFenceDisplay(turn.shadow) : "";
  const hasContent = !reasoningLeak && answerBody.trim().length > 0;
  const hasShadow = shadowBody.trim().length > 0;
  // No thinking-dots while a prior draft (shadow) is still on screen during a
  // grounding revision — that flash back to dots on revising is the bug we avoid.
  const showThinking =
    streaming && !hasContent && !hasShadow && !turn.error && !reasoningLeak && !(turn.tools?.length);
  const showPreparing =
    streaming && !hasContent && !hasShadow && !turn.error && (reasoningLeak || (turn.tools?.length ?? 0) > 0);
  // A content-bearing turn renders its trust badges + actions even if it also
  // errored or was truncated — a late error/cutoff must never erase a real answer.
  const done = !streaming && hasContent;

  // Every distinct citation id this answer emitted, in first-cited order. The
  // evidence blocks below partition it by provenance CLASS (law / person /
  // press signal), which is what lets each kind be rendered as what it is.
  const allCites = done
    ? Array.from(new Set((turn.content.match(/\[\[cite:([a-zA-Z0-9_\-:.]+)\]\]/g) ?? []).map((t) => t.slice(7, -2))))
    : [];
  const lawCitations = done
    ? citations.filter((c) => allCites.includes(c.id) && lawIsoFromCitationId(c.id)).map((c) => ({ id: c.id, title: c.title }))
    : [];

  return (
    <div className="flex flex-col gap-1.5">
      {/* "Show the working": live tool chips while streaming; a collapsible
          retrieval trace (each step + what it found) once the answer is done. */}
      {turn.tools && turn.tools.length > 0 && (
        done ? (
          <details className="text-[10.5px]">
            <summary className="inline-flex cursor-pointer select-none list-none items-center gap-1.5 text-[var(--ink-3)] hover:text-[var(--ink-2)]">
              <span className="text-[var(--accent)]" aria-hidden>▸</span>
              <span className="font-mono uppercase tracking-[0.14em]">{turn.tools.length} {s.corpusQueries}</span>
              <span aria-hidden>▾</span>
            </summary>
            <ol className="mt-1.5 flex flex-col gap-1 border-l border-[var(--hairline)] pl-3 text-[var(--ink-2)]">
              {turn.tools.map((t, i) => (
                <li key={i} className="flex items-center gap-1.5">
                  <span className="font-mono text-[var(--ink-3)]">{i + 1}.</span>
                  <span>{t.detail}</span>
                  {t.found && <span className="text-[var(--ink-3)]">· {t.found}</span>}
                </li>
              ))}
            </ol>
          </details>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {turn.tools.map((t, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--paper-2)] border border-[var(--hairline)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-2)]"
              >
                <span className="text-[var(--accent)]" aria-hidden>▸</span>
                {t.detail}{t.found ? ` · ${t.found}` : ""}
              </span>
            ))}
          </div>
        )
      )}

      {/* Answer body — priority order: live dots → the answer → a dimmed prior
          draft during a mid-stream wipe → error/empty fallback. A real answer is
          NEVER replaced by dots or an error box; those render as caveats BELOW. */}
      {showThinking ? (
        <div className="flex items-center gap-1.5 text-[13px] text-[var(--ink-2)]">
          <span className="chat-dots" aria-hidden>
            <span />
            <span />
            <span />
          </span>
          {s.thinking}
        </div>
      ) : showPreparing ? (
        <div className="flex items-center gap-1.5 text-[13px] text-[var(--ink-2)]">
          <span className="chat-dots" aria-hidden>
            <span />
            <span />
            <span />
          </span>
          {s.preparing}
        </div>
      ) : hasContent ? (
        // data-ph-mask keeps the streamed answer body out of session replay as a
        // second layer behind the transcript container's ph-no-capture.
        <div className="relative" data-ph-mask>
          {/* Clarify-back chips send the picked option as a new question — wired
              to the same sender as follow-ups, but only once the turn is done so
              they're inert mid-stream. */}
          <ChatMarkdown source={answerBody} onClarify={streaming ? undefined : onFollowup} lang={lang} streaming={streaming} lawCitations={lawCitations} />
          {streaming && <span className="chat-caret" aria-hidden />}
        </div>
      ) : hasShadow ? (
        // Grounding revision: keep the prior draft dimmed until the replacement lands.
        <div className="flex flex-col gap-1.5">
          <div className="relative opacity-60">
            <ChatMarkdown source={shadowBody} lang={lang} streaming={streaming} />
          </div>
          {turn.revising && (
            <div className="inline-flex w-fit items-center gap-1.5 text-[10.5px] text-[var(--ink-3)]">
              <span className="chat-dots" aria-hidden>
                <span />
                <span />
                <span />
              </span>
              <span>{s.verifying}</span>
            </div>
          )}
        </div>
      ) : turn.error ? (
        // No content at all — the error owns the bubble. A refusal ("declined")
        // suppresses Retry: retrying just re-refuses.
        <div className="flex items-center gap-2">
          <span className="text-[13px] text-[var(--ink-2)] italic">{errorMessage(turn.error, s, turn.errorReason)}</span>
          {turn.errorStatus ? (
            <span className="font-mono text-[10px] text-[var(--ink-3)]" title={turn.errorReason}>
              {turn.errorStatus}
            </span>
          ) : null}
          {turn.error !== "declined" && isLast && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-md px-2 py-0.5 text-[11px] font-mono uppercase tracking-wider text-[var(--accent)] hover:bg-[var(--accent-soft)]"
            >
              {s.retry}
            </button>
          )}
        </div>
      ) : !streaming && !turn.stopped ? (
        // Completed with no content, no error, no shadow → honest fallback instead
        // of a permanently blank bubble.
        <div className="flex items-center gap-2">
          <span className="text-[13px] text-[var(--ink-2)] italic">{s.emptyAnswer}</span>
          {isLast && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-md px-2 py-0.5 text-[11px] font-mono uppercase tracking-wider text-[var(--accent)] hover:bg-[var(--accent-soft)]"
            >
              {s.retry}
            </button>
          )}
        </div>
      ) : null}

      {/* Non-destructive late-error banner: an error arriving AFTER the answer
          streamed is a caveat below it, never a replacement. Retry suppressed for
          a refusal. */}
      {turn.error && hasContent && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[color-mix(in_srgb,var(--warn)_35%,transparent)] bg-[var(--warn-soft)] px-2.5 py-1.5 text-[12px] text-[var(--warn)]">
          <span aria-hidden>⚠</span>
          <span className="italic">{errorMessage(turn.error, s, turn.errorReason)}</span>
          {turn.errorStatus ? (
            <span className="font-mono text-[10px] text-[var(--ink-3)]" title={turn.errorReason}>
              {turn.errorStatus}
            </span>
          ) : null}
          {turn.error !== "declined" && isLast && (
            <button
              type="button"
              onClick={onRetry}
              className="ml-auto rounded-md px-2 py-0.5 text-[11px] font-mono uppercase tracking-wider text-[var(--accent)] hover:bg-[var(--accent-soft)]"
            >
              {s.retry}
            </button>
          )}
        </div>
      )}

      {/* Truncated answer — kept visible with a muted retry affordance on the
          latest turn; older truncated turns keep the disclosure, minus retry. */}
      {turn.truncated && hasContent && (
        isLast ? (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex w-fit items-center gap-1.5 text-[10.5px] text-[var(--ink-3)] hover:text-[var(--accent)]"
          >
            <span aria-hidden>⚠</span>
            <span>{s.truncatedAnswer}</span>
          </button>
        ) : (
          <div className="inline-flex w-fit items-center gap-1.5 text-[10.5px] text-[var(--ink-3)]">
            <span aria-hidden>⚠</span>
            <span>{s.truncatedAnswerNote}</span>
          </div>
        )
      )}

      {/* User pressed Detener — honest "incomplete" note (no retry: intentional). */}
      {turn.stopped && (
        <div className="inline-flex w-fit items-center gap-1.5 text-[10.5px] text-[var(--ink-3)]">
          <span aria-hidden>■</span>
          <span>{s.stoppedAnswer}</span>
        </div>
      )}

      {done && turn.sovereign && (
        <div className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
          <span aria-hidden>🔒</span>
          <span className="font-mono uppercase tracking-[0.12em]">{s.sovereignMode}</span>
        </div>
      )}

      {/* Evidence, rendered as what it actually is. The prose already carries
          every figure and its chip; these blocks stop three provenance classes
          from arriving looking identical: a LAW is shown as the norm (with its
          article text where the source publishes it) instead of a link to a
          ministry homepage, the PEOPLE the answer cited are shown as
          people you can go read, and a press/social signal is marked
          as a signal, never as verified data. */}
      {done && <ChatLaws citeIds={allCites} citations={citations} lang={lang} />}
      {done && <ChatPersonas citeIds={allCites} lang={lang} />}
      {done && <ChatNews citeIds={allCites} citations={citations} lang={lang} />}

      {done && turn.gap && <GapChip gap={turn.gap} lang={lang} />}

      {done && (
        <AnswerActions
          turn={turn}
          question={question}
          citations={citations}
          lang={lang}
          onFeedback={(v) => onFeedback(turn.id, v)}
        />
      )}

      {/* Collapsed citation appendix: numbered refs matching the briefing and
          the workbook, links graded by specificity, and any cited id with no
          record kept visible as [?]. */}
      {done && <CiteAppendix content={turn.content} citations={citations} />}

      {/* Follow-ups: the model's own, or — when it produced none and this is the
          newest turn — the page/section-aware starters, so an answer is never a
          dead end. */}
      {done && shouldShowAnswerFollowups(turn.content, priorSubstantiveCount) && (() => {
        const fromModel = turn.followups && turn.followups.length > 0;
        const chips = fromModel ? turn.followups! : isLast ? (suggested ?? []).slice(0, 3) : [];
        if (!chips.length) return null;
        return (
        <div className="mt-1">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)] mb-1.5">
            {fromModel ? s.followupsLabel : s.suggestedForSection}
          </p>
          <div className="flex flex-col gap-1.5">
            {chips.map((q, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onFollowup(q)}
                className="text-left rounded-lg border border-[var(--hairline)] bg-[var(--paper)] hover:bg-[var(--paper-2)] hover:border-[color-mix(in_srgb,var(--accent)_30%,transparent)] px-2.5 py-1.5 text-[12.5px] leading-5 text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
        );
      })()}
    </div>
  );
}

// Memoized so a completed turn doesn't re-render on every streaming token of the
// active turn. Effective only because ChatPanel passes STABLE handlers (useCallback)
// and the store preserves object identity for unchanged turns.
export const ChatMessage = memo(ChatMessageInner);
