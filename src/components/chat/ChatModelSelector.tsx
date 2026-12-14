import { useEffect, useId, useRef, useState } from "react";
import {
  CHAT_MODEL_OPTIONS,
  CHAT_MODEL_OPTIONS_DISPLAY,
  chatModelLabel,
  loadChatModel,
  saveChatModel,
  type ChatModelOption,
} from "@/lib/chat-models";

interface Props {
  value: string;
  onChange: (id: string) => void;
  /** Accessible name for the trigger (localized). */
  label: string;
  disabled?: boolean;
}

/** Compact model picker next to Send — Cursor-style: current name + menu. */
export function ChatModelSelector({ value, onChange, label, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const current = CHAT_MODEL_OPTIONS.find((m) => m.id === value) ?? CHAT_MODEL_OPTIONS.find((m) => m.default)!;

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Dismiss the topmost layer only. The panel's own Esc handler sits on
      // window, one hop further along the bubble path than this one on
      // document, so without stopping here a single Esc closed the menu *and*
      // the whole chat panel underneath it.
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const pick = (opt: ChatModelOption) => {
    onChange(opt.id);
    saveChatModel(opt.id);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={label}
        title={label}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex max-w-[11rem] sm:max-w-[14rem] items-center gap-1 rounded-xl border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-2.5 text-left text-[12px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--paper-2)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        <span className="truncate">{chatModelLabel(current.id)}</span>
        <span aria-hidden className="text-[10px] text-[var(--ink-3)]">
          {open ? "▴" : "▾"}
        </span>
      </button>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          className="absolute bottom-[calc(100%+6px)] left-0 z-20 min-w-[12rem] max-w-[18rem] overflow-hidden rounded-xl border border-[var(--hairline)] bg-[var(--paper)] shadow-[var(--shadow-md)] py-1"
        >
          {CHAT_MODEL_OPTIONS_DISPLAY.map((opt) => {
            const selected = opt.id === value;
            return (
              <li key={opt.id} role="option" aria-selected={selected}>
                <button
                  type="button"
                  onClick={() => pick(opt)}
                  className={`w-full px-3 py-2 text-left text-[12.5px] transition-colors ${
                    selected
                      ? "bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                      : "text-[var(--ink)] hover:bg-[var(--paper-2)]"
                  }`}
                >
                  {opt.label}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Hook: hydrate from localStorage once on the client. */
export function useChatModelPreference(): [string, (id: string) => void] {
  const [model, setModel] = useState(loadChatModel);
  const set = (id: string) => {
    setModel(id);
    saveChatModel(id);
  };
  return [model, set];
}
