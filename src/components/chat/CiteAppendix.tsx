// Citation appendix for a completed chat answer: the screenshot-ready proof
// surface of the ministry demo path. A collapsed <details> (same visual
// language as the corpus-queries trace) listing every cited id in first-cited
// order: numbered ref, record title, publisher, year, a working link graded by
// specificity (record URL, then per-id deep link, then none; a landing page is
// never dressed up as the record link), and the capture date.
//
// An id that resolves to no citation record stays visible as a [?] row, the
// on-screen mirror of the export surfaces' unverified pattern, and opens the
// provenance drawer in its honest "no record" state instead of vanishing.
// A portal-grade row (publisher offers only a landing page) carries no link,
// says so, and opens that same drawer, where the landing is offered, labeled
// generic. Every row that withholds a link therefore hands the reader the way
// to check it, from the row itself.
//
// The [n] on screen must be the [n] in the forwarded document. `toBriefing`
// and `answerToWorkbook` number the `[[cite:id]]` tokens left after
// `fencesToText` (viz cites are re-emitted) with a case-insensitive lookup.
// Rows follow that same pass. A resolved id the export never re-emits (a viz
// point with a cite and no value) stays visible without a number.

import type { ChatCitation } from "@server/chat/types";
import { citedIds, fencesToText } from "@/lib/chat-export";
import { stripSourceAttribution } from "@/lib/cite-claim";
import { deepLinkFor, isExternalCitationId } from "@/lib/source-registry";
import { linkGradeFor } from "@/lib/cite-link-grade";
import { useSourceTraceOptional } from "../SourceTrace";
import { track } from "@/lib/analytics";
import { useT } from "@/i18n/I18nProvider";

/** Why a row carries (or does not carry) an export ref number.
 *
 *  "numbered"   : the export artifacts print this exact [n] for this id.
 *  "unexported" : resolves to a real record, but `fencesToText` never
 *                 re-emits its cite token, so the briefing and the workbook
 *                 do not number it. Listed without a number.
 *  "unresolved" : no citation record at all: the [?] row. */
export type CiteAppendixRowState = "numbered" | "unexported" | "unresolved";

export interface CiteAppendixRow {
  /** 1-based ref number, identical to the one the export artifacts print for
   *  this id; null unless `state` is "numbered". */
  ref: number | null;
  state: CiteAppendixRowState;
  id: string;
  title: string;
  source: string;
  year?: number;
  /** Present only when honestly specific: the record's own URL, or a per-id
   *  deep link derived from the id. A portal-grade landing page is omitted. */
  url?: string;
  retrievedAt?: string;
  external: boolean;
}

const CITE_RE = /\[\[cite:([a-zA-Z0-9_\-:.]+)\]\]/g;

/** Lowercased ids `toBriefing` / `answerToWorkbook` number, in their order.
 *  Same two steps those functions use: `stripSourceAttribution(fencesToText)`
 *  then a case-insensitive hit against the session records. */
function exportRefOrder(content: string, citations: ChatCitation[]): string[] {
  const known = new Set(citations.map((c) => c.id.toLowerCase()));
  const order: string[] = [];
  const text = stripSourceAttribution(fencesToText(content));
  for (const m of text.matchAll(CITE_RE)) {
    const key = m[1].toLowerCase();
    if (!known.has(key) || order.includes(key)) continue;
    order.push(key);
  }
  return order;
}

/**
 * Pure builder.
 *
 *  Which rows are shown: every cited id, prose tokens and viz-fence cites
 *  alike (`citedIds`), resolved case-insensitively. Duplicate ids differing
 *  only by case collapse to one row; unresolved ids are kept.
 *  Which rows are numbered: exactly what `toBriefing()` / `answerToWorkbook()`
 *  number. Both walk `fencesToText` and match ids case-insensitively, so a
 *  case-varied id and a viz cite with a value receive the same [n] the
 *  forwarded document prints.
 */
export function buildCiteAppendix(content: string, citations: ChatCitation[]): CiteAppendixRow[] {
  const byLowerId = new Map(citations.map((c) => [c.id.toLowerCase(), c]));
  const exportOrder = exportRefOrder(content, citations);

  const seen = new Set<string>();
  const numbered: CiteAppendixRow[] = [];
  const unexported: CiteAppendixRow[] = [];
  const unresolved: CiteAppendixRow[] = [];
  for (const id of citedIds(content)) {
    const key = id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const c = byLowerId.get(key);
    if (!c) {
      unresolved.push({
        ref: null,
        state: "unresolved",
        id,
        title: "",
        source: "",
        external: isExternalCitationId(id),
      });
      continue;
    }
    const grade = linkGradeFor(c.id, c.url);
    const at = exportOrder.indexOf(c.id.toLowerCase());
    const row: CiteAppendixRow = {
      ref: at === -1 ? null : at + 1,
      state: at === -1 ? "unexported" : "numbered",
      id: c.id,
      title: c.title,
      source: c.source,
      year: c.year,
      url: grade === "record" ? c.url : grade === "deep" ? deepLinkFor(c.id) : undefined,
      retrievedAt: c.retrieved_at || undefined,
      external: isExternalCitationId(c.id),
    };
    (row.state === "numbered" ? numbered : unexported).push(row);
  }
  numbered.sort((a, b) => (a.ref ?? 0) - (b.ref ?? 0));
  return [...numbered, ...unexported, ...unresolved];
}

