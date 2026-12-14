// The law/article snapshot.
//
// The complaint, precisely: an answer names a law and the only affordance is a
// link that dumps the reader on a ministry's homepage. What a minister's advisor
// wants is the norm ITSELF — its number, its status, who administers it, and,
// where the source publishes article text, the applicable article, right here.
//
// The data landed in P16 (`regulation/_instruments.json`, 2,257 instruments;
// `regulation/provisions/<ISO>.json`, article-level text with per-article deep
// links, CC-BY Constitute) and P11 registered both as chat datasets, minting the
// instrument's own id as its citation_id. So an answer that cites a law already
// carries everything needed to identify it: this component resolves those ids
// back to the instrument and opens the snapshot in place.
//
// Cost discipline: the catalog is ~2 MB, so nothing is fetched until the reader
// actually opens a law. The collapsed card is built from the citation record the
// answer already carries (title, publisher, year), which costs zero requests.
//
// Honesty rules, both load-bearing:
//  · Only 50 of the 2,257 instruments publish machine-readable articles. The
//    rest say so explicitly instead of implying an article we cannot show.
//  · Article text is reproduced with its attribution and links to the exact
//    section anchor, never to a homepage.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ChatCitation } from "@server/chat/types";
import { countryByIso, extraCountryByIso } from "@/data/geographies";
import { countryName, paramName } from "@/lib/localize-geo";
import type { Lang } from "@/i18n/I18nProvider";
import { CHAT_STRINGS } from "./strings";

interface Instrument {
  id: string;
  iso3: string;
  pillar?: string;
  title: string;
  type?: string;
  status?: string;
  reference?: string;
  authority?: string;
  enacted?: string;
  year?: number;
  summary?: string;
  url?: string;
  provisions?: number;
  provisions_file?: string | null;
  synthetic?: boolean;
}

interface Provision {
  id: string;
  label?: string;
  number?: string | null;
  kind?: string;
  text?: string;
  context?: string[];
  url?: string;
  instrument_ids?: string[];
  pillars?: string[];
}

interface ProvisionFile {
  iso3: string;
  instrument_title?: string;
  source_name?: string;
  license?: string;
  attribution?: string;
  url?: string;
  provisions?: Provision[];
}

/** A regulation citation id is the instrument's own id, which always starts with
 *  the country's ISO3 in caps (`ARG-cur-cohesion-…`). No other citation family in
 *  the corpus mints an uppercase-ISO3 prefix — verified across all 6,860 baked
 *  citations — so this is an exact partition, not a heuristic. */
export function lawIsoFromCitationId(id: string): string | undefined {
  const m = /^([A-Z]{3})-/.exec(id);
  if (!m) return undefined;
  const iso = m[1];
  return countryByIso(iso) || extraCountryByIso(iso) ? iso : undefined;
}

export function lawCitationIds(citeIds: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of citeIds) {
    if (!lawIsoFromCitationId(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "default" });
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return (await r.json()) as T;
}

function useInstruments(enabled: boolean) {
  return useQuery({
    queryKey: ["chat", "regulation-instruments"],
    queryFn: async (): Promise<Map<string, Instrument>> => {
      const d = await fetchJson<{ instruments?: Instrument[] }>("/data/regulation/_instruments.json");
      return new Map((d.instruments ?? []).map((i) => [i.id, i]));
    },
    staleTime: 60 * 60_000,
    enabled,
  });
}

function useProvisions(iso: string | undefined) {
  return useQuery({
    queryKey: ["chat", "regulation-provisions", iso],
    queryFn: () => fetchJson<ProvisionFile>(`/data/regulation/provisions/${iso}.json`),
    staleTime: 60 * 60_000,
    enabled: !!iso,
  });
}

