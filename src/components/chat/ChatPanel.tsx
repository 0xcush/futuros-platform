import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import type { ChatCitation } from "@server/chat/types";
import type { Citation } from "@/types/parameter";
import { useLang, useT } from "@/i18n/I18nProvider";
import { useCitations } from "@/components/citations/CitationDrawer";
import { CitationLegend } from "@/components/citations/CitationLegend";
import { useChatStore } from "@/store/chatStore";
import {
  beginTrackedChatTurn,
  trackChatCorpusToggle,
  trackChatEmpty,
  trackChatModelSelect,
  trackChatShare,
} from "@/lib/chat-analytics";
import { copyToClipboard, type ExportTurn } from "@/lib/chat-export";
import { CHAT_STRINGS, errorMessage } from "./strings";
import { isSubstantiveAssistantAnswer } from "./answer-substance";
import { ChatMessage } from "./ChatMessage";
import { ChatModelSelector, useChatModelPreference } from "./ChatModelSelector";
import { buildShareUrlWithFallback } from "./share";
import { FOCUSABLE_SELECTOR, nextTrapIndex } from "./a11y";
import { registerInto } from "./register-citations";
import { starterQuestions, useCatalog, useCorpusScale, useVisibleSection } from "./suggested";

// Re-exported so existing importers keep one chokepoint (see register-citations.ts).
export { registerInto };