export function CiteAppendix({ content, citations }: { content: string; citations: ChatCitation[] }) {
  const t = useT();
  const trace = useSourceTraceOptional();
  const rows = buildCiteAppendix(content, citations);
  if (!rows.length) return null;
  const missing = rows.filter((r) => r.state === "unresolved").length;
  const unnumbered = rows.filter((r) => r.state === "unexported").length;
  // The appendix ships collapsed, which is the state a screen-share is read in:
  // the per-row "fuera del corpus" tag is behind a click, so the summary alone
  // decides what the room believes the answer stands on. Counting only the
  // total let an answer whose evidence is partly external read as that many
  // corpus-verified sources. An unresolved [?] row is excluded from this count:
  // it already has its own disclosure, and counting it here would inflate the
  // outside-corpus exposure.
  const external = rows.filter((r) => r.state !== "unresolved" && r.external).length;

  return (
    <details className="text-[10.5px]" data-testid="cite-appendix">
      <summary className="inline-flex cursor-pointer select-none list-none items-center gap-1.5 text-[var(--ink-3)] hover:text-[var(--ink-2)]">
        <span className="text-[var(--color-cite)]" aria-hidden>§</span>
        <span className="font-mono uppercase tracking-[0.14em]">
          {t("components-chat-CiteAppendix.summary", { n: rows.length - missing - unnumbered })}
        </span>
        {external > 0 && (
          <span className="font-mono uppercase tracking-[0.14em] text-[var(--gold)]">
            · {t("components-chat-CiteAppendix.external_count", { n: external })}
          </span>
        )}
        {unnumbered > 0 && (
          <span className="font-mono uppercase tracking-[0.14em] text-[var(--ink-3)]">
            · {t("components-chat-CiteAppendix.unexported_count", { n: unnumbered })}
          </span>
        )}
        {missing > 0 && (
          <span className="font-mono uppercase tracking-[0.14em] text-[var(--warn)]">
            · {t("components-chat-CiteAppendix.unresolved_count", { n: missing })}
          </span>
        )}
        <span aria-hidden>▾</span>
      </summary>
      <ol className="mt-1.5 flex flex-col gap-1.5 border-l border-[var(--hairline)] pl-3">
        {rows.map((r) => (
          <li key={r.id} className="leading-snug">
            {r.state === "unresolved" ? (
              <button
                type="button"
                disabled={!trace}
                onClick={() => trace?.open({ citationId: r.id, value: "", label: r.id })}
                className="text-left text-[var(--warn)] enabled:hover:underline disabled:cursor-default"
              >
                <span className="font-mono">[?]</span>{" "}
                <span className="font-mono">{r.id}</span>
                {" · "}
                {t("components-chat-CiteAppendix.unresolved_row")}
              </button>
            ) : (
              <div className="text-[var(--ink-2)]">
                <span className="font-mono text-[var(--ink-3)]">
                  {r.state === "numbered" ? `[${r.ref}]` : "[·]"}
                </span>{" "}
                <span className="text-[var(--ink)]">{r.title || r.source}</span>
                {r.title && r.source ? <> · {r.source}</> : null}
                {r.year ? <span className="font-mono"> · {r.year}</span> : null}
                {r.external && (
                  <span className="ml-1 font-mono text-[9.5px] uppercase tracking-wider text-[var(--gold)]">
                    {t("components-chat-CiteAppendix.external_tag")}
                  </span>
                )}
                {r.retrievedAt && (
                  <span className="font-mono text-[var(--ink-3)]">
                    {" "}· {t("components-chat-CiteAppendix.retrieved", { date: r.retrievedAt.slice(0, 10) })}
                  </span>
                )}
                {r.state === "unexported" && (
                  <div className="mt-0.5 text-[var(--ink-3)]">
                    {t("components-chat-CiteAppendix.unexported_row")}
                  </div>
                )}
                <div className="mt-0.5">
                  {r.url ? (
                    <a
                      href={r.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => track("source_click", { citation: r.id, source: r.source, year: r.year })}
                      className="font-mono break-all text-[var(--color-cite)] hover:underline"
                    >
                      {r.url} ↗
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled={!trace}
                      onClick={() => trace?.open({ citationId: r.id, value: "", label: r.title || r.source })}
                      className="text-left font-mono text-[var(--ink-3)] enabled:hover:underline disabled:cursor-default"
                    >
                      {t("components-chat-CiteAppendix.no_link")}
                    </button>
                  )}
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}
