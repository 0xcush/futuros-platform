// /chat — account conversation history: the sidebar lists persisted
// conversations (grouped by day, searchable, scope filter), the thread renders
// the loaded conversation with the same ChatMessage the panel uses (citations,
// viz, trust badge, follow-ups, feedback), and the composer continues it.
// The floating launcher is hidden here (ChatLauncher) because this page IS the chat.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ConversationSummary } from "@server/chat/types";
import { PageShell } from "@/components/PageShell";
import { useCitations } from "@/components/citations/CitationDrawer";
import { ChatMessage } from "@/components/chat/ChatMessage";
import { ChatModelSelector, useChatModelPreference } from "@/components/chat/ChatModelSelector";
import { ConversationSidebar } from "@/components/chat/ConversationSidebar";
import { registerInto } from "@/components/chat/register-citations";
import { isSubstantiveAssistantAnswer } from "@/components/chat/answer-substance";
import { toast } from "@/components/ui/Toast";
import { useLang, useT } from "@/i18n/I18nProvider";
import { beginTrackedChatTurn, trackChatModelSelect } from "@/lib/chat-analytics";
import { filterByTitle, groupConversationsByDay } from "@/lib/conversation-groups";
import {
  ConversationsApiError,
  deleteConversation,
  listConversations,
  renameConversation,
  setConversationVisibility,
  type ListScope,
} from "@/lib/conversations-api";
import { useChatStore } from "@/store/chatStore";

