import { useState, useRef, useEffect } from "react";
import {
  ENGAGEMENT_STATES,
  type EngagementState,
} from "@/types/persona-profile";
import {
  setEngagement,
  useEngagement,
} from "@/lib/persona-store-local";
import { useT } from "@/i18n/I18nProvider";

interface Props {
  personaId: string;
  /** Render a smaller pill (used inside cards). Default false (full chip with editor). */
  compact?: boolean;
}

const STATE_TONE: Record<EngagementState, string> = {
  cold: "bg-[var(--paper)] text-[var(--ink-3)] border-[var(--hairline)]",
  introduced: "bg-[var(--paper-2)] text-[var(--ink-2)] border-[var(--accent-2)]/40",
  engaged: "bg-[var(--accent-2)]/10 text-[var(--accent-2)] border-[var(--accent-2)]/60",
  champion: "bg-[var(--accent)]/10 text-[var(--accent)] border-[var(--accent)]/70",
};

export function EngagementChip({ personaId, compact = false }: Props) {
  const t = useT();
  const stateLabel = (s: EngagementState) =>
    t(`components-persona-EngagementChip.state_${s}`);
  const record = useEngagement(personaId);
  const state: EngagementState = record?.state ?? "cold";
  const [open, setOpen] = useState(false);
  const [pendingState, setPendingState] = useState<EngagementState>(state);
  const [note, setNote] = useState(record?.note ?? "");
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setPendingState(state);
    setNote(record?.note ?? "");
  }, [record?.state, record?.note, state]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  if (compact) {
    return (
      <span
        className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider border rounded-[2px] ${STATE_TONE[state]}`}
        title={
          record?.updated_at
            ? t("components-persona-EngagementChip.updated_title", {
                date: record.updated_at.slice(0, 10),
              })
            : t("components-persona-EngagementChip.cold_title")
        }
      >
        {stateLabel(state)}
      </span>
    );
  }

  return (
    <div className="relative inline-block" ref={ref}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono uppercase tracking-wider border rounded-[2px] transition-colors hover:opacity-90 ${STATE_TONE[state]}`}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80" />
        {stateLabel(state)}
        <span className="opacity-60">▾</span>
      </button>

      {open && (
        <div
          className="absolute right-0 top-full mt-1 z-30 w-72 max-w-[calc(100vw-24px)] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 space-y-2"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="kicker">{t("components-persona-EngagementChip.relationship_state")}</p>
          <div className="grid grid-cols-2 gap-1.5">
            {ENGAGEMENT_STATES.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setPendingState(s)}
                className={`px-2 py-1 text-[11px] font-mono uppercase tracking-wider border rounded-[2px] ${
                  pendingState === s
                    ? STATE_TONE[s]
                    : "bg-[var(--paper)] text-[var(--ink-3)] border-[var(--hairline)] hover:border-[var(--accent)]/40"
                }`}
              >
                {stateLabel(s)}
              </button>
            ))}
          </div>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("components-persona-EngagementChip.note_placeholder")}
            rows={2}
            className="w-full text-[16px] sm:text-[12px] bg-[var(--paper-2)] border border-[var(--hairline)] rounded-[2px] p-2 font-mono"
          />
          <div className="flex justify-between items-center text-[10px] text-[var(--ink-3)] font-mono">
            <span>
              {record?.updated_at
                ? `· ${record.updated_at.slice(0, 10)}`
                : t("components-persona-EngagementChip.unrecorded")}
            </span>
            <button
              type="button"
              onClick={() => {
                setEngagement(personaId, pendingState, note);
                setOpen(false);
              }}
              className="px-2 py-1 bg-[var(--accent)]/10 text-[var(--accent)] border border-[var(--accent)]/40 rounded-[2px] uppercase tracking-wider"
            >
              {t("components-persona-EngagementChip.save")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
