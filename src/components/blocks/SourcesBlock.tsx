import { Block } from "./Block";
import type { ParameterPayload } from "../../types/parameter";
import { useT } from "../../i18n/I18nProvider";
import { useCitations } from "../citations/CitationDrawer";
import { CiteRef } from "../citations/CiteRef";

export function SourcesBlock({ payload }: { payload: ParameterPayload }) {
  const t = useT();
  const { open } = useCitations();
  const cites = payload.citations;
  return (
    <Block
      title={t("block.sources.title")}
      subtitle={t("block.sources.count").replace("{n}", String(cites.length))}
    >
      <ul className="divide-y divide-line-soft">
        {cites.map((c) => (
          <li key={c.id} className="py-3 grid grid-cols-1 sm:grid-cols-[140px_1fr_auto] gap-3 text-xs">
            <span className="font-mono text-ink-mute">{c.source}{c.year ? ` · ${c.year}` : ""}</span>
            <div>
              <div className="text-ink leading-snug">
                <CiteRef id={c.id} year={c.year}>{c.title}</CiteRef>
              </div>
            </div>
            <div className="flex items-baseline gap-3 text-ink-dim">
              <span className="font-mono whitespace-nowrap">{t("block.sources.last_verified")}: {c.retrieved_at}</span>
              {c.url && (
                <a href={c.url} target="_blank" rel="noreferrer" className="text-cite hover:underline">↗</a>
              )}
              <button
                className="text-ink-mute hover:text-ink"
                onClick={() => open(c)}
                aria-label={`open citation ${c.id}`}
              >
                {t("common.open")}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </Block>
  );
}