export function ChatPanel() {
  const { lang } = useLang();
  const t = useT();
  const s = CHAT_STRINGS[lang];
  const { registerCitations } = useCitations();

  const open = useChatStore((st) => st.open);
  const closePanel = useChatStore((st) => st.closePanel);
  const turns = useChatStore((st) => st.turns);
  const streaming = useChatStore((st) => st.streaming);
  const context = useChatStore((st) => st.context);
  const citations = useChatStore((st) => st.citations);

  // Session turns rehydrate from sessionStorage on reload, but the in-memory
  // CitationRegistryProvider starts empty. Without this, every [[cite:id]] in a
  // restored answer shows "Referencia no disponible" even when the real World
  // Bank / CEPAL record is sitting in `citations`. Share links already register
  // in ChatLauncher; keep the same mapping here for the ordinary restore path.
  useEffect(() => {
    if (citations.length) registerInto(registerCitations, citations);
  }, [citations, registerCitations]);

  const send = useChatStore((st) => st.send);
  const stop = useChatStore((st) => st.stop);
  const reset = useChatStore((st) => st.reset);
  const retryLast = useChatStore((st) => st.retryLast);
  const setFeedback = useChatStore((st) => st.setFeedback);
  const corpusOnly = useChatStore((st) => st.corpusOnly);
  const toggleCorpusOnly = useChatStore((st) => st.toggleCorpusOnly);
  const suggestSeed = useChatStore((st) => st.suggestSeed);

  const cat = useCatalog();
  const scale = useCorpusScale();
  // The section the reader was last looking at BEHIND the panel (the panel is a
  // modal over the page, so the page's own scroll position is what the starters
  // should track). Read once per route + scroll, never written.
  const section = useVisibleSection(context.route, open);
  const starters = useMemo(
    () => starterQuestions(context, lang, cat, suggestSeed, section),
    [context, lang, cat, suggestSeed, section],
  );

  const [draft, setDraft] = useState("");
  const [shareFlash, setShareFlash] = useState<{ msg: string; ok: boolean } | null>(null);
  const [reserve, setReserve] = useState(0);
  const [showJump, setShowJump] = useState(false);
  const [chatModel, setChatModel] = useChatModelPreference();
  // Screen-reader announcements for stream state. Streamed tokens are far too
  // chatty for a live region, so we announce only the transitions (started /
  // done / failed) through one polite status node.
  const [srStatus, setSrStatus] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pinRef = useRef<HTMLDivElement>(null); // wraps the latest user question
  const prevLen = useRef(0);
  const wasOpen = useRef(false);
  const wasStreaming = useRef(false);

  const lastUserIndex = (() => {
    for (let i = turns.length - 1; i >= 0; i--) if (turns[i].role === "user") return i;
    return -1;
  })();

  // Citations streamed back are registered into the app-wide registry so the
  // [[cite:id]] chips in answers resolve to the existing SourceTrace drawer.
  // Stable across streaming re-renders: reads the volatile streaming/turns/context
  // from the store at call-time instead of via deps, so its identity doesn't change
  // per token. That's what lets React.memo(ChatMessage) skip completed turns while
  // the active turn streams. Passed to every ChatMessage as onFollowup.
  const submit = useCallback(
    (text: string, mode?: "briefing", via: "typed" | "starter" | "followup" = "typed") => {
      const value = text.trim();
      const st = useChatStore.getState();
      if (!value) {
        trackChatEmpty("launcher");
        return;
      }
      if (st.streaming) return;
      // `chat_query` stays shape-only (existing). `chat_submit` is the funnel
      // step. The question text is captured server-side on `chat_generation`.
      const generationId = beginTrackedChatTurn(
        {
          length: value.length,
          lang,
          follow_up: st.turns.length > 0,
          mode,
          route: st.context.route,
          country: st.context.country,
          parameter: st.context.parameter,
          model: chatModel,
        },
        { surface: "launcher", via },
      );
      setDraft("");
      void send(value, lang, (items) => registerInto(registerCitations, items), mode, generationId, chatModel);
    },
    [lang, send, registerCitations, chatModel],
  );

  const retry = useCallback(
    () => void retryLast(lang, (items) => registerInto(registerCitations, items)),
    [lang, retryLast, registerCitations],
  );

  const flashShare = (msg: string, ok: boolean) => {
    setShareFlash({ msg, ok });
    setTimeout(() => setShareFlash(null), ok ? 1400 : 2600);
  };

  const shareConversation = async () => {
    const transcript: ExportTurn[] = turns
      .filter((t) => t.content.trim())
      .map((t) => ({ role: t.role, content: t.content }));
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    // Over the URL byte cap the builder drops the oldest turns until it fits;
    // every outcome gets visible feedback — a silent no-op on a long
    // conversation reads as a broken button.
    const result = buildShareUrlWithFallback(transcript, citations, lang, origin);
    if (!result) {
      trackChatShare({ ok: false, reason: "too_long", turns: transcript.length });
      flashShare(s.shareTooLong, false);
      return;
    }
    if (!(await copyToClipboard(result.url))) {
      trackChatShare({ ok: false, reason: "clipboard", turns: transcript.length });
      flashShare(s.copyFailed, false);
      return;
    }
    trackChatShare({ ok: true, dropped: result.dropped, turns: transcript.length });
    flashShare(result.dropped > 0 ? s.linkCopiedPartial : s.linkCopied, true);
  };

  const nearBottom = () => {
    const el = scrollRef.current;
    return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };
  const scrollToBottom = (smooth = true) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  };
  const onScroll = () => {
    const el = scrollRef.current;
    if (el) setShowJump(el.scrollHeight - el.scrollTop - el.clientHeight > 160);
  };

  // Scroll behaviour (ChatGPT-style): on a NEW question, reserve a viewport's
  // worth of space beneath it and pin the question to the top — the answer then
  // streams into that space without the viewport chasing each token. While the
  // question is still on screen we NEVER follow the stream (that chase is what used
  // to scroll the question off the top and cut it off); we only start following once
  // the user has scrolled past their own question.
  useEffect(() => {
    const el = scrollRef.current;
    if (!open || !el) {
      if (!open) wasOpen.current = false;
      return;
    }
    // Panel just opened (or reopened) → show the latest, don't pin.
    if (!wasOpen.current) {
      wasOpen.current = true;
      prevLen.current = turns.length;
      requestAnimationFrame(() => scrollToBottom(false));
      return;
    }
    const grew = turns.length > prevLen.current;
    prevLen.current = turns.length;
    if (grew) {
      const pin = pinRef.current;
      if (pin && turns.length > 1) {
        // Reserve = viewport minus the question's height, so question-at-top +
        // answer area together fill the screen (and shrink the gap as it grows).
        setReserve(Math.max(240, el.clientHeight - pin.getBoundingClientRect().height - 32));
        requestAnimationFrame(() => {
          const delta = pin.getBoundingClientRect().top - el.getBoundingClientRect().top - 16;
          el.scrollTop += delta;
        });
      } else {
        scrollToBottom(false);
      }
    } else if (streaming && nearBottom()) {
      // Follow the streaming answer ONLY once the user has scrolled past their own
      // question. While the question is still on screen, do not chase tokens — that
      // chase is exactly what scrolled the original question off the top and cut it
      // off. The pinned question stays put; the answer fills the reserved space below.
      const pin = pinRef.current;
      const questionOnScreen = !!pin && pin.getBoundingClientRect().top >= el.getBoundingClientRect().top - 4;
      if (!questionOnScreen) scrollToBottom(true);
    }
    // Keep the jump-to-bottom affordance in sync with content GROWTH: onScroll only
    // fires on real scroll events, so during a long PINNED answer (we don't chase
    // while the question is on screen) the button would otherwise never appear and
    // the user would have no way to follow. showJump isn't an effect dep → no loop.
    if (streaming) setShowJump(el.scrollHeight - el.scrollTop - el.clientHeight > 160);
  }, [turns, open, streaming]);

  // Modal focus contract: move focus into the dialog on open, give it back on
  // close. The launcher button unmounts while the panel is open, so the saved
  // element can be gone by close time — fall back to the (remounted) launcher
  // via its data hook rather than dropping focus on <body>, which strands
  // keyboard and screen-reader users at the top of the page.
  useEffect(() => {
    if (!open) return;
    const prior = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    inputRef.current?.focus();
    return () => {
      if (prior?.isConnected) prior.focus();
      else document.querySelector<HTMLElement>("[data-chat-launcher]")?.focus();
    };
  }, [open]);

  // Esc closes.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePanel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closePanel]);

  // Trap Tab inside the dialog (aria-modal alone does not stop the keyboard):
  // without this, Tab walks into the occluded app behind the backdrop. Runs on
  // the aside so it never interferes with focus elsewhere in the app.
  const onTrapKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Tab") return;
    const root = asideRef.current;
    if (!root) return;
    const focusables = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      // offsetParent null → display:none (hidden action inside a closed
      // <details>, etc.); position:fixed elements are all inside the aside.
      (el) => el.offsetParent !== null,
    );
    const active = document.activeElement;
    const idx = active instanceof HTMLElement ? focusables.indexOf(active) : -1;
    const next = nextTrapIndex(focusables.length, idx, e.shiftKey);
    if (next !== null) {
      e.preventDefault();
      focusables[next].focus();
    }
  };

  // Announce stream transitions to assistive tech: the streamed answer itself
  // is silent for AT users otherwise. Errors that ended a turn with no content
  // are announced with the same honest copy the bubble shows.
  useEffect(() => {
    if (streaming) {
      if (!wasStreaming.current) setSrStatus(s.thinking);
      wasStreaming.current = true;
      return;
    }
    if (!wasStreaming.current) return;
    wasStreaming.current = false;
    const last = turns[turns.length - 1];
    if (last?.role === "assistant" && last.error && !last.content.trim()) {
      setSrStatus(errorMessage(last.error, s, last.errorReason));
    } else {
      setSrStatus(s.answerReady);
    }
  }, [streaming, turns, s]);

  if (!open) return null;

  const hasTurns = turns.length > 0;

  return (
    <>
      {/* Dimmed + blurred backdrop — the app stays visible around and through it. */}
      <div
        className="fixed inset-0 z-[60] bg-[var(--scrim)] backdrop-blur-md chat-fade"
        onClick={closePanel}
        aria-hidden
      />
      {/* Large floating surface — covers most of the screen, margins let the app show. */}
      <aside
        ref={asideRef}
        data-tour="chat-panel"
        role="dialog"
        aria-modal="true"
        aria-label={s.title}
        onKeyDown={onTrapKeyDown}
        className="fixed z-[61] flex flex-col overflow-hidden bg-[var(--bg)] border border-[var(--hairline)] shadow-[var(--shadow-lg)] chat-slide
                   inset-x-0 bottom-0 top-[6vh] rounded-t-2xl
                   sm:inset-4 sm:top-4 sm:rounded-2xl
                   lg:inset-y-6 lg:inset-x-[6vw] xl:inset-x-[10vw]"
      >
        {/* Polite one-line announcer for AT users: stream started / answer
            ready / failed. Visually hidden; token deltas never land here. */}
        <div role="status" aria-live="polite" className="sr-only">
          {srStatus}
        </div>
        {/* Header */}
        <header className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-[var(--hairline)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-[14px]" aria-hidden>✦</span>
            <div className="min-w-0">
              <h2 className="text-[14px] font-semibold leading-tight text-[var(--ink)] truncate">{s.title}</h2>
              <p className="text-[11px] leading-tight text-[var(--ink-3)] truncate">{s.subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Link
              to="/chat"
              onClick={closePanel}
              className="rounded-md px-2 py-1 text-[11px] font-mono uppercase tracking-wider text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--paper-2)]"
            >
              {s.history}
            </Link>
            {hasTurns && (
              <>
                <button
                  type="button"
                  onClick={shareConversation}
                  title={s.shareConvo}
                  className={`rounded-md px-2 py-1 text-[11px] font-mono uppercase tracking-wider hover:bg-[var(--paper-2)] ${
                    shareFlash && !shareFlash.ok ? "text-[var(--warn)]" : "text-[var(--ink-2)] hover:text-[var(--ink)]"
                  }`}
                >
                  {shareFlash ? shareFlash.msg : s.shareConvo}
                </button>
                <button
                  type="button"
                  onClick={reset}
                  className="rounded-md px-2 py-1 text-[11px] font-mono uppercase tracking-wider text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--paper-2)]"
                >
                  {s.clear}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={closePanel}
              aria-label={t("a11y.close")}
              className="rounded-md w-7 h-7 grid place-items-center text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--paper-2)]"
            >
              ✕
            </button>
          </div>
        </header>

        {/* Messages — centered reading column inside the wide surface */}
        <div className="relative flex-1 min-h-0">
        <div ref={scrollRef} onScroll={onScroll} className="absolute inset-0 overflow-y-auto">
          {/* role=log gives AT users a navigable transcript landmark; its
              implicit live-region is switched OFF because per-token mutations
              would be read aloud — completion is announced by the status node.
              `ph-no-capture` fully excludes this container and its subtree from
              PostHog session replay, so the reader's questions and the streamed
              answers never leave the browser (privacy: chat text is PII). */}
          <div role="log" aria-live="off" aria-label={s.title} className="ph-no-capture mx-auto w-full max-w-3xl px-4 sm:px-6 py-6 space-y-6">
            {!hasTurns ? (
              <div className="flex flex-col gap-7 pt-6 sm:pt-12">
                <div className="max-w-xl">
                  <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-[var(--accent)] mb-2.5">
                    Futuros · {s.consulting}
                  </p>
                  <h3 className="text-[22px] sm:text-[27px] font-semibold leading-snug text-[var(--ink)]">
                    {s.tagline}
                  </h3>
                  <p className="mt-3 text-[13.5px] leading-6 text-[var(--ink-2)]">{s.emptyHint}</p>
                  <p className="mt-2.5 inline-flex items-center gap-1.5 text-[12px] text-[var(--ink-3)]">
                    <span className="text-[var(--color-cite)]" aria-hidden>§</span>
                    {s.groundedNote}
                  </p>
                  {/* the provenance key, before the first question is
                      asked. Blue = inside the verified corpus; gold = an outside
                      lookup we did not verify. Learning the code from the answer
                      is too late, so it is stated up front. */}
                  <CitationLegend className="mt-2.5" />
                  {scale && (
                    <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--ink-3)]">
                      <span className="font-mono uppercase tracking-[0.14em] text-[var(--accent)]">{s.verifiedCorpus}</span>
                      <span className="text-[var(--hairline)]">·</span>
                      <span className="text-[var(--ink-2)]">{scale.datasets} datasets</span>
                      <span className="text-[var(--hairline)]">·</span>
                      <span className="text-[var(--ink-2)]">{scale.countries} {s.countriesWord}</span>
                      <span className="text-[var(--hairline)]">·</span>
                      <span className="text-[var(--ink-2)]">{scale.parameters} {s.parametersWord}</span>
                      <span className="text-[var(--hairline)]">·</span>
                      <span>{s.everyFigureCited}</span>
                    </p>
                  )}
                </div>
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--ink-3)] mb-2.5">
                    {section ? s.suggestedForSection : s.starters}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {starters.map((q, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => submit(q, undefined, "starter")}
                        className="group flex items-center justify-between gap-2 text-left rounded-xl border border-[var(--hairline)] bg-[var(--paper)] hover:bg-[var(--paper-2)] hover:border-[color-mix(in_srgb,var(--accent)_35%,transparent)] px-3.5 py-3 text-[13px] leading-5 text-[var(--ink)] transition-colors"
                      >
                        <span>{q}</span>
                        <span className="shrink-0 text-[var(--ink-3)] group-hover:text-[var(--accent)] transition-colors" aria-hidden>→</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              turns.map((turn, i) => {
                const isLast = i === turns.length - 1;
                const applyReserve = isLast && turn.role === "assistant" && reserve > 0;
                const priorSubstantiveCount = turns
                  .slice(0, i)
                  .filter((t) => t.role === "assistant" && isSubstantiveAssistantAnswer(t.content))
                  .length;
                return (
                  <div
                    key={turn.id}
                    ref={i === lastUserIndex ? pinRef : undefined}
                    style={applyReserve ? { minHeight: reserve } : undefined}
                  >
                    <ChatMessage
                      turn={turn}
                      lang={lang}
                      streaming={streaming && isLast && turn.role === "assistant"}
                      isLast={isLast}
                      question={i > 0 && turns[i - 1].role === "user" ? turns[i - 1].content : ""}
                      citations={citations}
                      // Only the newest turn needs them; a stable `undefined`
                      // elsewhere keeps React.memo(ChatMessage) effective.
                      suggested={isLast ? starters : undefined}
                      priorSubstantiveCount={priorSubstantiveCount}
                      onFollowup={(q) => submit(q, undefined, "followup")}
                      onRetry={retry}
                      onFeedback={setFeedback}
                    />
                  </div>
                );
              })
            )}
          </div>
        </div>
        {showJump && (
          <button
            type="button"
            onClick={() => scrollToBottom(true)}
            aria-label={s.scrollToBottom}
            title={s.scrollToBottom}
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 grid h-9 w-9 place-items-center rounded-full bg-[var(--paper-2)] border border-[var(--hairline)] shadow-[var(--shadow-md)] text-[15px] text-[var(--ink)] hover:bg-[var(--paper)] hover:text-[var(--accent)] transition-colors chat-fade"
          >
            ↓
          </button>
        )}
        </div>

        {/* Composer — centered to match the reading column */}
        <div className="shrink-0 border-t border-[var(--hairline)] bg-[var(--bg)]">
          <div className="mx-auto w-full max-w-3xl px-4 sm:px-6 py-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit(draft);
            }}
            className="flex flex-wrap items-end gap-2"
          >
            <textarea
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // Enter mid-IME-composition (es/pt dead keys, CJK) is the IME
                // confirming a candidate, not the user submitting: swallowing it
                // used to fire half-typed questions. 229 is the legacy keyCode
                // engines report for composition events.
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit(draft);
                }
              }}
              rows={1}
              enterKeyHint="send"
              placeholder={!hasTurns && starters[0] ? starters[0] : s.placeholder}
              className="flex-1 min-w-[12rem] resize-none max-h-32 rounded-xl bg-[var(--paper)] border border-[var(--hairline)] focus:border-[color-mix(in_srgb,var(--accent)_45%,transparent)] focus:outline-none px-3 py-2.5 text-[14px] leading-5 text-[var(--ink)] placeholder:text-[var(--ink-3)]"
            />
            {streaming ? (
              <button
                type="button"
                onClick={stop}
                className="shrink-0 rounded-xl px-3 py-2.5 text-[13px] font-medium border border-[var(--hairline)] text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--paper-2)]"
              >
                {s.stop}
              </button>
            ) : (
              <>
                <ChatModelSelector
                  value={chatModel}
                  onChange={(m) => {
                    trackChatModelSelect(m);
                    setChatModel(m);
                  }}
                  label={s.modelSelector}
                  disabled={streaming}
                />
                <button
                  type="submit"
                  disabled={!draft.trim()}
                  className="shrink-0 rounded-xl px-4 py-2.5 text-[13px] font-medium bg-[var(--accent)] text-[var(--bg)] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[var(--accent-2)] transition-colors"
                >
                  {s.send}
                </button>
              </>
            )}
          </form>
          <div className="mt-2 flex items-center justify-between gap-3">
            <p className="text-[10px] leading-4 text-[var(--ink-3)]">{s.disclaimer}</p>
            <button
              type="button"
              role="switch"
              aria-checked={corpusOnly}
              onClick={() => {
                trackChatCorpusToggle(!corpusOnly);
                toggleCorpusOnly();
              }}
              title={s.corpusOnlyHint}
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-mono uppercase tracking-[0.12em] transition-colors ${
                corpusOnly
                  ? "border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--ink-2)]"
              }`}
            >
              <span aria-hidden>{corpusOnly ? "●" : "○"}</span>
              {s.corpusOnlyLabel}
            </button>
          </div>
          </div>
        </div>
      </aside>
    </>
  );
}
