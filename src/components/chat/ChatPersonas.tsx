// Cited PEOPLE.
//
// The personas corpus is 1,346 sourced profiles and is 47% of the semantic
// index, and answers already cite it — `[[cite:persona-<id>-src-<n>]]` is minted
// by the `persona` dataset from that profile's own source list. What was missing
// was any way to SEE it: a persona citation rendered as an anonymous grey chip
// next to a sentence, indistinguishable from a World Bank indicator, so the one
// thing a decision-maker most wants ("who do I call?") stayed invisible.
//
// This resolves those citation ids back to the profiles they came from and
// renders the humans: name, role, institution, and a link into the full sourced
// profile. Deterministic and non-inventive: a persona appears here only because
// the answer cited a source ATTACHED TO THAT PROFILE, and only if the id also
// exists in the shipped index.

import type { MouseEvent as ReactMouseEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { countryName } from "@/lib/localize-geo";
import { useChatStore } from "@/store/chatStore";
import type { Lang } from "@/i18n/I18nProvider";
import { CHAT_STRINGS } from "./strings";

interface PersonaRow {
  id: string;
  name: string;
  iso3: string;
  role?: string;
  title?: string;
  agency?: string;
}

/** `persona-<persona-id>-src-<n>` → `<persona-id>`. The id itself can contain
 *  hyphens, so the tail is anchored, never split on the first hyphen. */
const PERSONA_CITE_RE = /^persona-(.+)-src-\d+$/i;

/** Persona ids referenced by an answer's citation ids, in first-cited order. */
export function personaIdsFromCites(citeIds: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of citeIds) {
    const m = PERSONA_CITE_RE.exec(id);
    if (!m) continue;
    const pid = m[1].toLowerCase();
    if (seen.has(pid)) continue;
    seen.add(pid);
    out.push(pid);
  }
  return out;
}

export function ChatPersonas({ citeIds, lang }: { citeIds: readonly string[]; lang: Lang }) {
  const s = CHAT_STRINGS[lang];
  const router = useRouter();
  const closePanel = useChatStore((st) => st.closePanel);
  const ids = personaIdsFromCites(citeIds);

  // The index is a build artifact (cache-stable until the next deploy) and is
  // already fetched by /personas; the shared query key reuses that cache.
  const index = useQuery({
    queryKey: ["chat", "personas-index"],
    queryFn: async (): Promise<PersonaRow[]> => {
      const r = await fetch("/data/personas/_index.json", { cache: "default" });
      if (!r.ok) throw new Error(`personas ${r.status}`);
      const d = (await r.json()) as { entries?: PersonaRow[] };
      return Array.isArray(d?.entries) ? d.entries : [];
    },
    staleTime: 60 * 60_000,
    enabled: ids.length > 0,
  });

  if (!ids.length || !index.data?.length) return null;
  const bySlug = new Map(index.data.map((e) => [e.id.toLowerCase(), e]));
  const people = ids.map((id) => bySlug.get(id)).filter((p): p is PersonaRow => !!p).slice(0, 6);
  // Every cited id was a stale/renamed profile → say nothing rather than
  // rendering a header over an empty list.
  if (!people.length) return null;

  const go = (path: string) => (e: ReactMouseEvent) => {
    e.preventDefault();
    closePanel();
    void router.history.push(path);
  };

  return (
    <div className="mt-1 rounded-xl border border-[var(--hairline)] bg-[var(--bg-3)] px-3 py-2.5">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)] mb-2">{s.peopleTitle}</p>
      <ul className="flex flex-col gap-1.5">
        {people.map((p) => (
          <li key={p.id}>
            <a
              href={`/personas/${p.id}`}
              onClick={go(`/personas/${p.id}`)}
              className="block rounded-lg border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-2 hover:border-[color-mix(in_srgb,var(--accent)_35%,transparent)]"
            >
              <span className="block text-[13px] font-medium leading-snug text-[var(--ink)]">{p.name}</span>
              {(p.title || p.agency) && (
                <span className="mt-0.5 block text-[12.5px] leading-snug text-[var(--ink-2)]">
                  {[p.title, p.agency].filter(Boolean).join(" · ")}
                </span>
              )}
              <span className="mt-1 block font-mono text-[10.5px] uppercase tracking-wider text-[var(--ink-3)]">
                {countryName(p.iso3, lang) || p.iso3}
                {p.role ? ` · ${p.role}` : ""} · {s.peopleProfile} →
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