export function ChatPage() {
  const t = useT();
  const { lang } = useLang();
  const { registerCitations } = useCitations();
  const qc = useQueryClient();

  const turns = useChatStore((st) => st.turns);
  const streaming = useChatStore((st) => st.streaming);
  const citations = useChatStore((st) => st.citations);
  const conversationId = useChatStore((st) => st.conversationId);
  const conversationTitle = useChatStore((st) => st.conversationTitle);
  const loadingConversation = useChatStore((st) => st.loadingConversation);
  const send = useChatStore((st) => st.send);
  const stop = useChatStore((st) => st.stop);
  const reset = useChatStore((st) => st.reset);
  const retryLast = useChatStore((st) => st.retryLast);
  const setFeedback = useChatStore((st) => st.setFeedback);
  const loadConversation = useChatStore((st) => st.loadConversation);
  const ensureHydrated = useChatStore((st) => st.ensureHydrated);
  const setConversationTitle = useChatStore((st) => st.setConversationTitle);
  const setContext = useChatStore((st) => st.setContext);

  const [scope, setScope] = useState<ListScope>("personal");
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [chatModel, setChatModel] = useChatModelPreference();
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setContext({ route: "/chat" });
    void ensureHydrated();
  }, [setContext, ensureHydrated]);

  // Restored/loaded turns carry [[cite:id]] tokens; the in-memory registry
  // starts empty on a reload, so register the thread's citations once.
  useEffect(() => {
    if (citations.length) registerInto(registerCitations, citations);
  }, [citations, registerCitations]);

  const list = useQuery({ queryKey: ["conversations", scope], queryFn: () => listConversations({ scope }), retry: false });
  const invalidate = useCallback(() => void qc.invalidateQueries({ queryKey: ["conversations"] }), [qc]);
  // A finished turn, an adopted id or a new title changes the list.
  useEffect(() => {
    if (!streaming) invalidate();
  }, [streaming, conversationId, conversationTitle, invalidate]);

  const groups = useMemo(() => groupConversationsByDay(filterByTitle(list.data ?? [], q)), [list.data, q]);
  const listError = list.error instanceof ConversationsApiError && list.error.status === 401 ? t("routes-chat.error_auth") : list.error ? t("routes-chat.error_load") : null;

  const openConversation = async (id: string) => {
    setListOpen(false);
    const cites = await loadConversation(id);
    registerInto(registerCitations, cites);
  };
  const rename = async (c: ConversationSummary) => {
    const next = window.prompt(t("routes-chat.rename_prompt"), c.title);
    if (next === null) return;
    const clean = next.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!clean || clean === c.title) return;
    try {
      await renameConversation(c.id, clean);
      if (c.id === conversationId) setConversationTitle(clean);
      invalidate();
    } catch {
      toast(t("routes-chat.error_action"), { tone: "error" });
    }
  };
  const remove = async (c: ConversationSummary) => {
    if (!window.confirm(t("routes-chat.delete_confirm"))) return;
    try {
      await deleteConversation(c.id);
      if (c.id === conversationId) reset();
      invalidate();
    } catch {
      toast(t("routes-chat.error_action"), { tone: "error" });
    }
  };
  const toggleShare = async (c: ConversationSummary) => {
    try {
      await setConversationVisibility(c.id, c.visibility === "org" ? "private" : "org");
      invalidate();
    } catch (e) {
      const noOrg = e instanceof ConversationsApiError && e.status === 409;
      toast(noOrg ? t("routes-chat.no_org") : t("routes-chat.error_action"), { tone: "warn" });
    }
  };

  const submit = (text: string, via: "typed" | "followup" = "typed") => {
    const value = text.trim();
    const st = useChatStore.getState();
    if (!value || st.streaming) return;
    const generationId = beginTrackedChatTurn(
      { length: value.length, lang, follow_up: st.turns.length > 0, route: "/chat", model: chatModel },
      { surface: "launcher", via },
    );
    setDraft("");
    void send(value, lang, (items) => registerInto(registerCitations, items), undefined, generationId, chatModel);
  };
  const retry = () => void retryLast(lang, (items) => registerInto(registerCitations, items));

  const hasTurns = turns.length > 0;

  return (
    <PageShell crumb={t("routes-chat.crumb")} title={t("routes-chat.title")} width="wide">
      <p className="mb-5 max-w-[720px] text-sm opacity-70">{t("routes-chat.intro")}</p>
      <div className="grid gap-4 md:grid-cols-[18rem_minmax(0,1fr)] md:items-start">
        <div className="md:hidden">
          <button
            type="button"
            onClick={() => setListOpen((v) => !v)}
            aria-expanded={listOpen}
            className="rounded-lg border border-[var(--hairline)] px-3 py-1.5 text-[12px] font-mono uppercase tracking-wider text-[var(--ink-2)]"
          >
            {t("routes-chat.toggle_list")}
          </button>
        </div>
        <div className={`${listOpen ? "block" : "hidden"} md:block`}>
          <ConversationSidebar
            groups={groups}
            activeId={conversationId}
            scope={scope}
            onScope={setScope}
            q={q}
            onQ={setQ}
            loading={list.isLoading}
            error={listError}
            onOpen={openConversation}
            onNew={() => {
              reset();
              setListOpen(false);
              inputRef.current?.focus();
            }}
            onRename={rename}
            onDelete={remove}
            onToggleShare={toggleShare}
            onRetryList={() => void list.refetch()}
          />
        </div>

        <section
          aria-label={t("routes-chat.thread_label")}
          className="flex min-h-[60vh] min-w-0 flex-col rounded-2xl border border-[var(--hairline)] bg-[var(--bg)]"
        >
          <header className="flex items-center justify-between gap-3 border-b border-[var(--hairline)] px-4 py-3">
            <h2 className="truncate text-[14px] font-semibold text-[var(--ink)]">{conversationTitle ?? t("routes-chat.new")}</h2>
            {hasTurns && (
              <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                {conversationId ? t("routes-chat.saved_note") : t("routes-chat.unsaved_note")}
              </span>
            )}
          </header>

          {/* ph-no-capture: chat text is PII and never reaches session replay. */}
          <div role="log" aria-live="off" aria-label={t("routes-chat.thread_label")} className="ph-no-capture flex-1 space-y-6 px-4 py-6 sm:px-6">
            {loadingConversation ? (
              <p className="text-sm opacity-60">{t("routes-chat.loading")}</p>
            ) : !hasTurns ? (
              <p className="text-sm opacity-60">{t("routes-chat.empty_thread")}</p>
            ) : (
              turns.map((turn, i) => {
                const isLast = i === turns.length - 1;
                const priorSubstantiveCount = turns
                  .slice(0, i)
                  .filter((x) => x.role === "assistant" && isSubstantiveAssistantAnswer(x.content)).length;
                return (
                  <ChatMessage
                    key={turn.id}
                    turn={turn}
                    lang={lang}
                    streaming={streaming && isLast && turn.role === "assistant"}
                    isLast={isLast}
                    question={i > 0 && turns[i - 1].role === "user" ? turns[i - 1].content : ""}
                    citations={citations}
                    priorSubstantiveCount={priorSubstantiveCount}
                    onFollowup={(fq) => submit(fq, "followup")}
                    onRetry={retry}
                    onFeedback={setFeedback}
                  />
                );
              })
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit(draft);
            }}
            className="flex flex-wrap items-end gap-2 border-t border-[var(--hairline)] px-4 py-3"
          >
            <textarea
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit(draft);
                }
              }}
              rows={1}
              enterKeyHint="send"
              placeholder={t("routes-chat.placeholder")}
              aria-label={t("routes-chat.placeholder")}
              className="max-h-32 min-w-[12rem] flex-1 resize-none rounded-xl border border-[var(--hairline)] bg-[var(--paper)] px-3 py-2.5 text-[14px] leading-5 text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[color-mix(in_srgb,var(--accent)_45%,transparent)] focus:outline-none"
            />
            {streaming ? (
              <button
                type="button"
                onClick={stop}
                className="shrink-0 rounded-xl border border-[var(--hairline)] px-3 py-2.5 text-[13px] font-medium text-[var(--ink-2)] hover:bg-[var(--paper-2)] hover:text-[var(--ink)]"
              >
                {t("routes-chat.stop")}
              </button>
            ) : (
              <>
                <ChatModelSelector
                  value={chatModel}
                  onChange={(m) => {
                    trackChatModelSelect(m);
                    setChatModel(m);
                  }}
                  label={t("routes-chat.filter_label")}
                  disabled={streaming}
                />
                <button
                  type="submit"
                  disabled={!draft.trim()}
                  className="shrink-0 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-[13px] font-medium text-[var(--bg)] transition-colors hover:bg-[var(--accent-2)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("routes-chat.send")}
                </button>
              </>
            )}
          </form>
        </section>
      </div>
    </PageShell>
  );
}