const clamp = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, "")}…` : s);

function LawDetail({ id, lang }: { id: string; lang: Lang }) {
  const s = CHAT_STRINGS[lang];
  const catalog = useInstruments(true);
  const inst = catalog.data?.get(id);
  // Only reach for the article text when the catalog says this instrument HAS
  // article text — 2,207 of 2,257 do not, and a speculative fetch would 404.
  const provIso = inst?.provisions && inst.provisions > 0 ? inst.iso3 : undefined;
  const provisions = useProvisions(provIso);

  if (catalog.isPending) {
    return <p className="px-2.5 pb-2 text-[11.5px] text-[var(--ink-3)]">…</p>;
  }
  if (!inst) return null;

  const articles = (provisions.data?.provisions ?? [])
    .filter((p) => (p.instrument_ids ?? []).includes(id))
    .filter((p) => !inst.pillar || !p.pillars?.length || p.pillars.includes(inst.pillar))
    .slice(0, 5);

  return (
    <div className="border-t border-[var(--hairline)] px-2.5 py-2">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[11.5px]">
        {inst.reference && (
          <>
            <dt className="font-mono uppercase tracking-wider text-[var(--ink-3)]">№</dt>
            <dd className="text-[var(--ink)]">{inst.reference}</dd>
          </>
        )}
        {inst.status && (
          <>
            <dt className="font-mono uppercase tracking-wider text-[var(--ink-3)]">{s.lawStatus}</dt>
            <dd className="text-[var(--ink)]">{inst.status}</dd>
          </>
        )}
        {inst.authority && (
          <>
            <dt className="font-mono uppercase tracking-wider text-[var(--ink-3)]">{s.lawAuthority}</dt>
            <dd className="text-[var(--ink)]">{inst.authority}</dd>
          </>
        )}
        {inst.enacted && (
          <>
            <dt className="font-mono uppercase tracking-wider text-[var(--ink-3)]">{s.lawEnacted}</dt>
            <dd className="text-[var(--ink)]">{inst.enacted}</dd>
          </>
        )}
        {inst.pillar && (
          <>
            <dt className="font-mono uppercase tracking-wider text-[var(--ink-3)]">·</dt>
            <dd className="text-[var(--ink-2)]">{paramName(inst.pillar, lang) || inst.pillar}</dd>
          </>
        )}
      </dl>

      {inst.summary && <p className="mt-2 text-[12.5px] leading-snug text-[var(--ink-2)]">{inst.summary}</p>}

      {inst.provisions && inst.provisions > 0 ? (
        <div className="mt-2.5">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)] mb-1.5">
            {s.lawArticles} · {inst.provisions}
          </p>
          {provisions.isPending ? (
            <p className="text-[11.5px] text-[var(--ink-3)]">…</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {articles.map((p) => (
                <li key={p.id} className="rounded-lg border border-[var(--hairline)] bg-[var(--paper-2)] px-2.5 py-1.5">
                  <span className="block font-medium text-[12px] text-[var(--ink)]">{p.label || p.number || p.id}</span>
                  {p.text && (
                    <span className="mt-0.5 block text-[12px] leading-snug text-[var(--ink-2)]">{clamp(p.text, 520)}</span>
                  )}
                  {p.url && (
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-block font-mono text-[10px] uppercase tracking-wider text-[var(--accent)] hover:underline"
                    >
                      {s.lawOpen} →
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
          {provisions.data?.attribution && (
            <p className="mt-1.5 text-[10.5px] leading-snug text-[var(--ink-3)]">
              {s.lawTextSource} {provisions.data.attribution}
              {provisions.data.license ? ` · ${provisions.data.license}` : ""}
            </p>
          )}
        </div>
      ) : (
        <p className="mt-2 text-[11px] leading-snug text-[var(--ink-3)]">{s.lawNoArticles}</p>
      )}

      {inst.url && (
        <a
          href={inst.url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-block font-mono text-[10.5px] uppercase tracking-wider text-[var(--ink-3)] hover:text-[var(--accent)]"
        >
          {s.lawOfficialSource} →
        </a>
      )}
    </div>
  );
}

export function ChatLaws({
  citeIds,
  citations,
  lang,
}: {
  citeIds: readonly string[];
  citations: readonly ChatCitation[];
  lang: Lang;
}) {
  const s = CHAT_STRINGS[lang];
  const [open, setOpen] = useState<string | null>(null);
  const byId = new Map(citations.map((c) => [c.id.toLowerCase(), c]));
  const ids = lawCitationIds(citeIds).slice(0, 5);
  if (!ids.length) return null;

  return (
    <div className="mt-1 rounded-xl border border-[var(--hairline)] bg-[var(--bg-3)] px-3 py-2.5">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)] mb-2">{s.lawsTitle}</p>
      <ul className="flex flex-col gap-1.5">
        {ids.map((id) => {
          const cite = byId.get(id.toLowerCase());
          const iso = lawIsoFromCitationId(id);
          const expanded = open === id;
          return (
            <li key={id} className="overflow-hidden rounded-lg border border-[var(--hairline)] bg-[var(--paper)]">
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? null : id)}
                className="flex w-full items-start justify-between gap-2 px-2.5 py-2 text-left hover:bg-[var(--paper-2)]"
              >
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium leading-snug text-[var(--ink)]">
                    {cite?.title || id}
                  </span>
                  <span className="mt-0.5 block font-mono text-[10.5px] uppercase tracking-wider text-[var(--ink-3)]">
                    {[iso ? countryName(iso, lang) || iso : "", cite?.source, cite?.year ? String(cite.year) : ""]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span aria-hidden className="shrink-0 pt-0.5 font-mono text-[11px] text-[var(--ink-3)]">
                  {expanded ? "▾" : "▸"}
                </span>
              </button>
              {expanded && <LawDetail id={id} lang={lang} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
