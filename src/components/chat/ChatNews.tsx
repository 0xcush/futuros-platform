// News + social signal, marked as what it is.
//
// `get_news`, `get_regional_pulse` and the attention/social-trends datasets all
// existed and all minted ordinary citations, so a headline from a newspaper and
// a World Bank indicator arrived in an answer wearing the SAME blue chip. That
// is the one confusion this platform cannot afford: a press signal is not a
// verified figure, and a minister forwarding the answer has no way to tell.
//
// The fix is deterministic and needs no model cooperation: these tools mint
// citation ids under reserved prefixes (`news-`, `pulse-`, `attn-`, `civic-`),
// so the client can partition an answer's citations by provenance CLASS and
// render the signal half under an explicit "últimas noticias, no datos
// verificados" caveat.

import type { ChatCitation } from "@server/chat/types";
import type { Lang } from "@/i18n/I18nProvider";
import { CHAT_STRINGS } from "./strings";

/** Citation-id prefixes minted by the signal tools (server/chat/tools.ts,
 *  server/chat/datasets.ts). These are RESERVED — no corpus indicator mints an
 *  id under them — so prefix matching is exact, not heuristic. */
const SIGNAL_PREFIXES = ["news-", "pulse-", "attn-", "civic-"] as const;

/** True for a press / social / attention signal id (never a corpus indicator). */
export function isSignalCitationId(id: string): boolean {
  const lower = id.toLowerCase();
  return SIGNAL_PREFIXES.some((p) => lower.startsWith(p));
}

export function ChatNews({
  citeIds,
  citations,
  lang,
}: {
  citeIds: readonly string[];
  citations: readonly ChatCitation[];
  lang: Lang;
}) {
  const s = CHAT_STRINGS[lang];
  const byId = new Map(citations.map((c) => [c.id.toLowerCase(), c]));
  const items = citeIds
    .filter(isSignalCitationId)
    .map((id) => byId.get(id.toLowerCase()))
    .filter((c): c is ChatCitation => !!c)
    .slice(0, 6);
  if (!items.length) return null;

  return (
    <div className="mt-1 rounded-xl border border-[color-mix(in_srgb,var(--warn)_30%,transparent)] bg-[var(--warn-soft)] px-3 py-2.5">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--warn)] mb-1">{s.newsTitle}</p>
      <p className="mb-2 text-[11.5px] leading-snug text-[var(--ink-2)]">{s.newsCaveat}</p>
      <ul className="flex flex-col gap-1">
        {items.map((c) => {
          const external = /^https?:\/\//.test(c.url ?? "");
          const body = (
            <>
              <span className="block text-[12.5px] leading-snug text-[var(--ink)]">{c.title || c.source}</span>
              <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                {c.source}
                {c.date
                  ? ` · ${c.date.slice(0, 10)}`
                  : c.year
                    ? ` · ${c.year}`
                    : ""}
              </span>
            </>
          );
          return (
            <li key={c.id}>
              {external ? (
                <a
                  href={c.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="block rounded-lg border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-1.5 hover:border-[color-mix(in_srgb,var(--accent)_35%,transparent)]"
                >
                  {body}
                </a>
              ) : (
                <div className="rounded-lg border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-1.5">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
