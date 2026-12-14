// Sources footer + per-answer actions. This is what makes an answer a citable
// artifact a stakeholder can forward: the distinct sources it used (clickable),
// plus copy / briefing / CSV / share / feedback. All client-side and pure.

import { useState } from "react";
import type { ChatCitation } from "@server/chat/types";
import { useCitations } from "@/components/citations/CitationDrawer";
import { CitationLegend } from "@/components/citations/CitationLegend";
import { isExternalCitationId } from "@/lib/source-registry";
import type { Lang } from "@/i18n/I18nProvider";
import type { ChatTurn, Feedback } from "@/store/chatStore";
import {
  answerToWorkbook,
  buildShareUrl,
  citationsToCsv,
  citedIds,
  copyToClipboard,
  downloadFile,
  downloadWorkbook,
  stripCitations,
  type ExportTurn,
} from "@/lib/chat-export";
import { toGuiaPack } from "@/lib/guia-pack";
import { CHAT_STRINGS } from "./strings";

interface Props {
  turn: ChatTurn; // assistant turn
  question: string; // preceding user turn content
  citations: ChatCitation[]; // session citations
  lang: Lang;
  onFeedback: (v: Feedback) => void;
}

export function AnswerActions({ turn, question, citations, lang, onFeedback }: Props) {
  const s = CHAT_STRINGS[lang];
  const { open: openCitation, resolve } = useCitations();
  const [flash, setFlash] = useState<{ msg: string; ok: boolean } | null>(null);

  // Case-insensitive like the chip registry: the model sometimes upcases an
  // ISO tail ([[cite:icr-BRA]]) and the server verifies it against the
  // lowercase record — the export surfaces must resolve it too, or a verified
  // citation silently vanishes from the CSV/XLSX/share artifact.
  const used = citedIds(turn.content)
    .map((id) => citations.find((c) => c.id.toLowerCase() === id.toLowerCase()))
    .filter((c): c is ChatCitation => !!c);

  const transcript: ExportTurn[] = [
    { role: "user", content: question },
    { role: "assistant", content: turn.content },
  ];
  // Every action pings — success or failure. A silent no-op (blocked clipboard,
  // oversize payload, failed xlsx chunk load) reads as a broken button to the
  // stakeholder who just clicked it. Failure flashes linger a little longer.
  const ping = (msg: string, ok = true) => {
    setFlash({ msg, ok });
    setTimeout(() => setFlash((f) => (f?.msg === msg ? null : f)), ok ? 1400 : 2600);
  };

  const doCopy = async () => {
    const text = `${stripCitations(turn.content)}\n\nFuturos`;
    if (await copyToClipboard(text)) ping(s.copied);
    else ping(s.copyFailed, false);
  };
  const doCsv = () => {
    if (!used.length) return;
    downloadFile("futuros-fuentes.csv", citationsToCsv(used), "text/csv;charset=utf-8");
    ping(s.downloaded);
  };
  const doXlsx = async () => {
    const model = answerToWorkbook(transcript, used, {
      answerSheet: s.briefingAssistant,
      sourcesSheet: s.sourcesLabel,
      you: s.briefingYou,
      futuros: s.briefingAssistant,
      colRef: "#",
      colSource: s.colSource,
      colTitle: s.colTitle,
      colYear: s.colYear,
      colUrl: s.colUrl,
      unverified: s.unverifiedRef,
    });
    // The xlsx library arrives via dynamic import; offline or a stale deploy can
    // reject the chunk — surface that instead of leaving an unhandled rejection.
    try {
      await downloadWorkbook("futuros-respuesta.xlsx", model);
      ping(s.downloaded);
    } catch {
      ping(s.exportFailed, false);
    }
  };
  // GuIA/AIE decision pack: the procurement artifact — cited brief, source
  // appendix, declared gaps, blank human sign-off, stage map — as Markdown a
  // speechwriter can paste into Word. Always available: an uncited or gappy
  // answer exports its own weakness honestly instead of hiding the button.
  const doPack = () => {
    const md = toGuiaPack(
      {
        question,
        answer: turn.content,
        citations,
        verification: turn.verification,
        gap: turn.gap,
        truncated: turn.truncated,
        stopped: turn.stopped,
        generatedAt: new Date().toISOString().slice(0, 10),
      },
      lang,
    );
    downloadFile("futuros-pack-decision.md", md, "text/markdown;charset=utf-8");
    ping(s.downloaded);
  };
  const doShare = async () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    // One Q&A pair: no older turns to drop, so an oversize payload is terminal.
    const url = buildShareUrl({ v: 1, turns: transcript, citations: used, lang }, origin);
    if (!url) return ping(s.shareTooLong, false);
    if (await copyToClipboard(url)) ping(s.linkCopied);
    else ping(s.copyFailed, false);
  };

  // the blue/gold code has to be READABLE, not learned. The legend is
  // mounted where both kinds are visible together — the sources footer — and
  // only when this answer actually mixes corpus provenance with an outside-the-
  // corpus lookup, so a fully-sourced answer is not nagged with a key to a
  // colour it never used.
  const hasExternal = used.some((c) => isExternalCitationId(c.id));
  const hasCorpus = used.some((c) => !isExternalCitationId(c.id));

  return (
    <div className="mt-2 flex flex-col gap-2">
      {used.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)]">
            {s.sourcesLabel}
          </span>
          {used.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() =>
                openCitation(
                  resolve(c.id) ?? {
                    id: c.id,
                    source: c.source,
                    title: c.title,
                    url: c.url || undefined,
                    retrieved_at: c.retrieved_at ?? "",
                    year: c.year,
                  },
                )
              }
              title={c.title}
              className="max-w-[200px] truncate rounded-md border border-[var(--hairline)] bg-[var(--paper)] px-1.5 py-0.5 text-[11px] text-[var(--ink-2)] hover:text-[var(--ink)] hover:border-[color-mix(in_srgb,var(--accent)_30%,transparent)]"
            >
              {c.source}
              {c.year ? ` ’${String(c.year).slice(2)}` : ""}
            </button>
          ))}
        </div>
      )}

      {hasExternal && hasCorpus && <CitationLegend />}

      <div className="flex flex-wrap items-center gap-1">
        <ActionBtn onClick={doCopy} label={s.copy} />
        {used.length > 0 && <ActionBtn onClick={doCsv} label={s.csv} />}
        {used.length > 0 && <ActionBtn onClick={doXlsx} label={s.xlsx} />}
        <ActionBtn onClick={doPack} label={s.pack} />
        <ActionBtn onClick={doShare} label={s.share} />
        <span className="mx-0.5 h-3 w-px bg-[var(--hairline)]" aria-hidden />
        <FeedbackBtn active={turn.feedback === "up"} onClick={() => onFeedback("up")} label={s.helpful} glyph="▲" />
        <FeedbackBtn active={turn.feedback === "down"} onClick={() => onFeedback("down")} label={s.notHelpful} glyph="▼" />
        {flash && (
          <span className={`ml-1 text-[11px] ${flash.ok ? "text-[var(--accent)]" : "text-[var(--warn)]"}`}>
            {flash.msg}
          </span>
        )}
      </div>
    </div>
  );
}

function ActionBtn({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-md px-1.5 py-0.5 text-[11px] text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--paper-2)]"
    >
      {label}
    </button>
  );
}

function FeedbackBtn({ active, onClick, label, glyph }: { active: boolean; onClick: () => void; label: string; glyph: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={`rounded-md w-6 h-6 grid place-items-center text-[10px] ${
        active ? "text-[var(--accent)] bg-[var(--accent-soft)]" : "text-[var(--ink-3)] hover:text-[var(--ink-2)] hover:bg-[var(--paper-2)]"
      }`}
    >
      {glyph}
    </button>
  );
}
