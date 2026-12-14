import { useState } from "react";
import { useT } from "@/i18n/I18nProvider";
import { useCalmEntry } from "@/components/colombia/shared/motion";
import { verify } from "./matcher";
import type { DonationChannel, Verdict } from "./types";
import { ChannelDetail } from "./ChannelCard";

/**
 * The one input of the page. Paste an account number, NIT, Bre-B key or entity
 * name; the verdict renders below in one of three sober states:
 *
 *   VERIFICADA   --good   full channel detail + source citation
 *   NO REGISTRADA --warn  absent from every published channel: suspicious
 *   ALERTA       --bad    negative registry / known fraud pattern
 */
export function VerifierPanel({
  channels,
  initialQuery,
  onQueryChange,
  onReport,
}: {
  channels: DonationChannel[];
  initialQuery?: string;
  /** Keeps `?q=` shareable without this component knowing about the router. */
  onQueryChange?: (q: string) => void;
  /** Pre-fills the report panel with the value just checked. */
  onReport?: (value: string, verdict: Verdict) => void;
}) {
  const t = useT();
  const [input, setInput] = useState(initialQuery ?? "");
  const [verdict, setVerdict] = useState<Verdict | null>(() =>
    initialQuery?.trim() ? verify(initialQuery, channels) : null,
  );

  function run() {
    const q = input.trim();
    if (!q) return;
    setVerdict(verify(q, channels));
    onQueryChange?.(q);
  }

  function clear() {
    setInput("");
    setVerdict(null);
    onQueryChange?.("");
  }

  return (
    <section className="border border-[var(--hairline)] rounded-[2px] px-4 py-3">
      <label htmlFor="verificar-input" className="kicker">
        {t("colombia-i.input.label")}
      </label>
      <form
        className="mt-2 flex flex-col sm:flex-row gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <input
          id="verificar-input"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t("colombia-i.input.placeholder")}
          autoComplete="off"
          spellCheck={false}
          className="flex-1 bg-[var(--bg)] border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 font-mono text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--accent)] focus:outline-none transition-colors"
        />
        <div className="flex gap-2">
          <button
            type="submit"
            className="border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--accent-2)] rounded-[2px] transition-colors"
          >
            {t("colombia-i.input.button")}
          </button>
          {verdict && (
            <button
              type="button"
              onClick={clear}
              className="border border-[var(--hairline)] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] rounded-[2px] transition-colors"
            >
              {t("colombia-i.input.clear")}
            </button>
          )}
        </div>
      </form>
      <p className="mt-1.5 text-[10px] font-mono text-[var(--ink-3)]">{t("colombia-i.input.hint")}</p>

      {verdict && <VerdictCard verdict={verdict} query={input} onReport={onReport} />}
    </section>
  );
}

const VERDICT_STYLE: Record<Verdict["kind"], { token: string; label: string }> = {
  verificada: { token: "var(--good)", label: "colombia-i.verdict.verificada" },
  no_registrada: { token: "var(--warn)", label: "colombia-i.verdict.no_registrada" },
  alerta: { token: "var(--bad)", label: "colombia-i.verdict.alerta" },
};

function VerdictCard({
  verdict,
  query,
  onReport,
}: {
  verdict: Verdict;
  query: string;
  onReport?: (value: string, verdict: Verdict) => void;
}) {
  const t = useT();
  const s = VERDICT_STYLE[verdict.kind];
  const channel = verdict.channel;
  // The verdict arrives with one 240ms fade and nothing else. Someone checking
  // whether an account is a fraud is not to be congratulated or alarmed by the
  // interface: the fact appears, calmly, and the border carries the register.
  const entry = useCalmEntry();
  return (
    <div
      role="status"
      className={`mt-3 border rounded-[2px] px-4 py-3 ${entry}`}
      style={{ borderColor: s.token }}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div
          className="font-mono text-[10px] uppercase tracking-[0.18em]"
          style={{ color: s.token }}
        >
          {t(s.label)}
        </div>
        {verdict.matched_on && (
          <div className="font-mono text-[10px] text-[var(--ink-3)]">
            {t(`colombia-i.verdict.matched.${verdict.matched_on}`)}
          </div>
        )}
      </div>
      <p className="mt-1.5 text-xs text-[var(--ink-2)] leading-relaxed max-w-[68ch]">
        {t(`${s.label}.body`)}
      </p>

      {verdict.kind === "verificada" && channel && <ChannelDetail channel={channel} />}

      {verdict.kind === "alerta" && channel && (
        <div className="mt-2">
          <div className="text-sm text-[var(--ink)]">{channel.entity}</div>
          {channel.statement_es && (
            <blockquote className="mt-1.5 border-l-2 pl-3 text-xs text-[var(--ink-2)] leading-relaxed max-w-[68ch]" style={{ borderColor: s.token }}>
              {channel.statement_es}
              {channel.statement_by && (
                <div className="mt-1 font-mono text-[10px] text-[var(--ink-3)]">
                  {channel.statement_by}
                </div>
              )}
            </blockquote>
          )}
        </div>
      )}

      {verdict.kind === "no_registrada" && (
        <a
          href="#canales-verificados"
          className="mt-2 inline-block font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--accent)] hover:text-[var(--accent-2)] transition-colors"
        >
          {t("colombia-i.verdict.no_registrada.link")} →
        </a>
      )}

      {verdict.kind !== "verificada" && onReport && (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => onReport(query.trim(), verdict)}
            className="border border-[var(--hairline)] px-2 py-0.5 font-mono text-[11px] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] rounded-[2px] transition-colors"
          >
            {t("colombia-i.verdict.report_cta")}
          </button>
        </div>
      )}
    </div>
  );
}
