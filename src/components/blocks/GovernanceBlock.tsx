import { Block } from "./Block";
import type { ParameterPayload } from "../../types/parameter";
import { useT } from "../../i18n/I18nProvider";
import { CiteRef } from "../citations/CiteRef";
import { MarkdownWithCitations } from "../citations/CitationChip";

export function GovernanceBlock({ payload }: { payload: ParameterPayload }) {
  const t = useT();
  const g = payload.governance;
  const captureKey = g.capture_risk
    ? g.capture_risk.level === "low"
      ? "block.governance.capture_low"
      : g.capture_risk.level === "medium"
      ? "block.governance.capture_medium"
      : "block.governance.capture_high"
    : null;
  const captureClass = g.capture_risk
    ? g.capture_risk.level === "low"
      ? "bg-accent-soft text-good"
      : g.capture_risk.level === "medium"
      ? "bg-warn-soft text-warn"
      : "bg-bad-soft text-bad"
    : "";

  return (
    <Block
      title={t("block.governance.title")}
      right={captureKey && g.capture_risk && (
        <span className={`text-xs px-2.5 py-1 rounded-full font-mono inline-flex items-center gap-2 ${captureClass}`}>
          <CiteRef id={g.capture_risk.citation_id}>{t(captureKey)}</CiteRef>
        </span>
      )}
    >
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-xs mb-4">
        {g.ministry && (
          <div><dt className="text-ink-dim uppercase tracking-wide">{t("block.governance.ministry")}</dt><dd className="text-ink mt-1">{g.ministry}</dd></div>
        )}
        {g.regulator && (
          <div><dt className="text-ink-dim uppercase tracking-wide">{t("block.governance.regulator")}</dt><dd className="text-ink mt-1">{g.regulator}</dd></div>
        )}
        {g.oversight && (
          <div><dt className="text-ink-dim uppercase tracking-wide">{t("block.governance.oversight")}</dt><dd className="text-ink mt-1">{g.oversight}</dd></div>
        )}
        <div>
          <dt className="text-ink-dim uppercase tracking-wide">{t("block.governance.civil_society")}</dt>
          <dd className="text-ink mt-1">
            <ul className="list-disc list-inside space-y-0.5">
              {g.civil_society.map((c) => <li key={c}>{c}</li>)}
            </ul>
          </dd>
        </div>
      </dl>
      {g.capture_risk && (
        <div className="panel-soft p-3 text-xs text-ink-mute mb-3 leading-relaxed">
          <span className="text-bad font-mono uppercase mr-2">{t("blocks.gov.capture_note_prefix")}</span>
          {g.capture_risk.note}
        </div>
      )}
      <MarkdownWithCitations source={g.notes_md} />
    </Block>
  );
}
